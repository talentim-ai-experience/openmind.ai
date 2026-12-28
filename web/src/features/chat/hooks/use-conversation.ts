import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { sendConversationMessage } from '../api/chat-api';
import type { ChatMessage, ChatTurn } from '../types/chat';
import { buildChatTurn, isContextFull } from '../utils/context';
export function useConversation() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const lastTurn = useRef<ChatTurn | null>(null);
  const controller = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  const send = useMutation({
    mutationFn: async (turn: ChatTurn) => {
      controller.current = new AbortController();
      return sendConversationMessage(turn, controller.current.signal);
    },
    retry: false,
    gcTime: 0,
    onSuccess: (result) => {
      if (!mounted.current || !lastTurn.current) return;
      const text = lastTurn.current.messages.at(-1)!.content;
      setMessages((previous) => [
        ...previous,
        { id: crypto.randomUUID(), role: 'user', text },
        { id: crypto.randomUUID(), role: 'assistant', text: result.answer },
      ]);
      lastTurn.current = null;
      setDraft('');
    },
  });
  useEffect(() => {
    mounted.current = true;
    const reset = () => {
      mounted.current = false;
      controller.current?.abort();
      lastTurn.current = null;
      setMessages([]);
      setDraft('');
      send.reset();
    };
    const show = () => {
      mounted.current = true;
    };
    window.addEventListener('pagehide', reset);
    window.addEventListener('pageshow', show);
    return () => {
      mounted.current = false;
      controller.current?.abort();
      lastTurn.current = null;
      window.removeEventListener('pagehide', reset);
      window.removeEventListener('pageshow', show);
      send.reset();
    };
  }, [send.reset]);
  function submitMessage() {
    if (!draft.trim() || lastTurn.current || isContextFull(messages, draft))
      return;
    const turn = buildChatTurn(messages, draft.trim());
    lastTurn.current = turn;
    setDraft('');
    send.mutate(turn);
  }
  function retryMessage() {
    if (lastTurn.current && !send.isPending) send.mutate(lastTurn.current);
  }
  function clear() {
    if (send.isPending) return;
    lastTurn.current = null;
    setMessages([]);
    setDraft('');
    send.reset();
  }
  const pendingText = lastTurn.current?.messages.at(-1)?.content;
  const pendingMessage: ChatMessage | null = pendingText
    ? { id: 'pending', role: 'user', text: pendingText }
    : null;
  const displayMessages = pendingMessage
    ? [...messages, pendingMessage]
    : messages;
  return {
    messages: displayMessages,
    draft,
    setDraft,
    submitMessage,
    retryMessage,
    clear,
    isPending: send.isPending,
    sendError: send.isError,
    full: isContextFull(messages, draft),
  };
}
