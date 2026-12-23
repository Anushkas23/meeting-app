import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, Clock, DoorOpen, Home, Plus, RefreshCw, Users, WifiOff } from 'lucide-react';
import { meetingApi } from '../services/api.js';
import { getSavedDisplayName } from '../utils/format.js';
import { BrandLogo } from '../components/common/BrandLogo.js';
import { Button } from '../components/common/Button.js';

export type MeetingStatusVariant =
  | 'ended'
  | 'left'
  | 'invalid'
  | 'expired'
  | 'full'
  | 'failed'
  | 'replaced';

interface MeetingEndedPageProps {
  variant: MeetingStatusVariant;
  onRejoin?: () => void;
  onRetry?: () => void;
}

const variantCopy: Record<
  MeetingStatusVariant,
  { title: string; description: string; iconBg: string; iconColor: string }
> = {
  ended: {
    title: 'The meeting has ended.',
    description: 'The host ended this conversation. Start a new meeting whenever you are ready.',
    iconBg: 'bg-slate-100',
    iconColor: 'text-slate-600',
  },
  left: {
    title: 'You left the meeting.',
    description: 'Your camera and microphone have been turned off. You can rejoin if the meeting is still open.',
    iconBg: 'bg-indigo-50',
    iconColor: 'text-[#4F46E5]',
  },
  invalid: {
    title: 'This meeting link is invalid.',
    description: 'Double-check the link you received or return home to start a new meeting.',
    iconBg: 'bg-red-50',
    iconColor: 'text-[#DC2626]',
  },
  expired: {
    title: 'This meeting has expired.',
    description: 'Meeting links remain active for a limited period. Create a new meeting to continue.',
    iconBg: 'bg-amber-50',
    iconColor: 'text-[#F59E0B]',
  },
  full: {
    title: 'This meeting already has two participants.',
    description: 'Meetly supports private one-to-one conversations with exactly two participants.',
    iconBg: 'bg-amber-50',
    iconColor: 'text-[#F59E0B]',
  },
  failed: {
    title: "We couldn't establish the call.",
    description: 'Check your internet connection and try again.',
    iconBg: 'bg-red-50',
    iconColor: 'text-[#DC2626]',
  },
  replaced: {
    title: 'Connected in another tab.',
    description: 'This meeting session was opened or refreshed in another browser tab.',
    iconBg: 'bg-indigo-50',
    iconColor: 'text-[#4F46E5]',
  },
};

export function MeetingEndedPage({ variant, onRejoin, onRetry }: MeetingEndedPageProps) {
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const copy = variantCopy[variant];

  const handleCreateNew = async () => {
    const savedName = getSavedDisplayName();
    if (!savedName) {
      navigate('/');
      return;
    }
    if (creating) {
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      const created = await meetingApi.create(savedName);
      navigate(`/r/${created.roomId}`);
    } catch {
      setCreateError('Unable to create a new meeting right now. Please return home and try again.');
      setCreating(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      <header className="border-b border-[#E2E8F0] bg-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center px-4 sm:px-6">
          <Link to="/" aria-label="Meetly home">
            <BrandLogo tone="light" />
          </Link>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-12">
        <div className="w-full max-w-md rounded-[16px] border border-[#E2E8F0] bg-white p-8 text-center shadow-sm">
          <div
            className={`mx-auto flex h-14 w-14 items-center justify-center rounded-full ${copy.iconBg} ${copy.iconColor}`}
          >
            {variant === 'ended' && <DoorOpen className="h-7 w-7" aria-hidden="true" />}
            {variant === 'left' && <DoorOpen className="h-7 w-7" aria-hidden="true" />}
            {variant === 'invalid' && <AlertCircle className="h-7 w-7" aria-hidden="true" />}
            {variant === 'expired' && <Clock className="h-7 w-7" aria-hidden="true" />}
            {variant === 'full' && <Users className="h-7 w-7" aria-hidden="true" />}
            {variant === 'failed' && <WifiOff className="h-7 w-7" aria-hidden="true" />}
            {variant === 'replaced' && <RefreshCw className="h-7 w-7" aria-hidden="true" />}
          </div>

          <h1 className="mt-5 text-xl font-semibold tracking-tight text-[#0F172A]">
            {copy.title}
          </h1>
          <p className="mt-2 text-sm text-[#64748B] leading-relaxed">{copy.description}</p>

          {createError && (
            <p className="mt-4 text-xs text-[#DC2626]" role="alert">
              {createError}
            </p>
          )}

          <div className="mt-7 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
            {variant === 'left' && onRejoin && (
              <Button variant="primary" onClick={onRejoin}>
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Rejoin meeting
              </Button>
            )}

            {(variant === 'failed' || variant === 'replaced') && onRetry && (
              <Button variant="primary" onClick={onRetry}>
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                {variant === 'replaced' ? 'Reconnect here' : 'Retry connection'}
              </Button>
            )}

            {variant === 'ended' && (
              <Button variant="primary" onClick={() => void handleCreateNew()} loading={creating}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Create new meeting
              </Button>
            )}

            <Link to="/" className="inline-flex">
              <Button variant={variant === 'ended' || variant === 'left' || variant === 'failed' || variant === 'replaced' ? 'secondary' : 'primary'} className="w-full">
                <Home className="h-4 w-4" aria-hidden="true" />
                Return home
              </Button>
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
