import { useCallback, useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import type { ChatMessage, SocketAck } from '@meetly/shared';
import { meetingApi } from '../services/api.js';
import type { LocalChatMessage } from '../types/index.js';
import { generateClientMessageId } from '../utils/format.js';

interface UseChatOptions {
  roomId: string;
  enabled: boolean;
  participantId: string | null;
  socket: Socket | null;
  isOpen: boolean;
  onError?: (message: string) => void;
}

function messageKey(senderId: string, clientMessageId: string): string {
  return `${senderId}:${clientMessageId}`;
}

function toLocalMessage(message: ChatMessage): LocalChatMessage {
  return {
    id: message.id,
    clientMessageId: message.clientMessageId,
    roomId: message.roomId,
    senderId: message.senderId,
    text: message.text,
    createdAt: message.createdAt,
    status: 'sent',
  };
}

function mergeMessages(existing: LocalChatMessage[], incoming: ChatMessage[]): LocalChatMessage[] {
  const byCompositeKey = new Map<string, LocalChatMessage>();
  const byServerId = new Map<string, string>();

  for (const item of existing) {
    const key = messageKey(item.senderId, item.clientMessageId);
    byCompositeKey.set(key, item);
    if (item.id) {
      byServerId.set(item.id, key);
    }
  }

  for (const raw of incoming) {
    const existingKey = byServerId.get(raw.id);
    if (existingKey) {
      byCompositeKey.set(existingKey, toLocalMessage(raw));
      continue;
    }
    const key = messageKey(raw.senderId, raw.clientMessageId);
    byCompositeKey.set(key, toLocalMessage(raw));
    byServerId.set(raw.id, key);
  }

  return Array.from(byCompositeKey.values()).sort((a, b) => {
    const diff = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    if (diff !== 0) {
      return diff;
    }
    return (a.id ?? a.clientMessageId).localeCompare(b.id ?? b.clientMessageId);
  });
}

export function useChat({ roomId, enabled, participantId, socket, isOpen, onError }: UseChatOptions) {
  const [messages, setMessages] = useState<LocalChatMessage[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);

  const isOpenRef = useRef(isOpen);
  const participantIdRef = useRef(participantId);
  const seenServerIdsRef = useRef<Set<string>>(new Set());
  const pendingTimersRef = useRef<Map<string, number>>(new Map());
  const onErrorRef = useRef(onError);

  useEffect(() => {
    const timers = pendingTimersRef.current;
    return () => {
      for (const timerId of timers.values()) {
        window.clearTimeout(timerId);
      }
      timers.clear();
    };
  }, []);

  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  useEffect(() => {
    isOpenRef.current = isOpen;
    if (isOpen) {
      setUnreadCount(0);
    }
  }, [isOpen]);

  useEffect(() => {
    participantIdRef.current = participantId;
  }, [participantId]);

  const fetchLatestHistory = useCallback(async () => {
    if (!enabled) {
      return;
    }
    setIsLoadingHistory(true);
    try {
      const data = await meetingApi.getMessages(roomId, { limit: 50 });
      for (const m of data.messages) {
        seenServerIdsRef.current.add(m.id);
      }
      setMessages((prev) => mergeMessages(prev, data.messages));
      setNextCursor((prev) => prev ?? data.nextCursor);
      setHasMore((prev) => (prev ? prev : data.hasMore));
    } catch {
      // Non-fatal: live messages continue arriving and reconnect retries history sync.
    } finally {
      setIsLoadingHistory(false);
    }
  }, [enabled, roomId]);

  useEffect(() => {
    if (enabled) {
      void fetchLatestHistory();
    }
  }, [enabled, fetchLatestHistory]);

  const loadOlderMessages = useCallback(async () => {
    if (!nextCursor || isLoadingOlder) {
      return;
    }
    setIsLoadingOlder(true);
    try {
      const data = await meetingApi.getMessages(roomId, { limit: 50, before: nextCursor });
      for (const m of data.messages) {
        seenServerIdsRef.current.add(m.id);
      }
      setMessages((prev) => mergeMessages(prev, data.messages));
      setNextCursor(data.nextCursor);
      setHasMore(data.hasMore);
    } catch {
      onErrorRef.current?.('Unable to load older messages. Please try again.');
    } finally {
      setIsLoadingOlder(false);
    }
  }, [roomId, nextCursor, isLoadingOlder]);

  useEffect(() => {
    if (!socket) {
      return;
    }

    const handleIncomingMessage = (message: ChatMessage) => {
      const isNewServerMessage = !seenServerIdsRef.current.has(message.id);
      seenServerIdsRef.current.add(message.id);

      setMessages((prev) => mergeMessages(prev, [message]));

      if (isNewServerMessage && !isOpenRef.current && message.senderId !== participantIdRef.current) {
        setUnreadCount((count) => count + 1);
      }
    };

    socket.on('chat:message', handleIncomingMessage);
    return () => {
      socket.off('chat:message', handleIncomingMessage);
    };
  }, [socket]);

  const emitChatMessage = useCallback(
    (clientMessageId: string, text: string) => {
      if (!socket?.connected) {
        setMessages((prev) =>
          prev.map((item) =>
            item.clientMessageId === clientMessageId
              ? { ...item, status: 'failed', errorMessage: 'Offline — reconnect to retry.' }
              : item,
          ),
        );
        return;
      }

      const existingTimer = pendingTimersRef.current.get(clientMessageId);
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
      }

      const timeoutId = window.setTimeout(() => {
        pendingTimersRef.current.delete(clientMessageId);
        setMessages((prev) =>
          prev.map((item) =>
            item.clientMessageId === clientMessageId && item.status === 'pending'
              ? { ...item, status: 'failed', errorMessage: 'Message timed out. Tap to retry.' }
              : item,
          ),
        );
      }, 10_000);
      pendingTimersRef.current.set(clientMessageId, timeoutId);

      socket.emit(
        'chat:send',
        { roomId, clientMessageId, text },
        (ack: SocketAck<ChatMessage>) => {
          const t = pendingTimersRef.current.get(clientMessageId);
          if (t !== undefined) {
            window.clearTimeout(t);
            pendingTimersRef.current.delete(clientMessageId);
          }
          if (!ack.ok) {
            setMessages((prev) =>
              prev.map((item) =>
                item.clientMessageId === clientMessageId
                  ? { ...item, status: 'failed', errorMessage: ack.error.message }
                  : item,
              ),
            );
            return;
          }
          setMessages((prev) => mergeMessages(prev, [ack.data]));
        },
      );
    },
    [socket, roomId],
  );

  const sendMessage = useCallback(
    (rawText: string) => {
      const text = rawText.trim();
      if (!text || !participantId) {
        return;
      }

      const clientMessageId = generateClientMessageId();
      const optimistic: LocalChatMessage = {
        id: null,
        clientMessageId,
        roomId,
        senderId: participantId,
        text,
        createdAt: new Date().toISOString(),
        status: 'pending',
      };

      setMessages((prev) => [...prev, optimistic]);
      emitChatMessage(clientMessageId, text);
    },
    [roomId, participantId, emitChatMessage],
  );

  const retryMessage = useCallback(
    (clientMessageId: string) => {
      const target = messages.find((m) => m.clientMessageId === clientMessageId);
      if (!target) {
        return;
      }
      setMessages((prev) =>
        prev.map((item) =>
          item.clientMessageId === clientMessageId
            ? { ...item, status: 'pending', errorMessage: undefined }
            : item,
        ),
      );
      emitChatMessage(clientMessageId, target.text);
    },
    [messages, emitChatMessage],
  );

  const resetChat = useCallback(() => {
    setMessages([]);
    setNextCursor(null);
    setHasMore(false);
    setUnreadCount(0);
  }, []);

  return {
    messages,
    hasMore,
    isLoadingHistory,
    isLoadingOlder,
    unreadCount,
    sendMessage,
    retryMessage,
    loadOlderMessages,
    syncHistory: fetchLatestHistory,
    resetChat,
  };
}
