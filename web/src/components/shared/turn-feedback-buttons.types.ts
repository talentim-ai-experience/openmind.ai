export type TurnFeedbackRating = 'up' | 'down';

export interface TurnFeedbackButtonsProps {
  value?: TurnFeedbackRating | null;
  onSelect: (rating: TurnFeedbackRating) => void;
  disabled?: boolean;
  className?: string;
}
