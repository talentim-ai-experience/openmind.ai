import { useEffect, useRef, useState } from 'react';

const COPY_FEEDBACK_DURATION_MS = 2500;

export function useCopyMessage(text: string) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const request = useRef(0);

  useEffect(() => {
    return () => {
      request.current++;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  async function copy() {
    const current = ++request.current;
    if (timer.current) clearTimeout(timer.current);
    setStatus('idle');
    try {
      await navigator.clipboard.writeText(text);
      if (current !== request.current) return;
      setStatus('copied');
      timer.current = setTimeout(
        () => setStatus('idle'),
        COPY_FEEDBACK_DURATION_MS,
      );
    } catch {
      if (current === request.current) setStatus('error');
    }
  }

  return { status, copy };
}
