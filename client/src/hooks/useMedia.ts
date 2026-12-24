import { useCallback, useRef, useState } from 'react';
import type { MediaIssue } from '../types/index.js';

const VIDEO_CONSTRAINTS: MediaTrackConstraints = {
  width: { ideal: 1280 },
  height: { ideal: 720 },
  frameRate: { ideal: 24, max: 30 },
  facingMode: 'user',
};

const AUDIO_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
};

function describeMediaError(error: unknown, target: 'camera' | 'microphone' | 'both'): string {
  const name = error instanceof DOMException ? error.name : '';
  const deviceLabel =
    target === 'camera' ? 'camera' : target === 'microphone' ? 'microphone' : 'camera and microphone';

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return `Permission to use your ${deviceLabel} was denied. Allow access in your browser settings and try again.`;
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return `No ${deviceLabel} was detected on this device.`;
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return `Your ${deviceLabel} is already in use by another application.`;
  }
  if (name === 'OverconstrainedError') {
    return `Your ${deviceLabel} does not support the requested media settings.`;
  }
  return `Could not access your ${deviceLabel}. Check your device settings and retry.`;
}

function isMediaSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices) &&
    typeof navigator.mediaDevices.getUserMedia === 'function'
  );
}

export function useMedia() {
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [micEnabled, setMicEnabled] = useState(true);
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [hasAudioTrack, setHasAudioTrack] = useState(false);
  const [hasVideoTrack, setHasVideoTrack] = useState(false);
  const [mediaIssue, setMediaIssue] = useState<MediaIssue | null>(null);
  const [isAcquiring, setIsAcquiring] = useState(false);

  const audioTrackRef = useRef<MediaStreamTrack | null>(null);
  const videoTrackRef = useRef<MediaStreamTrack | null>(null);
  const micEnabledRef = useRef(true);
  const cameraEnabledRef = useRef(true);
  const mediaEpochRef = useRef(0);
  const inFlightRef = useRef<Promise<{
    audioTrack: MediaStreamTrack | null;
    videoTrack: MediaStreamTrack | null;
  }> | null>(null);

  const syncPreviewStream = useCallback(() => {
    const tracks: MediaStreamTrack[] = [];
    if (audioTrackRef.current && audioTrackRef.current.readyState === 'live') {
      tracks.push(audioTrackRef.current);
    }
    if (videoTrackRef.current && videoTrackRef.current.readyState === 'live') {
      tracks.push(videoTrackRef.current);
    }

    setHasAudioTrack(Boolean(audioTrackRef.current && audioTrackRef.current.readyState === 'live'));
    setHasVideoTrack(Boolean(videoTrackRef.current && videoTrackRef.current.readyState === 'live'));
    setLocalStream(tracks.length > 0 ? new MediaStream(tracks) : null);
  }, []);

  const stopAllMedia = useCallback(() => {
    mediaEpochRef.current += 1;
    inFlightRef.current = null;
    if (audioTrackRef.current) {
      audioTrackRef.current.stop();
      audioTrackRef.current = null;
    }
    if (videoTrackRef.current) {
      videoTrackRef.current.stop();
      videoTrackRef.current = null;
    }
    setHasAudioTrack(false);
    setHasVideoTrack(false);
    setLocalStream(null);
  }, []);

  const acquireInitialMedia = useCallback(async (forceRetry = false): Promise<{
    audioTrack: MediaStreamTrack | null;
    videoTrack: MediaStreamTrack | null;
  }> => {
    if (inFlightRef.current) {
      return inFlightRef.current;
    }

    const startEpoch = mediaEpochRef.current;

    const run = async () => {
      if (!isMediaSupported()) {
        setMicEnabled(false);
        setCameraEnabled(false);
        micEnabledRef.current = false;
        cameraEnabledRef.current = false;
        setMediaIssue({
          kind: 'unsupported',
          message:
            'Your browser does not support camera and microphone access. You can still join in listen-only mode and use chat.',
        });
        return { audioTrack: null, videoTrack: null };
      }

      if (forceRetry) {
        micEnabledRef.current = true;
        cameraEnabledRef.current = true;
        setMicEnabled(true);
        setCameraEnabled(true);
      }

      setIsAcquiring(true);
      setMediaIssue(null);

      // Stop any stale tracks before reacquiring.
      if (audioTrackRef.current?.readyState === 'ended') {
        audioTrackRef.current = null;
      }
      if (videoTrackRef.current?.readyState === 'ended') {
        videoTrackRef.current = null;
      }

      // If both tracks are already live, reuse them without re-prompting.
      if (audioTrackRef.current && videoTrackRef.current) {
        syncPreviewStream();
        setIsAcquiring(false);
        return { audioTrack: audioTrackRef.current, videoTrack: videoTrackRef.current };
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: AUDIO_CONSTRAINTS,
          video: VIDEO_CONSTRAINTS,
        });
        if (mediaEpochRef.current !== startEpoch) {
          for (const track of stream.getTracks()) {
            track.stop();
          }
          return { audioTrack: null, videoTrack: null };
        }
        const newAudio = stream.getAudioTracks()[0] ?? null;
        const newVideo = stream.getVideoTracks()[0] ?? null;

        if (audioTrackRef.current) {
          audioTrackRef.current.stop();
        }
        if (videoTrackRef.current) {
          videoTrackRef.current.stop();
        }

        audioTrackRef.current = newAudio;
        videoTrackRef.current = newVideo;

        if (newAudio) {
          newAudio.enabled = micEnabledRef.current;
        }
        if (newVideo && !cameraEnabledRef.current) {
          newVideo.stop();
          videoTrackRef.current = null;
        }

        syncPreviewStream();
        return { audioTrack: audioTrackRef.current, videoTrack: videoTrackRef.current };
      } catch (bothError) {
        // Fallback: try acquiring microphone and camera independently so one failure doesn't block both.
        let acquiredAudio: MediaStreamTrack | null = null;
        let acquiredVideo: MediaStreamTrack | null = null;
        let audioError: unknown = null;
        let videoError: unknown = null;

        try {
          const audioStream = await navigator.mediaDevices.getUserMedia({
            audio: AUDIO_CONSTRAINTS,
            video: false,
          });
          if (mediaEpochRef.current !== startEpoch) {
            for (const track of audioStream.getTracks()) {
              track.stop();
            }
            return { audioTrack: null, videoTrack: null };
          }
          acquiredAudio = audioStream.getAudioTracks()[0] ?? null;
        } catch (err) {
          audioError = err;
        }

        try {
          const videoStream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: VIDEO_CONSTRAINTS,
          });
          if (mediaEpochRef.current !== startEpoch) {
            for (const track of videoStream.getTracks()) {
              track.stop();
            }
            acquiredAudio?.stop();
            return { audioTrack: null, videoTrack: null };
          }
          acquiredVideo = videoStream.getVideoTracks()[0] ?? null;
        } catch (err) {
          videoError = err;
        }

        if (mediaEpochRef.current !== startEpoch) {
          acquiredAudio?.stop();
          acquiredVideo?.stop();
          return { audioTrack: null, videoTrack: null };
        }

        if (acquiredAudio) {
          audioTrackRef.current?.stop();
          acquiredAudio.enabled = micEnabledRef.current;
          audioTrackRef.current = acquiredAudio;
        } else {
          micEnabledRef.current = false;
          setMicEnabled(false);
        }

        if (acquiredVideo) {
          videoTrackRef.current?.stop();
          if (cameraEnabledRef.current) {
            videoTrackRef.current = acquiredVideo;
          } else {
            acquiredVideo.stop();
          }
        } else {
          cameraEnabledRef.current = false;
          setCameraEnabled(false);
        }

        syncPreviewStream();

        if (!acquiredAudio && !acquiredVideo) {
          setMediaIssue({
            kind: 'both',
            message: describeMediaError(bothError ?? audioError ?? videoError, 'both'),
          });
        } else if (!acquiredVideo && videoError) {
          setMediaIssue({
            kind: 'camera',
            message: describeMediaError(videoError, 'camera'),
          });
        } else if (!acquiredAudio && audioError) {
          setMediaIssue({
            kind: 'microphone',
            message: describeMediaError(audioError, 'microphone'),
          });
        }

        return { audioTrack: audioTrackRef.current, videoTrack: videoTrackRef.current };
      } finally {
        if (mediaEpochRef.current === startEpoch) {
          setIsAcquiring(false);
          inFlightRef.current = null;
        }
      }
    };

    const promise = run();
    inFlightRef.current = promise;
    return promise;
  }, [syncPreviewStream]);

  const toggleMic = useCallback(async (): Promise<{
    enabled: boolean;
    track: MediaStreamTrack | null;
    replaced: boolean;
    issue?: MediaIssue;
  }> => {
    const nextEnabled = !micEnabledRef.current;

    if (!nextEnabled) {
      if (audioTrackRef.current) {
        audioTrackRef.current.enabled = false;
      }
      micEnabledRef.current = false;
      setMicEnabled(false);
      return { enabled: false, track: audioTrackRef.current, replaced: false };
    }

    // Re-enable existing live track if available.
    if (audioTrackRef.current && audioTrackRef.current.readyState === 'live') {
      audioTrackRef.current.enabled = true;
      micEnabledRef.current = true;
      setMicEnabled(true);
      setMediaIssue((prev) => (prev?.kind === 'microphone' ? null : prev));
      return { enabled: true, track: audioTrackRef.current, replaced: false };
    }

    if (!isMediaSupported()) {
      const issue: MediaIssue = {
        kind: 'unsupported',
        message: 'Microphone access is not supported in this browser.',
      };
      setMediaIssue(issue);
      return { enabled: false, track: null, replaced: false, issue };
    }

    const startEpoch = mediaEpochRef.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: AUDIO_CONSTRAINTS });
      if (mediaEpochRef.current !== startEpoch) {
        for (const track of stream.getTracks()) {
          track.stop();
        }
        return { enabled: false, track: null, replaced: false };
      }
      const newTrack = stream.getAudioTracks()[0] ?? null;
      if (!newTrack) {
        throw new Error('No microphone track returned');
      }
      audioTrackRef.current?.stop();
      audioTrackRef.current = newTrack;
      micEnabledRef.current = true;
      setMicEnabled(true);
      setMediaIssue((prev) =>
        prev?.kind === 'microphone' || prev?.kind === 'both' ? null : prev,
      );
      syncPreviewStream();
      return { enabled: true, track: newTrack, replaced: true };
    } catch (error) {
      const issue: MediaIssue = {
        kind: 'microphone',
        message: describeMediaError(error, 'microphone'),
      };
      setMediaIssue(issue);
      return { enabled: false, track: null, replaced: false, issue };
    }
  }, [syncPreviewStream]);

  const toggleCamera = useCallback(async (): Promise<{
    enabled: boolean;
    track: MediaStreamTrack | null;
    replaced: boolean;
    issue?: MediaIssue;
  }> => {
    const nextEnabled = !cameraEnabledRef.current;

    if (!nextEnabled) {
      // Stop the track so the browser releases the physical camera and indicator light.
      if (videoTrackRef.current) {
        videoTrackRef.current.stop();
        videoTrackRef.current = null;
      }
      cameraEnabledRef.current = false;
      setCameraEnabled(false);
      syncPreviewStream();
      return { enabled: false, track: null, replaced: true };
    }

    if (!isMediaSupported()) {
      const issue: MediaIssue = {
        kind: 'unsupported',
        message: 'Camera access is not supported in this browser.',
      };
      setMediaIssue(issue);
      return { enabled: false, track: null, replaced: false, issue };
    }

    const startEpoch = mediaEpochRef.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: VIDEO_CONSTRAINTS });
      if (mediaEpochRef.current !== startEpoch) {
        for (const track of stream.getTracks()) {
          track.stop();
        }
        return { enabled: false, track: null, replaced: false };
      }
      const newTrack = stream.getVideoTracks()[0] ?? null;
      if (!newTrack) {
        throw new Error('No camera track returned');
      }
      videoTrackRef.current?.stop();
      videoTrackRef.current = newTrack;
      cameraEnabledRef.current = true;
      setCameraEnabled(true);
      setMediaIssue((prev) =>
        prev?.kind === 'camera' || prev?.kind === 'both' ? null : prev,
      );
      syncPreviewStream();
      return { enabled: true, track: newTrack, replaced: true };
    } catch (error) {
      const issue: MediaIssue = {
        kind: 'camera',
        message: describeMediaError(error, 'camera'),
      };
      setMediaIssue(issue);
      return { enabled: false, track: null, replaced: false, issue };
    }
  }, [syncPreviewStream]);

  const getLocalTracks = useCallback((): {
    audioTrack: MediaStreamTrack | null;
    videoTrack: MediaStreamTrack | null;
  } => {
    return {
      audioTrack:
        audioTrackRef.current && audioTrackRef.current.readyState === 'live'
          ? audioTrackRef.current
          : null,
      videoTrack:
        cameraEnabledRef.current &&
        videoTrackRef.current &&
        videoTrackRef.current.readyState === 'live'
          ? videoTrackRef.current
          : null,
    };
  }, []);

  return {
    localStream,
    micEnabled,
    cameraEnabled,
    hasAudioTrack,
    hasVideoTrack,
    mediaIssue,
    isAcquiring,
    acquireInitialMedia,
    toggleMic,
    toggleCamera,
    stopAllMedia,
    getLocalTracks,
    micEnabledRef,
    cameraEnabledRef,
  };
}
