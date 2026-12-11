export interface ArchiveThreadConfirmationDialogProps {
  isOpen: boolean;
  threadTitle?: string;
  onConfirm: () => void;
  onCancel: () => void;
  isSubmitting?: boolean;
}
