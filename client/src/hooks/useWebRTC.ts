import { useCallback, useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import type {
  CallReadyPayload,
  RelayedSignalAnswerPayload,
  RelayedSignalIcePayload,
  RelayedSignalOfferPayload,
} from '@meetly/shared';
import { meetingApi } from '../services/api.js';

export type WebRTCPhase = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'failed';

const DISCONNECTED_GRACE_MS = 5000;
const NEGOTIATION_TIMEOUT_MS = 20_000;
const ICE_FETCH_TIMEOUT_MS = 7000;
const THROTTLED_RETRY_WAIT_MS = 4500;
const MAX_AUTO_RETRIES = 2;

const DEFAULT_STUN_SERVERS: RTCIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
];

interface UseWebRTCOptions {
  roomId: string;
  socket: Socket | null;
  isHealthyRef: React.MutableRefObject<boolean>;
  peerReconnectingRef?: React.MutableRefObject<boolean>;
  getLocalTracks: () => {
    audioTrack: MediaStreamTrack | null;
    videoTrack: MediaStreamTrack | null;
  };
  onRequestRetry: (reason: string) => Promise<{ ok: boolean; throttled?: boolean }>;
}

export function useWebRTC({
  roomId,
  socket,
  isHealthyRef,
  peerReconnectingRef,
  getLocalTracks,
  onRequestRetry,
}: UseWebRTCOptions) {
  const [webrtcPhase, setWebrtcPhase] = useState<WebRTCPhase>('idle');
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [connectedAt, setConnectedAt] = useState<number | null>(null);
  const [turnConfigured, setTurnConfigured] = useState<boolean | null>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const audioSenderRef = useRef<RTCRtpSender | null>(null);
  const videoSenderRef = useRef<RTCRtpSender | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const activeCallIdRef = useRef<string | null>(null);
  const generationRef = useRef(0);
  const iceQueueRef = useRef<RTCIceCandidateInit[]>([]);
  const pendingOffersRef = useRef<Map<string, RelayedSignalOfferPayload>>(new Map());
  const pendingIceByCallRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const disconnectedTimerRef = useRef<number | null>(null);
  const negotiationTimerRef = useRef<number | null>(null);
  const throttledTimerRef = useRef<number | null>(null);
  const retryRequestedGenRef = useRef<number | null>(null);
  const retryCountRef = useRef(0);

  const socketRef = useRef<Socket | null>(socket);
  const getLocalTracksRef = useRef(getLocalTracks);
  const onRequestRetryRef = useRef(onRequestRetry);
  const peerReconnectingRefSafe = useRef(peerReconnectingRef);

  useEffect(() => {
    socketRef.current = socket;
    getLocalTracksRef.current = getLocalTracks;
    onRequestRetryRef.current = onRequestRetry;
    peerReconnectingRefSafe.current = peerReconnectingRef;
  }, [socket, getLocalTracks, onRequestRetry, peerReconnectingRef]);

  const clearTimers = useCallback(() => {
    if (disconnectedTimerRef.current !== null) {
      window.clearTimeout(disconnectedTimerRef.current);
      disconnectedTimerRef.current = null;
    }
    if (negotiationTimerRef.current !== null) {
      window.clearTimeout(negotiationTimerRef.current);
      negotiationTimerRef.current = null;
    }
    if (throttledTimerRef.current !== null) {
      window.clearTimeout(throttledTimerRef.current);
      throttledTimerRef.current = null;
    }
  }, []);

  const closeConnection = useCallback(
    (options?: { resetTimer?: boolean; resetRetries?: boolean }) => {
      generationRef.current += 1;
      clearTimers();
      activeCallIdRef.current = null;
      retryRequestedGenRef.current = null;
      iceQueueRef.current = [];
      audioSenderRef.current = null;
      videoSenderRef.current = null;
      isHealthyRef.current = false;

      if (pcRef.current) {
        pcRef.current.ontrack = null;
        pcRef.current.onicecandidate = null;
        pcRef.current.onicecandidateerror = null;
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.oniceconnectionstatechange = null;
        pcRef.current.close();
        pcRef.current = null;
      }

      remoteStreamRef.current = null;
      setRemoteStream(null);
      setWebrtcPhase('idle');

      if (options?.resetTimer !== false) {
        setConnectedAt(null);
      }
      if (options?.resetRetries) {
        retryCountRef.current = 0;
        pendingOffersRef.current.clear();
        pendingIceByCallRef.current.clear();
      }
    },
    [clearTimers, isHealthyRef],
  );

  const triggerRetryOrFail = useCallback(
    (reason: string, expectedGen: number) => {
      if (generationRef.current !== expectedGen) {
        return;
      }
      // Prevent back-to-back iceConnectionState and connectionState failure callbacks from double-burning retries.
      if (retryRequestedGenRef.current === expectedGen) {
        return;
      }
      retryRequestedGenRef.current = expectedGen;
      clearTimers();

      if (retryCountRef.current >= MAX_AUTO_RETRIES) {
        isHealthyRef.current = false;
        setWebrtcPhase('failed');
        return;
      }

      retryCountRef.current += 1;
      isHealthyRef.current = false;
      setWebrtcPhase('reconnecting');
      void onRequestRetryRef.current(reason).then((res) => {
        if (generationRef.current !== expectedGen) {
          return;
        }
        if (!res.ok) {
          setWebrtcPhase('failed');
          return;
        }
        if (res.throttled) {
          // A peer-initiated retry may already be in flight (or the peer is briefly offline).
          // Wait briefly for call:ready before declaring failure.
          if (throttledTimerRef.current !== null) {
            window.clearTimeout(throttledTimerRef.current);
          }
          throttledTimerRef.current = window.setTimeout(() => {
            throttledTimerRef.current = null;
            if (generationRef.current === expectedGen && !isHealthyRef.current) {
              setWebrtcPhase('failed');
            }
          }, THROTTLED_RETRY_WAIT_MS);
        }
      });
    },
    [clearTimers, isHealthyRef],
  );

  const flushIceQueue = useCallback(async (pc: RTCPeerConnection, expectedGen: number) => {
    const queued = iceQueueRef.current.splice(0, iceQueueRef.current.length);
    for (const candidate of queued) {
      if (generationRef.current !== expectedGen) {
        return;
      }
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // Ignore stale or late ICE candidates after negotiation progresses.
      }
    }
  }, []);

  const processOffer = useCallback(
    async (pc: RTCPeerConnection, payload: RelayedSignalOfferPayload, myGen: number) => {
      const currentSocket = socketRef.current;
      if (!currentSocket || pc.signalingState !== 'stable') {
        return;
      }

      try {
        await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
        if (generationRef.current !== myGen) {
          return;
        }

        // Spec-compliant Unified Plan answerer: bind local tracks to the transceivers created by the offer.
        const { audioTrack, videoTrack } = getLocalTracksRef.current();
        for (const transceiver of pc.getTransceivers()) {
          if (transceiver.receiver.track.kind === 'audio') {
            if (transceiver.direction === 'recvonly' || transceiver.direction === 'inactive') {
              transceiver.direction = 'sendrecv';
            }
            audioSenderRef.current = transceiver.sender;
            if (audioTrack) {
              await transceiver.sender.replaceTrack(audioTrack);
            }
          } else if (transceiver.receiver.track.kind === 'video') {
            if (transceiver.direction === 'recvonly' || transceiver.direction === 'inactive') {
              transceiver.direction = 'sendrecv';
            }
            videoSenderRef.current = transceiver.sender;
            if (videoTrack) {
              await transceiver.sender.replaceTrack(videoTrack);
            }
          }
        }
        if (generationRef.current !== myGen) {
          return;
        }

        await flushIceQueue(pc, myGen);
        const answer = await pc.createAnswer();
        if (generationRef.current !== myGen) {
          return;
        }
        await pc.setLocalDescription(answer);
        if (generationRef.current !== myGen || !pc.localDescription?.sdp) {
          return;
        }
        currentSocket.emit('signal:answer', {
          roomId,
          callId: payload.callId,
          sdp: {
            type: 'answer',
            sdp: pc.localDescription.sdp,
          },
        });
      } catch {
        triggerRetryOrFail('answer_error', myGen);
      }
    },
    [roomId, flushIceQueue, triggerRetryOrFail],
  );

  const startCall = useCallback(
    async (payload: CallReadyPayload) => {
      const currentSocket = socketRef.current;
      if (!currentSocket) {
        return;
      }

      // Tear down any previous peer connection without wiping the elapsed call timer during retries.
      const keepExistingTimer = retryCountRef.current > 0;
      closeConnection({ resetTimer: !keepExistingTimer, resetRetries: false });

      const myGen = generationRef.current;
      activeCallIdRef.current = payload.callId;
      setWebrtcPhase(keepExistingTimer ? 'reconnecting' : 'connecting');

      // Guard against indefinitely hanging initial negotiation.
      negotiationTimerRef.current = window.setTimeout(() => {
        negotiationTimerRef.current = null;
        if (generationRef.current === myGen && !isHealthyRef.current) {
          triggerRetryOrFail('negotiation_timeout', myGen);
        }
      }, NEGOTIATION_TIMEOUT_MS);

      let iceServers: RTCIceServer[] = DEFAULT_STUN_SERVERS;
      let iceTimeoutId: number | null = null;
      try {
        const config = await Promise.race([
          meetingApi.getIceServers(roomId),
          new Promise<never>((_, reject) => {
            iceTimeoutId = window.setTimeout(() => {
              iceTimeoutId = null;
              reject(new Error('ICE_FETCH_TIMEOUT'));
            }, ICE_FETCH_TIMEOUT_MS);
          }),
        ]);
        if (generationRef.current !== myGen) {
          return;
        }
        iceServers = config.iceServers.length > 0 ? config.iceServers : DEFAULT_STUN_SERVERS;
        setTurnConfigured(config.turnConfigured);
      } catch {
        if (generationRef.current !== myGen) {
          return;
        }
        // Continue with safe STUN fallback so local/direct networks can still attempt a call.
        setTurnConfigured(false);
      } finally {
        if (iceTimeoutId !== null) {
          window.clearTimeout(iceTimeoutId);
        }
      }

      const pc = new RTCPeerConnection({ iceServers });

      const remoteMedia = new MediaStream();
      remoteStreamRef.current = remoteMedia;

      // Host pre-negotiates audio and video transceivers before creating the offer.
      // Guest binds local tracks to the offer's transceivers inside processOffer (Unified Plan compliant).
      if (payload.role === 'host') {
        const audioTransceiver = pc.addTransceiver('audio', { direction: 'sendrecv' });
        const videoTransceiver = pc.addTransceiver('video', { direction: 'sendrecv' });
        audioSenderRef.current = audioTransceiver.sender;
        videoSenderRef.current = videoTransceiver.sender;

        const { audioTrack, videoTrack } = getLocalTracksRef.current();
        if (audioTrack) {
          await audioTransceiver.sender.replaceTrack(audioTrack);
        }
        if (videoTrack) {
          await videoTransceiver.sender.replaceTrack(videoTrack);
        }
      }

      if (generationRef.current !== myGen) {
        pc.close();
        return;
      }

      pc.ontrack = (event) => {
        if (generationRef.current !== myGen || !remoteStreamRef.current) {
          return;
        }
        const incoming = event.track;
        const stream = remoteStreamRef.current;
        for (const existing of stream.getTracks()) {
          if (existing.kind === incoming.kind && existing.id !== incoming.id) {
            stream.removeTrack(existing);
          }
        }
        if (!stream.getTracks().some((t) => t.id === incoming.id)) {
          stream.addTrack(incoming);
        }
        setRemoteStream(new MediaStream(stream.getTracks()));
      };

      pc.onicecandidate = (event) => {
        if (generationRef.current !== myGen || !event.candidate || !activeCallIdRef.current) {
          return;
        }
        socketRef.current?.emit('signal:ice', {
          roomId,
          callId: activeCallIdRef.current,
          candidate: event.candidate.toJSON(),
        });
      };

      pc.onicecandidateerror = (event) => {
        if (generationRef.current !== myGen) {
          return;
        }
        console.warn('[WebRTC] ICE candidate error:', {
          errorCode: event.errorCode,
          url: event.url,
        });
      };

      const handleStateChange = () => {
        if (generationRef.current !== myGen) {
          return;
        }
        const connState = pc.connectionState;
        const iceState = pc.iceConnectionState;

        if (connState === 'failed' || iceState === 'failed') {
          triggerRetryOrFail('ice_failed', myGen);
          return;
        }

        const isConnected =
          connState === 'connected' ||
          ((connState === undefined || connState === 'new') &&
            (iceState === 'connected' || iceState === 'completed'));

        if (isConnected) {
          clearTimers();
          isHealthyRef.current = true;
          retryCountRef.current = 0;
          retryRequestedGenRef.current = null;
          setWebrtcPhase('connected');
          setConnectedAt((prev) => prev ?? Date.now());
          return;
        }

        if (connState === 'disconnected' || iceState === 'disconnected') {
          isHealthyRef.current = false;
          setWebrtcPhase('reconnecting');
          if (disconnectedTimerRef.current === null) {
            disconnectedTimerRef.current = window.setTimeout(() => {
              disconnectedTimerRef.current = null;
              if (generationRef.current !== myGen) {
                return;
              }
              const latestState = pc.connectionState;
              const latestIce = pc.iceConnectionState;
              const recovered =
                latestState === 'connected' ||
                ((latestState === undefined || latestState === 'new') &&
                  (latestIce === 'connected' || latestIce === 'completed'));
              if (recovered) {
                return;
              }
              // Wait for the peer's signaling reconnect rather than burning WebRTC retries while they are offline.
              if (peerReconnectingRefSafe.current?.current) {
                return;
              }
              triggerRetryOrFail('disconnect_timeout', myGen);
            }, DISCONNECTED_GRACE_MS);
          }
        }
      };

      pc.onconnectionstatechange = handleStateChange;
      pc.oniceconnectionstatechange = handleStateChange;

      pcRef.current = pc;

      // Move any ICE candidates buffered before PC initialization into the active queue.
      const earlyIce = pendingIceByCallRef.current.get(payload.callId);
      if (earlyIce) {
        iceQueueRef.current.push(...earlyIce);
        pendingIceByCallRef.current.delete(payload.callId);
      }

      if (payload.role === 'host') {
        try {
          const offer = await pc.createOffer();
          if (generationRef.current !== myGen) {
            return;
          }
          await pc.setLocalDescription(offer);
          if (generationRef.current !== myGen || !pc.localDescription?.sdp) {
            return;
          }
          socketRef.current?.emit('signal:offer', {
            roomId,
            callId: payload.callId,
            sdp: {
              type: 'offer',
              sdp: pc.localDescription.sdp,
            },
          });
        } catch {
          triggerRetryOrFail('offer_error', myGen);
        }
      } else {
        // Guest: if the host's offer arrived while we were still fetching ICE servers, process it now.
        const earlyOffer = pendingOffersRef.current.get(payload.callId);
        if (earlyOffer) {
          pendingOffersRef.current.delete(payload.callId);
          await processOffer(pc, earlyOffer, myGen);
        }
      }
    },
    [roomId, closeConnection, clearTimers, triggerRetryOrFail, processOffer, isHealthyRef],
  );

  // Register signaling listeners bound to the current Socket.IO instance.
  useEffect(() => {
    if (!socket) {
      return;
    }

    const handleOffer = async (payload: RelayedSignalOfferPayload) => {
      const pc = pcRef.current;
      const myGen = generationRef.current;
      if (!pc || payload.callId !== activeCallIdRef.current) {
        // Buffer offers that arrive while this peer is still awaiting ICE config / PC creation.
        if (pendingOffersRef.current.size > 5) {
          pendingOffersRef.current.clear();
        }
        pendingOffersRef.current.set(payload.callId, payload);
        return;
      }

      await processOffer(pc, payload, myGen);
    };

    const handleAnswer = async (payload: RelayedSignalAnswerPayload) => {
      const pc = pcRef.current;
      const myGen = generationRef.current;
      if (!pc || payload.callId !== activeCallIdRef.current) {
        return;
      }
      if (pc.signalingState !== 'have-local-offer') {
        return;
      }

      try {
        await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
        if (generationRef.current !== myGen) {
          return;
        }
        await flushIceQueue(pc, myGen);
      } catch {
        triggerRetryOrFail('set_answer_error', myGen);
      }
    };

    const handleIce = async (payload: RelayedSignalIcePayload) => {
      const pc = pcRef.current;
      const myGen = generationRef.current;
      if (!pc || payload.callId !== activeCallIdRef.current) {
        // Buffer early ICE candidates keyed by callId instead of silently dropping them.
        const existing = pendingIceByCallRef.current.get(payload.callId) ?? [];
        if (existing.length < 64) {
          existing.push(payload.candidate);
          pendingIceByCallRef.current.set(payload.callId, existing);
        }
        return;
      }

      if (!pc.remoteDescription) {
        iceQueueRef.current.push(payload.candidate);
        return;
      }

      try {
        await pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
      } catch {
        if (generationRef.current !== myGen) {
          return;
        }
      }
    };

    socket.on('signal:offer', handleOffer);
    socket.on('signal:answer', handleAnswer);
    socket.on('signal:ice', handleIce);

    return () => {
      socket.off('signal:offer', handleOffer);
      socket.off('signal:answer', handleAnswer);
      socket.off('signal:ice', handleIce);
    };
  }, [socket, roomId, flushIceQueue, triggerRetryOrFail, processOffer]);

  const replaceAudioTrack = useCallback(async (track: MediaStreamTrack | null) => {
    if (audioSenderRef.current) {
      try {
        await audioSenderRef.current.replaceTrack(track);
      } catch {
        // Sender may be closed during teardown.
      }
    }
  }, []);

  const replaceVideoTrack = useCallback(async (track: MediaStreamTrack | null) => {
    if (videoSenderRef.current) {
      try {
        await videoSenderRef.current.replaceTrack(track);
      } catch {
        // Sender may be closed during teardown.
      }
    }
  }, []);

  const manualRetry = useCallback(async () => {
    const startGen = generationRef.current;
    retryCountRef.current = 0;
    retryRequestedGenRef.current = null;
    clearTimers();
    setWebrtcPhase('reconnecting');
    const res = await onRequestRetryRef.current('manual_retry');
    if (generationRef.current !== startGen) {
      return;
    }
    if (!res.ok) {
      setWebrtcPhase('failed');
      return;
    }
    if (res.throttled) {
      throttledTimerRef.current = window.setTimeout(() => {
        throttledTimerRef.current = null;
        if (generationRef.current === startGen && !isHealthyRef.current) {
          setWebrtcPhase('failed');
        }
      }, THROTTLED_RETRY_WAIT_MS);
    }
  }, [clearTimers, isHealthyRef]);

  useEffect(() => {
    return () => {
      closeConnection({ resetTimer: true, resetRetries: true });
    };
  }, [closeConnection]);

  return {
    webrtcPhase,
    remoteStream,
    connectedAt,
    turnConfigured,
    isHealthyRef,
    startCall,
    closeConnection,
    replaceAudioTrack,
    replaceVideoTrack,
    manualRetry,
  };
}
