import { useEffect, useRef, useState } from 'react';
import { Loader2, MicOff, Volume2, VideoOff } from 'lucide-react';
import { ParticipantAvatar } from './ParticipantAvatar.js';

interface VideoTileProps {
  stream: MediaStream | null;
  displayName: string;
  isLocal?: boolean;
  micEnabled: boolean;
  cameraEnabled: boolean;
  compact?: boolean;
  className?: string;
}

export function VideoTile({
  stream,
  displayName,
  isLocal = false,
  micEnabled,
  cameraEnabled,
  compact = false,
  className = '',
}: VideoTileProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [trackRevision, setTrackRevision] = useState(0);

  // React to remote/local track mute, unmute, ended, addtrack, and removetrack transitions.
  useEffect(() => {
    if (!stream) {
      return;
    }

    const bump = () => setTrackRevision((rev) => rev + 1);
    const attachedTracks = new Set<MediaStreamTrack>();

    const attachTrack = (track: MediaStreamTrack) => {
      if (attachedTracks.has(track)) {
        return;
      }
      attachedTracks.add(track);
      track.addEventListener('mute', bump);
      track.addEventListener('unmute', bump);
      track.addEventListener('ended', bump);
    };

    const detachTrack = (track: MediaStreamTrack) => {
      if (!attachedTracks.has(track)) {
        return;
      }
      attachedTracks.delete(track);
      track.removeEventListener('mute', bump);
      track.removeEventListener('unmute', bump);
      track.removeEventListener('ended', bump);
    };

    for (const track of stream.getTracks()) {
      attachTrack(track);
    }

    const handleAddTrack = (event: MediaStreamTrackEvent) => {
      attachTrack(event.track);
      bump();
    };
    const handleRemoveTrack = (event: MediaStreamTrackEvent) => {
      detachTrack(event.track);
      bump();
    };

    stream.addEventListener('addtrack', handleAddTrack);
    stream.addEventListener('removetrack', handleRemoveTrack);

    return () => {
      stream.removeEventListener('addtrack', handleAddTrack);
      stream.removeEventListener('removetrack', handleRemoveTrack);
      for (const track of attachedTracks) {
        track.removeEventListener('mute', bump);
        track.removeEventListener('unmute', bump);
        track.removeEventListener('ended', bump);
      }
      attachedTracks.clear();
    };
  }, [stream]);

  const hasLiveVideoTrack = Boolean(
    cameraEnabled &&
      stream
        ?.getVideoTracks()
        .some((track) => track.readyState === 'live' && track.enabled && (isLocal || !track.muted)),
  );

  // Use trackRevision so this expression stays live when track mute/ended events fire.
  void trackRevision;

  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl) {
      return;
    }

    // Set muted and volume imperatively to avoid React JSX muted-attribute quirks on reused elements.
    videoEl.muted = isLocal;
    if (!isLocal) {
      videoEl.volume = 1;
    }

    if (videoEl.srcObject !== stream) {
      videoEl.srcObject = stream;
    }

    if (!stream) {
      setAutoplayBlocked(false);
      return;
    }

    const playPromise = videoEl.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise
        .then(() => setAutoplayBlocked(false))
        .catch(() => {
          if (!isLocal) {
            setAutoplayBlocked(true);
          }
        });
    }
  }, [stream, isLocal, hasLiveVideoTrack, trackRevision]);

  const handleEnablePlayback = () => {
    const videoEl = videoRef.current;
    if (!videoEl) {
      return;
    }
    videoEl.muted = false;
    videoEl.volume = 1;
    void videoEl
      .play()
      .then(() => setAutoplayBlocked(false))
      .catch(() => setAutoplayBlocked(true));
  };

  return (
    <div
      className={`relative overflow-hidden rounded-[16px] border border-white/10 bg-[#1B1E27] ${className}`}
    >
      {/* Keep the video element mounted consistently so active media streams never drop on state toggles. */}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={isLocal}
        className={`h-full w-full object-cover ${isLocal ? 'mirror-video' : ''} ${
          hasLiveVideoTrack ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {!hasLiveVideoTrack && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#1B1E27]">
          <ParticipantAvatar name={displayName} size={compact ? 'sm' : 'lg'} />
          {!compact && (
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
              {cameraEnabled ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  {isLocal ? 'Starting camera...' : 'Connecting video...'}
                </>
              ) : (
                <>
                  <VideoOff className="h-3.5 w-3.5" aria-hidden="true" />
                  Camera off
                </>
              )}
            </span>
          )}
        </div>
      )}

      {autoplayBlocked && !isLocal && (
        <button
          type="button"
          onClick={handleEnablePlayback}
          className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-black/60 text-sm font-medium text-white cursor-pointer"
        >
          <span className="inline-flex items-center gap-2 rounded-[12px] bg-[#4F46E5] px-4 py-2 hover:bg-[#4338CA] transition-colors">
            <Volume2 className="h-4 w-4" aria-hidden="true" />
            Enable audio &amp; video
          </span>
        </button>
      )}

      <div
        className={`absolute bottom-2.5 left-2.5 flex max-w-[calc(100%-1.25rem)] items-center gap-1.5 rounded-[10px] bg-black/55 px-2.5 py-1 text-white backdrop-blur-sm ${
          compact ? 'text-[11px]' : 'text-xs'
        }`}
      >
        <span className="truncate font-medium">
          {displayName}
          {isLocal ? ' (You)' : ''}
        </span>
        {!micEnabled && (
          <MicOff
            className="h-3.5 w-3.5 shrink-0 text-red-400"
            aria-label="Microphone muted"
          />
        )}
      </div>
    </div>
  );
}
