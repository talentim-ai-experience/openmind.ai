import { useRef } from 'react';
import type {
  ChallengeSource,
  ChatMessage,
  ShortenedQuote,
} from '../types/chat';
import { buildChallengeDraft } from '../utils/challenge-draft';

export function useChallengeResponse({
  messages,
  draft,
  setDraft,
}: ChallengeSource) {
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const shortenedQuotes = useRef<ShortenedQuote[]>([]);

  function challenge(message: ChatMessage) {
    const next = buildChallengeDraft(
      { draft, shortenedQuotes: shortenedQuotes.current },
      message,
      messages,
    );
    shortenedQuotes.current = next.shortenedQuotes;
    setDraft(next.draft);
    composerRef.current?.focus({ preventScroll: true });
  }

  return { composerRef, challenge };
}
