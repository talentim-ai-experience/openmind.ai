import { Check, Copy } from 'lucide-react';
import { createPortal } from 'react-dom';
import { Button } from '../../../components/system';
import { CHAT_COPY as COPY } from '../constants/copy';
import { useCopyMessage } from '../hooks/use-copy-message';
import { useCopyHint } from '../hooks/use-copy-hint';

const STATUS_MESSAGES = {
  idle: '',
  copied: COPY.messageCopied,
  error: COPY.copyFailed,
} as const;

export function CopyMessageButton({ text }: { text: string }) {
  const { status, copy } = useCopyMessage(text);
  const copied = status === 'copied';
  const hint = useCopyHint(status === 'idle');
  const portalTarget =
    hint.buttonRef.current?.closest('.chat-screen') ?? document.body;

  return (
    <>
      <span
        ref={hint.buttonRef}
        className="message-copy-anchor"
        onMouseEnter={hint.showHover}
        onMouseLeave={(event) => {
          if (
            !(event.relatedTarget instanceof Node) ||
            !hint.hintRef.current?.contains(event.relatedTarget)
          )
            hint.setHovered(false);
        }}
        onFocus={hint.showFocus}
        onBlur={() => hint.setFocused(false)}
      >
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="message-copy-button"
          aria-label={copied ? COPY.messageCopied : COPY.copyMessage}
          onClick={() => void copy()}
        >
          {copied ? (
            <Check size={16} aria-hidden="true" />
          ) : (
            <Copy size={16} aria-hidden="true" />
          )}
          {copied ? <span aria-hidden="true">{COPY.messageCopied}</span> : null}
        </Button>
      </span>
      {hint.visible &&
        createPortal(
          <span
            ref={hint.hintRef}
            className="message-copy-hint"
            aria-hidden="true"
            onMouseEnter={hint.showHover}
            onMouseLeave={(event) => {
              if (
                !(event.relatedTarget instanceof Node) ||
                !hint.buttonRef.current?.contains(event.relatedTarget)
              )
                hint.setHovered(false);
            }}
          >
            {COPY.copyMessage}
          </span>,
          portalTarget,
        )}
      <span
        role="status"
        className={status === 'error' ? 'message-copy-error' : 'sr-only'}
      >
        {STATUS_MESSAGES[status]}
      </span>
    </>
  );
}
