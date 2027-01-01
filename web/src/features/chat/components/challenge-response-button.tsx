import { Button } from '../../../components/system';
import { CHAT_COPY as COPY } from '../constants/copy';
import type { ChallengeResponseButtonProps } from '../types/chat';

export function ChallengeResponseButton({
  disabled,
  onChallenge,
}: ChallengeResponseButtonProps) {
  return (
    <Button
      type="button"
      variant="ghost"
      aria-label={COPY.challengeResponse}
      disabled={disabled}
      onClick={onChallenge}
    >
      {COPY.challengeResponse}
    </Button>
  );
}
