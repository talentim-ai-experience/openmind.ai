import { useEffect, useLayoutEffect, useRef, useState } from 'react';

const VIEWPORT_MARGIN = 8;

export function useCopyHint(enabled: boolean) {
  const buttonRef = useRef<HTMLSpanElement>(null);
  const hintRef = useRef<HTMLSpanElement>(null);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const visible = enabled && (hovered || focused) && !dismissed;

  useLayoutEffect(() => {
    if (!visible) return;
    function positionHint() {
      const button = buttonRef.current;
      const hint = hintRef.current;
      if (!button || !hint) return;
      const anchor = button.getBoundingClientRect();
      const bounds = hint.getBoundingClientRect();
      const left = Math.max(
        VIEWPORT_MARGIN,
        Math.min(
          anchor.left,
          window.innerWidth - bounds.width - VIEWPORT_MARGIN,
        ),
      );
      let top = anchor.bottom;
      if (top + bounds.height > window.innerHeight - VIEWPORT_MARGIN) {
        top = Math.max(VIEWPORT_MARGIN, anchor.top - bounds.height);
      }
      hint.style.left = `${left}px`;
      hint.style.top = `${top}px`;
    }
    positionHint();
    window.addEventListener('resize', positionHint);
    window.addEventListener('scroll', positionHint, true);
    return () => {
      window.removeEventListener('resize', positionHint);
      window.removeEventListener('scroll', positionHint, true);
    };
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    function dismiss(event: KeyboardEvent) {
      if (event.key === 'Escape') setDismissed(true);
    }
    window.addEventListener('keydown', dismiss);
    return () => window.removeEventListener('keydown', dismiss);
  }, [visible]);

  function showHover() {
    setDismissed(false);
    setHovered(true);
  }
  function showFocus() {
    setDismissed(false);
    setFocused(true);
  }

  return {
    buttonRef,
    hintRef,
    visible,
    showHover,
    showFocus,
    setHovered,
    setFocused,
  };
}
