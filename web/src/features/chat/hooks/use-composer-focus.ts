import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';

export function useComposerFocus(
  disabled: boolean,
  externalRef?: RefObject<HTMLTextAreaElement | null>,
) {
  const internalRef = useRef<HTMLTextAreaElement>(null);
  const inputRef = externalRef ?? internalRef;
  const restoreFocus = useRef(false);

  useEffect(() => {
    if (disabled || !restoreFocus.current) return;
    restoreFocus.current = false;
    inputRef.current?.focus({ preventScroll: true });
  }, [disabled, inputRef]);

  const focusAfterReply = () => {
    restoreFocus.current = true;
  };

  return { inputRef, focusAfterReply };
}
