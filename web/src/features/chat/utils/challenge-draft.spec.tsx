import { MAX_MESSAGE_LENGTH } from '../constants/limits';
import type { ChatMessage, ShortenedQuote } from '../types/chat';
import { buildChallengeDraft } from './challenge-draft';

const PROMPT = 'What evidence supports this claim?';
const MARKER = '… [quote shortened]';

describe('buildChallengeDraft', () => {
  let shortenedQuotes: ShortenedQuote[];
  let messages: ChatMessage[];
  beforeEach(() => {
    shortenedQuotes = [];
    messages = [];
  });

  /** Clicks Challenge on a reply; its text doubles as its id by default. */
  function challenge(draft: string, text: string, id = text) {
    const message: ChatMessage = { id, role: 'assistant', text };
    messages.push(message);
    const next = buildChallengeDraft(
      { draft, shortenedQuotes },
      message,
      messages,
    );
    shortenedQuotes = next.shortenedQuotes;
    return next.draft;
  }

  it('quotes every line, including blank lines, before the prompt', () => {
    expect(challenge('', 'First\n\nSecond\r\nThird\n')).toBe(
      `> First\n> \n> Second\n> Third\n\n${PROMPT}`,
    );
  });

  it('appends to existing text', () => {
    expect(challenge('My thoughts\n', 'Claim')).toBe(
      `My thoughts\n\n> Claim\n\n${PROMPT}`,
    );
  });

  it('replaces a whitespace-only draft', () => {
    expect(challenge('  \n', 'Claim')).toBe(`> Claim\n\n${PROMPT}`);
  });

  it('does not repeat the challenge already at the end of the draft', () => {
    const draft = challenge('My thoughts', 'Claim');
    expect(challenge(draft, 'Claim')).toBe(draft);
  });

  it('does not repeat an earlier challenge followed by another one', () => {
    const first = challenge('', 'Reply A');
    const both = challenge(first, 'Reply B');
    expect(both).toBe(`> Reply A\n\n${PROMPT}\n\n> Reply B\n\n${PROMPT}`);
    expect(challenge(both, 'Reply A')).toBe(both);
  });

  it('adds a reply that only matches the last line of a quoted reply', () => {
    const draft = challenge('', 'First\nClaim');
    expect(challenge(draft, 'Claim')).toBe(`${draft}\n\n> Claim\n\n${PROMPT}`);
  });

  it('shortens long quotes to the message limit and stays stable', () => {
    const text = 'a'.repeat(MAX_MESSAGE_LENGTH);
    const draft = challenge('My thoughts', text);
    expect(draft).toHaveLength(MAX_MESSAGE_LENGTH);
    expect(draft.startsWith('My thoughts\n\n> aaa')).toBe(true);
    expect(draft.endsWith(`a${MARKER}\n\n${PROMPT}`)).toBe(true);
    expect(challenge(draft, text)).toBe(draft);
  });

  it('does not repeat a shortened challenge after earlier text is removed', () => {
    const text = 'a'.repeat(MAX_MESSAGE_LENGTH);
    const draft = challenge('x'.repeat(100), text);
    const edited = draft.slice(102);
    expect(edited.startsWith('> aaa')).toBe(true);
    expect(challenge(edited, text)).toBe(edited);
  });

  it('adds a different reply after a shortened challenge', () => {
    const text = 'a'.repeat(MAX_MESSAGE_LENGTH);
    const edited = challenge('x'.repeat(100), text).slice(102);
    expect(challenge(edited, 'Claim')).toBe(
      `${edited}\n\n> Claim\n\n${PROMPT}`,
    );
  });

  it('adds a different reply that shares the shortened prefix', () => {
    const shared = 'a'.repeat(100);
    const draft = challenge('x'.repeat(7900), `${shared} first`);
    const edited = draft.slice(7902);
    expect(edited).toContain(`a${MARKER}\n\n${PROMPT}`);
    expect(challenge(edited, `${shared} second`)).toBe(
      `${edited}\n\n> ${shared} second\n\n${PROMPT}`,
    );
    expect(challenge(edited, `${shared} first`)).toBe(edited);
  });

  it('forgets a shortened quote once it is removed from the draft', () => {
    const shared = 'a'.repeat(100);
    challenge('x'.repeat(7900), `${shared} first`);
    const second = challenge('x'.repeat(7900), `${shared} second`);
    const edited = second.slice(7902);
    expect(challenge(edited, `${shared} first`)).toBe(
      `${edited}\n\n> ${shared} first\n\n${PROMPT}`,
    );
  });

  it('records shortened quotes without any reply text', () => {
    challenge('', 'secret '.repeat(2000), 'message-1');
    expect(shortenedQuotes).toEqual([
      { messageId: 'message-1', length: expect.any(Number) },
    ]);
  });

  it('adds a reply that continues another reply ending in an ellipsis', () => {
    const draft = challenge('', 'Claim…');
    expect(challenge(draft, 'Claim… with new evidence')).toBe(
      `${draft}\n\n> Claim… with new evidence\n\n${PROMPT}`,
    );
  });

  it.each(['', 'a'])('never splits an emoji when shortening (%j)', (start) => {
    const draft = challenge('', start + '🙂'.repeat(5000));
    expect(draft.length).toBeLessThanOrEqual(MAX_MESSAGE_LENGTH);
    expect(draft).toContain(`🙂${MARKER}\n\n${PROMPT}`);
  });

  it('leaves the draft unchanged when only half an emoji would fit', () => {
    const draft = 'x'.repeat(7940);
    expect(challenge(draft, `🙂${'a'.repeat(50)}`)).toBe(draft);
  });

  it('adds a complete short quote that exactly reaches the limit', () => {
    const draft = 'x'.repeat(7959);
    const result = challenge(draft, 'a');
    expect(result).toBe(`${draft}\n\n> a\n\n${PROMPT}`);
    expect(result).toHaveLength(MAX_MESSAGE_LENGTH);
  });

  it('leaves the draft unchanged when no quote fits', () => {
    const draft = 'a'.repeat(MAX_MESSAGE_LENGTH - 10);
    expect(challenge(draft, 'Claim')).toBe(draft);
  });
});
