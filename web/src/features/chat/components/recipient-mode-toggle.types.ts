export type RecipientMode = 'direct' | 'all';

export interface RecipientModeToggleProps {
  value: RecipientMode;
  onChange: (mode: RecipientMode) => void;
  disabled?: boolean;
}
