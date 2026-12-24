// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { ArchiveThreadConfirmationDialog } from './archive-thread-confirmation-dialog';

beforeAll(() => {
  // jsdom does not implement the native modal dialog API.
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});

afterEach(cleanup);
afterAll(() => {
  delete (HTMLDialogElement.prototype as Partial<HTMLDialogElement>).showModal;
  delete (HTMLDialogElement.prototype as Partial<HTMLDialogElement>).close;
});

describe('ArchiveThreadConfirmationDialog', () => {
  const onCancel = vi.fn();
  const onConfirm = vi.fn();

  afterEach(() => {
    onCancel.mockClear();
    onConfirm.mockClear();
  });

  it('renders nothing when closed and opens a labelled modal when requested', () => {
    const { container, rerender } = render(
      <ArchiveThreadConfirmationDialog
        isOpen={false}
        onCancel={onCancel}
        onConfirm={onConfirm}
      />,
    );
    expect(container.firstChild).toBeNull();

    rerender(
      <ArchiveThreadConfirmationDialog
        isOpen
        threadTitle="Project ideas"
        onCancel={onCancel}
        onConfirm={onConfirm}
      />,
    );
    const dialog = screen.getByRole('dialog', {
      name: 'Archive conversation thread',
    });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('aria-labelledby')).toBe('archive-dialog-title');
    expect(dialog.hasAttribute('open')).toBe(true);
    expect(screen.getByText('Project ideas')).toBeTruthy();
  });

  it('uses a fallback for a missing or blank title', () => {
    const { rerender } = render(
      <ArchiveThreadConfirmationDialog
        isOpen
        onCancel={onCancel}
        onConfirm={onConfirm}
      />,
    );
    expect(screen.getByText('this conversation thread')).toBeTruthy();
    rerender(
      <ArchiveThreadConfirmationDialog
        isOpen
        threadTitle="  "
        onCancel={onCancel}
        onConfirm={onConfirm}
      />,
    );
    expect(screen.getByText('this conversation thread')).toBeTruthy();
  });

  it('restores focus to the opener after the dialog is removed', () => {
    const { rerender } = render(
      <>
        <button type="button">Open dialog</button>
        <ArchiveThreadConfirmationDialog
          isOpen={false}
          onCancel={onCancel}
          onConfirm={onConfirm}
        />
      </>,
    );
    const opener = screen.getByRole('button', { name: 'Open dialog' });
    opener.focus();
    rerender(
      <>
        <button type="button">Open dialog</button>
        <ArchiveThreadConfirmationDialog
          isOpen
          onCancel={onCancel}
          onConfirm={onConfirm}
        />
      </>,
    );
    screen.getByRole('button', { name: 'Cancel' }).focus();
    rerender(
      <>
        <button type="button">Open dialog</button>
        <ArchiveThreadConfirmationDialog
          isOpen={false}
          onCancel={onCancel}
          onConfirm={onConfirm}
        />
      </>,
    );
    expect(document.activeElement).toBe(opener);
  });

  it('calls the appropriate action and handles Escape as cancellation', () => {
    render(
      <ArchiveThreadConfirmationDialog
        isOpen
        onCancel={onCancel}
        onConfirm={onConfirm}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Archive' }));
    fireEvent(
      screen.getByRole('dialog'),
      new Event('cancel', { cancelable: true }),
    );
    expect(onCancel).toHaveBeenCalledTimes(2);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('keeps Cancel available while submitting and blocks confirmation', () => {
    render(
      <ArchiveThreadConfirmationDialog
        isOpen
        isSubmitting
        onCancel={onCancel}
        onConfirm={onConfirm}
      />,
    );

    const cancel = screen.getByRole('button', {
      name: 'Cancel',
    }) as HTMLButtonElement;
    const confirm = screen.getByRole('button', {
      name: 'Archive',
    }) as HTMLButtonElement;

    expect(cancel.disabled).toBe(false);
    expect(confirm.disabled).toBe(true);

    fireEvent.click(cancel);
    fireEvent.click(confirm);
    fireEvent(
      screen.getByRole('dialog'),
      new Event('cancel', { cancelable: true }),
    );

    expect(onCancel).toHaveBeenCalledTimes(2);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
