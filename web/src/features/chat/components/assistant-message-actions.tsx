import type { AssistantMessageActionsProps } from '../types/chat';
import { ChallengeResponseButton } from './challenge-response-button';
import { CopyMessageButton } from './copy-message-button';
import { ResponseFeedback } from './response-feedback';

export function AssistantMessageActions({
  message,
  challengeDisabled,
  onChallenge,
}: AssistantMessageActionsProps) {
  return (
    <div className="message-actions">
      <ChallengeResponseButton
        disabled={challengeDisabled}
        onChallenge={() => onChallenge(message)}
      />
      <ResponseFeedback />
      <CopyMessageButton text={message.text} />
    </div>
  );
}
