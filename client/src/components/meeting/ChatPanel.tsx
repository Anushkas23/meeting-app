import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AlertCircle, ChevronUp, Loader2, RotateCcw, Send, X } from 'lucide-react';
import { MESSAGE_TEXT_MAX_LENGTH } from '@meetly/shared';
import type { LocalChatMessage } from '../../types/index.js';
import { formatMessageTime } from '../../utils/format.js';

interface ChatPanelProps {
  open: boolean;
  onClose: () => void;
  messages: LocalChatMessage[];
  participantId: string | null;
  peerName: string | null;
  hasMore: boolean;
  isLoadingHistory: boolean;
  isLoadingOlder: boolean;
  onLoadOlder: () => void;
  onSend: (text: string) => void;
  onRetry: (clientMessageId: string) => void;
}

export function ChatPanel({
  open,
  onClose,
  messages,
  participantId,
  peerName,
  hasMore,
  isLoadingHistory,
  isLoadingOlder,
  onLoadOlder,
  onSend,
  onRetry,
}: ChatPanelProps) {
  const [draft, setDraft] = useState('');
  const listRef = useRef<HTMLDivElement | null>(null);
  const prevLengthRef = useRef(0);

  useEffect(() => {
    if (!open || !listRef.current) {
      return;
    }
    const container = listRef.current;
    const isNearBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 140;
    const addedMessage = messages.length > prevLengthRef.current;
    if (prevLengthRef.current === 0 || (addedMessage && isNearBottom)) {
      container.scrollTop = container.scrollHeight;
    }
    prevLengthRef.current = messages.length;
  }, [open, messages]);

  if (!open) {
    return null;
  }

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) {
      return;
    }
    onSend(trimmed);
    setDraft('');
  };

  return (
    <aside
      aria-label="Meeting chat"
      className="fixed inset-0 z-40 flex flex-col bg-[#1B1E27] md:static md:inset-auto md:h-full md:w-80 lg:w-96 md:rounded-[16px] md:border md:border-white/10 shrink-0"
    >
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-white">Chat</h2>
          <p className="text-xs text-slate-400">Messages are saved for this meeting</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close chat panel"
          className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div ref={listRef} className="chat-scroll flex-1 overflow-y-auto px-4 py-3 space-y-3">
        {hasMore && (
          <div className="flex justify-center">
            <button
              type="button"
              onClick={onLoadOlder}
              disabled={isLoadingOlder}
              className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-[#262A36] px-3 py-1 text-xs text-slate-300 hover:bg-[#313646] disabled:opacity-60 cursor-pointer"
            >
              {isLoadingOlder ? (
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
              ) : (
                <ChevronUp className="h-3 w-3" aria-hidden="true" />
              )}
              Load older messages
            </button>
          </div>
        )}

        {isLoadingHistory && messages.length === 0 && (
          <div className="flex h-32 items-center justify-center text-xs text-slate-400">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
            Loading chat history...
          </div>
        )}

        {!isLoadingHistory && messages.length === 0 && (
          <div className="flex h-40 flex-col items-center justify-center text-center text-xs text-slate-400 px-4">
            <p className="font-medium text-slate-300">No messages yet</p>
            <p className="mt-1">Send a note, link, or question during your conversation.</p>
          </div>
        )}

        {messages.map((message) => {
          const isMine = message.senderId === participantId;
          const senderLabel = isMine ? 'You' : peerName ?? 'Participant';

          return (
            <div
              key={message.id ?? `${message.senderId}:${message.clientMessageId}`}
              className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
            >
              <div className="mb-1 flex items-center gap-1.5 text-[11px] text-slate-400">
                <span className="font-medium text-slate-300">{senderLabel}</span>
                <span>{formatMessageTime(message.createdAt)}</span>
              </div>
              <div
                className={`max-w-[85%] rounded-[12px] px-3 py-2 text-sm leading-relaxed break-words whitespace-pre-wrap ${
                  isMine
                    ? 'bg-[#4F46E5] text-white'
                    : 'bg-[#262A36] text-slate-100 border border-white/5'
                } ${message.status === 'pending' ? 'opacity-70' : ''}`}
              >
                {message.text}
              </div>

              {message.status === 'pending' && (
                <span className="mt-1 text-[11px] text-slate-400">Sending...</span>
              )}

              {message.status === 'failed' && (
                <button
                  type="button"
                  onClick={() => onRetry(message.clientMessageId)}
                  className="mt-1 inline-flex items-center gap-1 text-[11px] text-red-400 hover:text-red-300 cursor-pointer"
                >
                  <AlertCircle className="h-3 w-3" aria-hidden="true" />
                  <span>{message.errorMessage ?? 'Failed to send.'}</span>
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
            </div>
          );
        })}
      </div>

      <form onSubmit={handleSubmit} className="border-t border-white/10 p-3">
        <div className="flex items-end gap-2">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit(e);
              }
            }}
            placeholder="Write a message..."
            maxLength={MESSAGE_TEXT_MAX_LENGTH}
            rows={1}
            aria-label="Chat message"
            className="max-h-28 min-h-[42px] flex-1 resize-none rounded-[12px] border border-white/10 bg-[#0F1117] px-3 py-2.5 text-sm text-white placeholder-slate-500 focus:border-[#4F46E5] focus:outline-none"
          />
          <button
            type="submit"
            disabled={!draft.trim()}
            aria-label="Send message"
            className="inline-flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-[12px] bg-[#4F46E5] text-white hover:bg-[#4338CA] disabled:opacity-40 transition-colors cursor-pointer disabled:cursor-not-allowed"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </form>
    </aside>
  );
}
