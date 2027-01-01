import { Send } from 'lucide-react';
import { Button, Textarea } from '../../../components/system';
import { useComposerFocus } from '../hooks/use-composer-focus';
import { useComposerSize } from '../hooks/use-composer-size';
import type { ComposerProps } from '../types/chat';
import { CHAT_COPY as COPY } from '../constants/copy';
import { MAX_MESSAGE_LENGTH } from '../constants/limits';
export function ConversationComposer({
  draft,
  disabled,
  canSend = true,
  inputRef: externalRef,
  onChange,
  onSubmit,
}: ComposerProps) {
  const { inputRef, focusAfterReply } = useComposerFocus(disabled, externalRef);
  useComposerSize(inputRef, draft);
  const submit = () => {
    if (disabled || !canSend || !draft.trim()) return;
    focusAfterReply();
    onSubmit();
  };
  return (
    <div className="composer">
      <Textarea
        ref={inputRef}
        aria-label={COPY.messageLabel}
        className="composer-input"
        disabled={disabled}
        dir="auto"
        maxLength={MAX_MESSAGE_LENGTH}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (
            event.key === 'Enter' &&
            !event.shiftKey &&
            !event.nativeEvent.isComposing
          ) {
            event.preventDefault();
            submit();
          }
        }}
        placeholder={COPY.placeholder}
        rows={1}
        value={draft}
      />
      <Button
        aria-label={COPY.send}
        className="send-button"
        disabled={disabled || !canSend || !draft.trim()}
        onClick={submit}
        type="button"
      >
        <Send aria-hidden="true" size={18} />
      </Button>
    </div>
  );
}
