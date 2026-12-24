// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useConversation } from '../hooks/use-conversation';

vi.mock('../hooks/use-conversation', () => ({
  useConversation: vi.fn(),
}));

vi.mock('../hooks/use-theme', () => ({
  useTheme: () => ({ dark: false, toggle: vi.fn() }),
}));

vi.mock('./chat-header', () => ({
  ChatHeader: ({
    onClear,
    canClear,
  }: {
    onClear: () => void;
    canClear: boolean;
  }) =>
    canClear ? <button onClick={onClear}>Clear conversation</button> : null,
}));

vi.mock('../../../components/shared/conversation-message-list', () => ({
  ConversationMessageList: ({ messages }: { messages: unknown[] }) => (
    <div data-testid="messages">{messages.length} messages</div>
  ),
}));

vi.mock('./conversation-composer', () => ({
  ConversationComposer: () => <div />,
}));

import { ChatScreen } from './chat-screen';

afterEach(cleanup);

const mockChat = {
  messages: [
    { role: 'user', content: 'Hello' },
    { role: 'assistant', content: 'Hi!' },
  ],
  isPending: false,
  draft: '',
  sendError: false,
  full: false,
  clear: vi.fn(),
  retryMessage: vi.fn(),
  setDraft: vi.fn(),
  submitMessage: vi.fn(),
} as unknown as ReturnType<typeof useConversation>;

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };

  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };

  vi.clearAllMocks();
  vi.mocked(useConversation).mockReturnValue(mockChat);
});

describe('ChatScreen clear confirmation', () => {
  it('opens confirmation without clearing messages', () => {
    render(<ChatScreen />);

    fireEvent.click(screen.getByRole('button', { name: 'Clear conversation' }));

    expect(screen.getByRole('alertdialog')).toBeTruthy();
    expect(screen.getByTestId('messages').textContent).toBe('2 messages');
    expect(mockChat.clear).not.toHaveBeenCalled();
  });

  it('cancels clearing and preserves messages', () => {
    render(<ChatScreen />);

    fireEvent.click(screen.getByRole('button', { name: 'Clear conversation' }));

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByTestId('messages').textContent).toBe('2 messages');
    expect(mockChat.clear).not.toHaveBeenCalled();
  });

  it('clears messages when confirmation is accepted', () => {
    render(<ChatScreen />);

    fireEvent.click(screen.getByRole('button', { name: 'Clear conversation' }));

    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(mockChat.clear).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
});
