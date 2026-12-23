import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  MessageSquare,
  Mic,
  MicOff,
  PhoneOff,
  Video,
  VideoOff,
} from 'lucide-react';
import { copyToClipboard } from '../../utils/format.js';

interface MeetingControlsProps {
  micEnabled: boolean;
  cameraEnabled: boolean;
  chatOpen: boolean;
  unreadCount: number;
  isHost: boolean;
  inviteUrl: string;
  onToggleMic: () => void;
  onToggleCamera: () => void;
  onToggleChat: () => void;
  onLeave: () => void;
  onEndMeeting: () => void;
}

export function MeetingControls({
  micEnabled,
  cameraEnabled,
  chatOpen,
  unreadCount,
  isHost,
  inviteUrl,
  onToggleMic,
  onToggleCamera,
  onToggleChat,
  onLeave,
  onEndMeeting,
}: MeetingControlsProps) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleCopy = async () => {
    const ok = await copyToClipboard(inviteUrl);
    if (!ok) {
      return;
    }
    setCopied(true);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setCopied(false);
    }, 2000);
  };

  const baseBtn =
    'relative inline-flex h-12 w-12 items-center justify-center rounded-full transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0F1117]';

  return (
    <div className="flex flex-wrap items-center justify-center gap-2.5 sm:gap-3">
      <button
        type="button"
        onClick={onToggleMic}
        aria-label={micEnabled ? 'Mute microphone' : 'Unmute microphone'}
        aria-pressed={!micEnabled}
        title={micEnabled ? 'Mute microphone' : 'Unmute microphone'}
        className={`${baseBtn} ${
          micEnabled
            ? 'bg-[#1B1E27] text-white border border-white/10 hover:bg-[#262A36]'
            : 'bg-[#DC2626] text-white hover:bg-red-700'
        }`}
      >
        {micEnabled ? (
          <Mic className="h-5 w-5" aria-hidden="true" />
        ) : (
          <MicOff className="h-5 w-5" aria-hidden="true" />
        )}
      </button>

      <button
        type="button"
        onClick={onToggleCamera}
        aria-label={cameraEnabled ? 'Turn off camera' : 'Turn on camera'}
        aria-pressed={!cameraEnabled}
        title={cameraEnabled ? 'Turn off camera' : 'Turn on camera'}
        className={`${baseBtn} ${
          cameraEnabled
            ? 'bg-[#1B1E27] text-white border border-white/10 hover:bg-[#262A36]'
            : 'bg-[#DC2626] text-white hover:bg-red-700'
        }`}
      >
        {cameraEnabled ? (
          <Video className="h-5 w-5" aria-hidden="true" />
        ) : (
          <VideoOff className="h-5 w-5" aria-hidden="true" />
        )}
      </button>

      <button
        type="button"
        onClick={onToggleChat}
        aria-label={chatOpen ? 'Close chat' : 'Open chat'}
        aria-pressed={chatOpen}
        title={chatOpen ? 'Close chat' : 'Open chat'}
        className={`${baseBtn} ${
          chatOpen
            ? 'bg-[#4F46E5] text-white hover:bg-[#4338CA]'
            : 'bg-[#1B1E27] text-white border border-white/10 hover:bg-[#262A36]'
        }`}
      >
        <MessageSquare className="h-5 w-5" aria-hidden="true" />
        {!chatOpen && unreadCount > 0 && (
          <span
            className="absolute -top-0.5 -right-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#4F46E5] px-1 text-[11px] font-semibold text-white ring-2 ring-[#0F1117]"
            aria-label={`${unreadCount} unread messages`}
          >
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      <button
        type="button"
        onClick={() => void handleCopy()}
        aria-label={copied ? 'Invite link copied' : 'Copy invite link'}
        title={copied ? 'Copied' : 'Copy invite link'}
        className={`${baseBtn} bg-[#1B1E27] text-white border border-white/10 hover:bg-[#262A36]`}
      >
        {copied ? (
          <Check className="h-5 w-5 text-[#16A34A]" aria-hidden="true" />
        ) : (
          <Copy className="h-5 w-5" aria-hidden="true" />
        )}
      </button>

      <button
        type="button"
        onClick={onLeave}
        aria-label="Leave meeting"
        title="Leave meeting"
        className="inline-flex h-12 items-center gap-2 rounded-full bg-[#DC2626] px-4 sm:px-5 text-sm font-medium text-white hover:bg-red-700 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0F1117]"
      >
        <PhoneOff className="h-4 w-4" aria-hidden="true" />
        <span className="hidden sm:inline">Leave</span>
      </button>

      {isHost && (
        <button
          type="button"
          onClick={onEndMeeting}
          aria-label="End meeting for everyone"
          title="End meeting for everyone"
          className="inline-flex h-12 items-center rounded-full border border-red-500/40 bg-red-950/60 px-4 text-xs font-medium text-red-200 hover:bg-red-900/70 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0F1117]"
        >
          End for all
        </button>
      )}
    </div>
  );
}
