import { useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Link2, Video } from 'lucide-react';
import { DISPLAY_NAME_MAX_LENGTH } from '@meetly/shared';
import { ApiClientError, meetingApi } from '../services/api.js';
import {
  extractRoomIdFromInput,
  getSavedDisplayName,
  saveDisplayName,
} from '../utils/format.js';
import { BrandLogo } from '../components/common/BrandLogo.js';
import { Button } from '../components/common/Button.js';

function MeetingIllustration() {
  return (
    <div
      className="relative mx-auto w-full max-w-lg rounded-[16px] border border-[#E2E8F0] bg-white p-4 shadow-sm"
      aria-hidden="true"
    >
      <div className="rounded-[12px] bg-[#0F1117] p-3.5">
        {/* Top bar mockup */}
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-[#16A34A]" />
            <span className="h-2 w-14 rounded-full bg-white/15" />
          </div>
          <span className="h-5 w-12 rounded-full bg-white/10" />
        </div>

        {/* Remote + Local video frames */}
        <div className="relative aspect-[16/10] w-full overflow-hidden rounded-[12px] bg-[#1B1E27]">
          <svg viewBox="0 0 480 300" className="h-full w-full" fill="none">
            <rect width="480" height="300" fill="#1B1E27" />
            <circle cx="240" cy="126" r="46" fill="#4F46E5" fillOpacity="0.22" />
            <circle cx="240" cy="126" r="45.5" stroke="#4F46E5" strokeOpacity="0.45" />
            <circle cx="240" cy="112" r="18" fill="#818CF8" fillOpacity="0.7" />
            <path
              d="M204 162C204 146 220 136 240 136C260 136 276 146 276 162V168H204V162Z"
              fill="#818CF8"
              fillOpacity="0.55"
            />
            <rect x="20" y="252" width="84" height="24" rx="8" fill="#0F1117" fillOpacity="0.65" />
            <rect x="30" y="261" width="48" height="6" rx="3" fill="#CBD5E1" fillOpacity="0.7" />
            <circle cx="88" cy="264" r="4" fill="#16A34A" />
          </svg>

          {/* Local PiP frame */}
          <div className="absolute right-3 bottom-3 w-28 overflow-hidden rounded-[10px] border border-white/20 bg-[#262A36] shadow-lg sm:w-32">
            <svg viewBox="0 0 128 80" className="h-full w-full" fill="none">
              <rect width="128" height="80" fill="#262A36" />
              <circle cx="64" cy="36" r="16" fill="#6366F1" fillOpacity="0.25" />
              <circle cx="64" cy="31" r="7" fill="#A5B4FC" fillOpacity="0.75" />
              <path
                d="M50 51C50 45 56 41 64 41C72 41 78 45 78 51V53H50V51Z"
                fill="#A5B4FC"
                fillOpacity="0.6"
              />
            </svg>
          </div>
        </div>

        {/* Bottom control bar mockup */}
        <div className="mt-3.5 flex items-center justify-center gap-2.5">
          <span className="h-8 w-8 rounded-full bg-[#1B1E27] border border-white/10" />
          <span className="h-8 w-8 rounded-full bg-[#1B1E27] border border-white/10" />
          <span className="h-8 w-8 rounded-full bg-[#4F46E5]" />
          <span className="h-8 w-14 rounded-full bg-[#DC2626]/90" />
        </div>
      </div>

      {/* Caption clarifying illustration is decorative */}
      <div className="mt-3 flex items-center justify-between px-1 text-xs text-[#64748B]">
        <span>One-to-one video, audio &amp; chat</span>
        <span>No account required</span>
      </div>
    </div>
  );
}

export function HomePage() {
  const navigate = useNavigate();
  const [displayName, setDisplayName] = useState(() => getSavedDisplayName());
  const [inviteInput, setInviteInput] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  const createInFlightRef = useRef(false);

  const handleCreateMeeting = async (event: FormEvent) => {
    event.preventDefault();
    if (createInFlightRef.current) {
      return;
    }

    const cleaned = displayName.trim();
    if (!cleaned) {
      setCreateError('Please enter your display name to create a meeting.');
      return;
    }
    if (cleaned.length > DISPLAY_NAME_MAX_LENGTH) {
      setCreateError(`Display name must be ${DISPLAY_NAME_MAX_LENGTH} characters or fewer.`);
      return;
    }

    createInFlightRef.current = true;
    setIsCreating(true);
    setCreateError(null);

    try {
      saveDisplayName(cleaned);
      const created = await meetingApi.create(cleaned);
      navigate(`/r/${created.roomId}`, { state: { prefillName: cleaned } });
    } catch (error) {
      const message =
        error instanceof ApiClientError
          ? error.message
          : 'Could not create the meeting. Please try again.';
      setCreateError(message);
    } finally {
      createInFlightRef.current = false;
      setIsCreating(false);
    }
  };

  const handleJoinMeeting = (event: FormEvent) => {
    event.preventDefault();
    const parsed = extractRoomIdFromInput(inviteInput);
    if ('error' in parsed) {
      setJoinError(parsed.error);
      return;
    }
    setJoinError(null);
    if (displayName.trim()) {
      saveDisplayName(displayName.trim());
    }
    navigate(`/r/${parsed.roomId}`);
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      <header className="border-b border-[#E2E8F0] bg-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <BrandLogo tone="light" />
          <span className="text-xs font-medium text-[#64748B] hidden sm:inline">
            Simple, private video conversations.
          </span>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 items-center px-4 py-10 sm:px-6 sm:py-16">
        <div className="grid w-full grid-cols-1 items-center gap-12 lg:grid-cols-12">
          {/* Left column */}
          <div className="lg:col-span-6 space-y-8">
            <div className="space-y-4">
              <p className="inline-flex items-center rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-medium text-[#4F46E5]">
                Private 1:1 Video Calling
              </p>
              <h1 className="text-4xl font-semibold tracking-tight text-[#0F172A] sm:text-5xl">
                Video calls made simple.
              </h1>
              <p className="max-w-lg text-base text-[#64748B] leading-relaxed sm:text-lg">
                Create a private meeting, share a link and start talking in seconds.
              </p>
            </div>

            <div className="rounded-[16px] border border-[#E2E8F0] bg-white p-6 shadow-sm space-y-6">
              {/* Create meeting form */}
              <form onSubmit={handleCreateMeeting} className="space-y-3.5">
                <div>
                  <label
                    htmlFor="home-display-name"
                    className="block text-sm font-medium text-[#0F172A]"
                  >
                    Your display name
                  </label>
                  <input
                    id="home-display-name"
                    type="text"
                    value={displayName}
                    onChange={(e) => {
                      setDisplayName(e.target.value);
                      if (createError) {
                        setCreateError(null);
                      }
                    }}
                    placeholder="e.g. Rahul"
                    maxLength={DISPLAY_NAME_MAX_LENGTH}
                    autoComplete="name"
                    className="mt-1.5 h-11 w-full rounded-[12px] border border-[#E2E8F0] bg-white px-3.5 text-sm text-[#0F172A] placeholder-slate-400 focus:border-[#4F46E5] focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/20"
                  />
                </div>

                {createError && (
                  <p className="text-xs text-[#DC2626]" role="alert">
                    {createError}
                  </p>
                )}

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  loading={isCreating}
                  className="w-full"
                >
                  <Video className="h-4 w-4" aria-hidden="true" />
                  Create meeting
                </Button>
              </form>

              <div className="relative flex items-center">
                <div className="flex-grow border-t border-[#E2E8F0]" />
                <span className="mx-3 shrink-0 text-xs font-medium text-[#64748B]">
                  or join with a link
                </span>
                <div className="flex-grow border-t border-[#E2E8F0]" />
              </div>

              {/* Join meeting form */}
              <form onSubmit={handleJoinMeeting} className="space-y-2">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <div className="relative flex-1">
                    <Link2
                      className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      value={inviteInput}
                      onChange={(e) => {
                        setInviteInput(e.target.value);
                        if (joinError) {
                          setJoinError(null);
                        }
                      }}
                      placeholder="Paste invitation link"
                      aria-label="Invitation link"
                      className="h-11 w-full rounded-[12px] border border-[#E2E8F0] bg-white pr-3.5 pl-10 text-sm text-[#0F172A] placeholder-slate-400 focus:border-[#4F46E5] focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/20"
                    />
                  </div>
                  <Button type="submit" variant="secondary" size="md" className="h-11 shrink-0 px-5">
                    Join
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
                {joinError && (
                  <p className="text-xs text-[#DC2626]" role="alert">
                    {joinError}
                  </p>
                )}
              </form>
            </div>
          </div>

          {/* Right column: original decorative illustration */}
          <div className="lg:col-span-6">
            <MeetingIllustration />
          </div>
        </div>
      </main>
    </div>
  );
}
