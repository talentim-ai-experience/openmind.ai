import type { RefObject } from 'react';

export type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  text: string;
};
export type ChatTurn = {
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
};
export type ChatAnswer = { answer: string };
export type ComposerProps = {
  draft: string;
  disabled: boolean;
  canSend?: boolean;
  inputRef?: RefObject<HTMLTextAreaElement | null>;
  onChange: (value: string) => void;
  onSubmit: () => void;
};
/** Identifies a shortened quote without keeping any reply text. */
export type ShortenedQuote = { messageId: string; length: number };
export type ChallengeDraft = {
  draft: string;
  shortenedQuotes: ShortenedQuote[];
};
export type ChallengeSource = {
  messages: ChatMessage[];
  draft: string;
  setDraft: (value: string) => void;
};
export type ChallengeResponseButtonProps = {
  disabled: boolean;
  onChallenge: () => void;
};
export type AssistantMessageActionsProps = {
  message: ChatMessage;
  challengeDisabled: boolean;
  onChallenge: (message: ChatMessage) => void;
};
