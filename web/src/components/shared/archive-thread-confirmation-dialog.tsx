import { Button } from '../system/button';
import { ARCHIVE_THREAD_CONFIRMATION_COPY as COPY } from './archive-thread-confirmation-dialog.copy';
import type { ArchiveThreadConfirmationDialogProps } from './archive-thread-confirmation-dialog.types';
import { useArchiveThreadDialog } from './use-archive-thread-dialog';

export type { ArchiveThreadConfirmationDialogProps } from './archive-thread-confirmation-dialog.types';

export function ArchiveThreadConfirmationDialog({
  isOpen,
  threadTitle,
  onConfirm,
  onCancel,
  isSubmitting = false,
}: ArchiveThreadConfirmationDialogProps) {
  const dialogRef = useArchiveThreadDialog(isOpen);

  if (!isOpen) return null;

  return (
    <dialog
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="archive-dialog-title"
      aria-describedby="archive-dialog-description"
      onCancel={(event) => {
        event.preventDefault();
        if (!isSubmitting) onCancel();
      }}
      className="m-auto w-[min(90vw,28rem)] rounded-2xl border border-[var(--line,#e7e5eb)] bg-[var(--surface,#fcfcfd)] p-6 text-[var(--ink,#29272f)] shadow-xl backdrop:bg-black/50"
    >
      <h2 id="archive-dialog-title" className="text-lg font-semibold">
        {COPY.title}
      </h2>
      <p id="archive-dialog-description" className="mt-3 break-words">
        {COPY.description}{' '}
        <bdi>{threadTitle?.trim() || COPY.fallbackTitle}</bdi>
      </p>
      <div className="mt-6 flex flex-wrap justify-end gap-3">
        <Button
          type="button"
          variant="ghost"
          disabled={isSubmitting}
          onClick={onCancel}
        >
          {COPY.cancel}
        </Button>
        <Button type="button" disabled={isSubmitting} onClick={onConfirm}>
          {COPY.confirm}
        </Button>
      </div>
    </dialog>
  );
}
