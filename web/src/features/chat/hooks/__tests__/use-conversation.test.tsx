// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import {
  MutationObserver,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import { Activity, type ReactNode } from 'react';
import { sendConversationMessage } from '../../api/chat-api';
import { useConversation } from '../use-conversation';

vi.mock('../../api/chat-api', () => ({ sendConversationMessage: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.mocked(sendConversationMessage).mockReset();
});

function rejectWhenAborted(signal: AbortSignal) {
  return new Promise<never>((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('aborted')));
  });
}

function renderConversation() {
  const client = new QueryClient();
  let mode: 'visible' | 'hidden' = 'visible';
  function wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>
        <Activity mode={mode}>{children}</Activity>
      </QueryClientProvider>
    );
  }
  const view = renderHook(useConversation, { wrapper });
  async function setMode(next: typeof mode) {
    mode = next;
    await act(async () => view.rerender());
  }
  return { ...view, setMode };
}

const SCENARIOS = [
  {
    status: 'pending',
    isPending: true,
    sendError: false,
    respond: (_turn: unknown, signal: AbortSignal) => rejectWhenAborted(signal),
  },
  {
    status: 'rejected',
    isPending: false,
    sendError: true,
    respond: () => Promise.reject(new Error('network')),
  },
];

describe.each(SCENARIOS)(
  'useConversation cleanup while a mutation is $status',
  ({ isPending, sendError, respond }) => {
    async function renderWithSentMessage() {
      vi.mocked(sendConversationMessage).mockImplementation(respond);
      const view = renderConversation();
      act(() => view.result.current.setDraft('Question'));
      act(() => view.result.current.submitMessage());
      await waitFor(() =>
        expect(view.result.current).toMatchObject({ isPending, sendError }),
      );
      return view;
    }

    it('resets the mutation when the hook unmounts', async () => {
      const reset = vi.spyOn(MutationObserver.prototype, 'reset');
      const { unmount } = await renderWithSentMessage();
      expect(reset).not.toHaveBeenCalled();
      unmount();
      expect(reset).toHaveBeenCalledTimes(1);
    });

    it('shows no stale status when preserved state becomes visible again', async () => {
      const { result, setMode } = await renderWithSentMessage();
      await setMode('hidden');
      await setMode('visible');
      expect(result.current).toMatchObject({
        isPending: false,
        sendError: false,
      });
    });
  },
);
