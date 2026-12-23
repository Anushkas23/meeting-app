import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Mic,
  MicOff,
  RefreshCw,
  Video,
  VideoOff,
} from 'lucide-react';
import { DISPLAY_NAME_MAX_LENGTH, type ParticipantRole } from '@meetly/shared';
import type { MediaIssue } from '../../types/index.js';
import { BrandLogo } from '../common/BrandLogo.js';
import { Button } from '../common/Button.js';
import { InviteLink } from './InviteLink.js';
import { VideoTile } from './VideoTile.js';

interface LobbyProps {
  inviteUrl: string;
  initialDisplayName: string;
  role: ParticipantRole | null;
  localStream: MediaStream | null;
  micEnabled: boolean;
  cameraEnabled: boolean;
  mediaIssue: MediaIssue | null;
  isAcquiring: boolean;
  isJoining: boolean;
  joinError: string | null;
  onToggleMic: () => void;
  onToggleCamera: () => void;
  onRetryMedia: () => void;
  onJoin: (displayName: string) => void;
}

export function Lobby({
  inviteUrl,
  initialDisplayName,
  role,
  localStream,
  micEnabled,
  cameraEnabled,
  mediaIssue,
  isAcquiring,
  isJoining,
  joinError,
  onToggleMic,
  onToggleCamera,
  onRetryMedia,
  onJoin,
}: LobbyProps) {
  const [displayName, setDisplayName] = useState(initialDisplayName);
  const [validationError, setValidationError] = useState<string | null>(null);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const cleaned = displayName.trim();
    if (!cleaned) {
      setValidationError('Please enter your display name.');
      return;
    }
    if (cleaned.length > DISPLAY_NAME_MAX_LENGTH) {
      setValidationError(`Display name must be ${DISPLAY_NAME_MAX_LENGTH} characters or fewer.`);
      return;
    }
    setValidationError(null);
    onJoin(cleaned);
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      <header className="border-b border-[#E2E8F0] bg-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link to="/" aria-label="Meetly home">
            <BrandLogo tone="light" />
          </Link>
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#64748B] hover:text-[#0F172A] transition-colors"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to home
          </Link>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 items-center px-4 py-8 sm:px-6 sm:py-12">
        <div className="grid w-full grid-cols-1 gap-8 lg:grid-cols-12 lg:items-center">
          {/* Left: camera preview & device controls */}
          <div className="lg:col-span-7 space-y-4">
            <div className="relative aspect-video w-full overflow-hidden rounded-[16px] bg-[#0F1117] shadow-sm">
              <VideoTile
                stream={localStream}
                displayName={displayName.trim() || 'You'}
                isLocal
                micEnabled={micEnabled}
                cameraEnabled={cameraEnabled}
                className="h-full w-full border-0"
              />

              <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-3">
                <button
                  type="button"
                  onClick={onToggleMic}
                  aria-label={micEnabled ? 'Mute microphone' : 'Unmute microphone'}
                  aria-pressed={!micEnabled}
                  className={`inline-flex h-11 w-11 items-center justify-center rounded-full border transition-colors cursor-pointer ${
                    micEnabled
                      ? 'bg-[#1B1E27]/90 border-white/15 text-white hover:bg-[#262A36]'
                      : 'bg-[#DC2626] border-red-500 text-white hover:bg-red-700'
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
                  className={`inline-flex h-11 w-11 items-center justify-center rounded-full border transition-colors cursor-pointer ${
                    cameraEnabled
                      ? 'bg-[#1B1E27]/90 border-white/15 text-white hover:bg-[#262A36]'
                      : 'bg-[#DC2626] border-red-500 text-white hover:bg-red-700'
                  }`}
                >
                  {cameraEnabled ? (
                    <Video className="h-5 w-5" aria-hidden="true" />
                  ) : (
                    <VideoOff className="h-5 w-5" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            {mediaIssue && (
              <div
                className="flex flex-col gap-3 rounded-[12px] border border-[#F59E0B]/40 bg-amber-50 p-3.5 text-sm text-amber-900 sm:flex-row sm:items-center sm:justify-between"
                role="alert"
              >
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]" aria-hidden="true" />
                  <span>{mediaIssue.message}</span>
                </div>
                {mediaIssue.kind !== 'unsupported' && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={onRetryMedia}
                    loading={isAcquiring}
                    className="shrink-0"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    Retry access
                  </Button>
                )}
              </div>
            )}
          </div>

          {/* Right: join details */}
          <div className="lg:col-span-5">
            <div className="rounded-[16px] border border-[#E2E8F0] bg-white p-6 shadow-sm sm:p-7">
              <div className="space-y-1.5">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#4F46E5]">
                  {role === 'host' ? 'Host preview' : role === 'guest' ? 'Returning participant' : 'Ready to join'}
                </p>
                <h1 className="text-2xl font-semibold tracking-tight text-[#0F172A]">
                  Join meeting
                </h1>
                <p className="text-sm text-[#64748B]">
                  Check your camera and microphone before entering the private call.
                </p>
              </div>

              <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                <div>
                  <label
                    htmlFor="lobby-display-name"
                    className="block text-sm font-medium text-[#0F172A]"
                  >
                    Display name
                  </label>
                  <input
                    id="lobby-display-name"
                    type="text"
                    value={displayName}
                    onChange={(e) => {
                      setDisplayName(e.target.value);
                      if (validationError) {
                        setValidationError(null);
                      }
                    }}
                    placeholder="Enter your name"
                    maxLength={DISPLAY_NAME_MAX_LENGTH}
                    autoComplete="name"
                    className="mt-1.5 h-11 w-full rounded-[12px] border border-[#E2E8F0] bg-white px-3.5 text-sm text-[#0F172A] placeholder-slate-400 focus:border-[#4F46E5] focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/20"
                  />
                  {validationError && (
                    <p className="mt-1.5 text-xs text-[#DC2626]" role="alert">
                      {validationError}
                    </p>
                  )}
                </div>

                {joinError && (
                  <p
                    className="rounded-[10px] border border-red-200 bg-red-50 px-3 py-2 text-xs text-[#DC2626]"
                    role="alert"
                  >
                    {joinError}
                  </p>
                )}

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  loading={isJoining}
                  className="w-full"
                >
                  Join meeting
                </Button>
              </form>

              <div className="mt-6 border-t border-[#E2E8F0] pt-5 space-y-2">
                <p className="text-xs font-medium text-[#64748B]">Invitation link</p>
                <InviteLink url={inviteUrl} label="Copy" />
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
