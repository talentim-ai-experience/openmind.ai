import { ThumbsDown, ThumbsUp } from 'lucide-react';
import { cn } from '../../lib/utils';
import { Button } from '../system/button';
import { TURN_FEEDBACK_COPY as COPY } from './turn-feedback-buttons.copy';
import type { TurnFeedbackButtonsProps } from './turn-feedback-buttons.types';

export type {
  TurnFeedbackButtonsProps,
  TurnFeedbackRating,
} from './turn-feedback-buttons.types';

const RATING_OPTIONS = [
  { rating: 'up', Icon: ThumbsUp },
  { rating: 'down', Icon: ThumbsDown },
] as const;

export function TurnFeedbackButtons({
  value,
  onSelect,
  disabled,
  className,
}: TurnFeedbackButtonsProps) {
  return (
    <div
      role="group"
      aria-label={COPY.group}
      className={cn('inline-flex gap-1', className)}
    >
      {RATING_OPTIONS.map(({ rating, Icon }) => {
        const selected = value === rating;

        return (
          <Button
            key={rating}
            type="button"
            variant="ghost"
            size="icon"
            aria-label={COPY[rating]}
            aria-pressed={selected}
            className={cn('turn-feedback-button', {
              'turn-feedback-button-active': selected,
            })}
            disabled={disabled}
            onClick={() => onSelect(rating)}
          >
            <Icon size={16} aria-hidden="true" />
          </Button>
        );
      })}
    </div>
  );
}
