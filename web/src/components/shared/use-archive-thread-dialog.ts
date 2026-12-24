import { useEffect, useRef } from 'react';

export function useArchiveThreadDialog(isOpen: boolean) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!isOpen || !dialog || typeof dialog.showModal !== 'function') {
      return;
    }

    const opener = document.activeElement;
    dialog.showModal();

    return () => {
      dialog.close();

      if (opener instanceof HTMLElement && opener.isConnected) {
        opener.focus();
      }
    };
  }, [isOpen]);

  return dialogRef;
}
