import { CHAT_COPY as COPY } from '../constants/copy';
import { MAX_MESSAGE_LENGTH } from '../constants/limits';
import type { ChallengeDraft, ChatMessage } from '../types/chat';

const SEPARATOR = '\n\n';
const QUOTE_PREFIX = '> ';
const SHORTENED_MARKER = COPY.challengeQuoteShortened;

function quoteText(text: string) {
  return text
    .trim()
    .split(/\r?\n/)
    .map((line) => `${QUOTE_PREFIX}${line}`)
    .join('\n');
}

/** Returns null when no complete reply character fits. */
function fitQuote(quote: string, maxLength: number) {
  if (quote.length <= maxLength) return quote;
  const shortened = quote
    .slice(0, Math.max(0, maxLength - SHORTENED_MARKER.length))
    // Drop half of a surrogate pair left behind by the cut.
    .replace(/[\uD800-\uDBFF]$/, '');
  if (shortened.length <= QUOTE_PREFIX.length) return null;
  return `${shortened}${SHORTENED_MARKER}`;
}

/** Counts whole blocks only, so the tail of a longer quote is not a match. */
function countChallenges(draft: string, quote: string) {
  const challenge = `${SEPARATOR}${quote}${SEPARATOR}${COPY.challengePrompt}`;
  return `${SEPARATOR}${draft}`.split(challenge).length - 1;
}

/**
 * Keeps the records whose quotes are still in the draft. When replies share a
 * shortened quote and a copy was removed, the remaining owner is unknown, so
 * all records for that quote are dropped.
 */
function keepActiveQuotes(
  { draft, shortenedQuotes }: ChallengeDraft,
  messages: ChatMessage[],
) {
  const quotes = shortenedQuotes.map(({ messageId, length }) => {
    const message = messages.find(({ id }) => id === messageId);
    if (!message) return null;
    return `${quoteText(message.text).slice(0, length)}${SHORTENED_MARKER}`;
  });
  return shortenedQuotes.filter((_, index) => {
    const quote = quotes[index];
    if (quote === null) return false;
    const owners = quotes.filter((other) => other === quote).length;
    return countChallenges(draft, quote) >= owners;
  });
}

/** Adds a quoted challenge to the draft, keeping the result within the message limit. */
export function buildChallengeDraft(
  current: ChallengeDraft,
  message: ChatMessage,
  messages: ChatMessage[],
): ChallengeDraft {
  const suffix = `${SEPARATOR}${COPY.challengePrompt}`;
  const quote = quoteText(message.text);
  const existing = current.draft.trimEnd();
  const shortenedQuotes = keepActiveQuotes(current, messages);
  const isRepeat =
    countChallenges(existing, quote) > 0 ||
    shortenedQuotes.some(({ messageId }) => messageId === message.id);
  if (isRepeat) return { draft: current.draft, shortenedQuotes };

  const prefix = existing ? `${existing}${SEPARATOR}` : '';
  const quoteSpace = MAX_MESSAGE_LENGTH - prefix.length - suffix.length;
  const fittedQuote = fitQuote(quote, quoteSpace);
  if (fittedQuote === null) return { draft: current.draft, shortenedQuotes };

  const draft = `${prefix}${fittedQuote}${suffix}`;
  if (fittedQuote === quote) return { draft, shortenedQuotes };
  const length = fittedQuote.length - SHORTENED_MARKER.length;
  return {
    draft,
    shortenedQuotes: [...shortenedQuotes, { messageId: message.id, length }],
  };
}
