import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { Socket } from 'socket.io-client';
import type {
  CallReadyPayload,
  PeerJoinedPayload,
  PeerLeftPayload,
  PeerReconnectingPayload,
  PublicParticipant,
  RelayedMediaStatePayload,
  RoomEndedPayload,
  RoomErrorPayload,
  RoomJoinAckData,
  SocketAck,
} from '@meetly/shared';
import { createMeetlySocket } from '../services/socket.js';

export type SocketConnectionStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'closed';

interface UseSocketOptions {
  roomId: string;
  enabled: boolean;
  micEnabledRef: MutableRefObject<boolean>;
  cameraEnabledRef: MutableRefObject<boolean>;
  isWebRtcHealthyRef: MutableRefObject<boolean>;
  onCallReady: (payload: CallReadyPayload) => void;
  onPeerLeft: (payload: PeerLeftPayload) => void;
  onRoomEnded: (payload: RoomEndedPayload) => void;
  onRoomError: (payload: RoomErrorPayload) => void;
  onRejoined: () => void;
}

export function useSocket({
  roomId,
  enabled,
  micEnabledRef,
  cameraEnabledRef,
  isWebRtcHealthyRef,
  onCallReady,
  onPeerLeft,
  onRoomEnded,
  onRoomError,
  onRejoined,
}: UseSocketOptions) {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [socketStatus, setSocketStatus] = useState<SocketConnectionStatus>('idle');
  const [peer, setPeer] = useState<PublicParticipant | null>(null);
  const [peerReconnecting, setPeerReconnecting] = useState(false);

  const socketRef = useRef<Socket | null>(null);
  const intentionalCloseRef = useRef(false);
  const hasJoinedOnceRef = useRef(false);

  const onCallReadyRef = useRef(onCallReady);
  const onPeerLeftRef = useRef(onPeerLeft);
  const onRoomEndedRef = useRef(onRoomEnded);
  const onRoomErrorRef = useRef(onRoomError);
  const onRejoinedRef = useRef(onRejoined);

  useEffect(() => {
    onCallReadyRef.current = onCallReady;
    onPeerLeftRef.current = onPeerLeft;
    onRoomEndedRef.current = onRoomEnded;
    onRoomErrorRef.current = onRoomError;
    onRejoinedRef.current = onRejoined;
  }, [onCallReady, onPeerLeft, onRoomEnded, onRoomError, onRejoined]);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    intentionalCloseRef.current = false;
    hasJoinedOnceRef.current = false;
    setSocketStatus('connecting');

    const instance = createMeetlySocket();
    socketRef.current = instance;
    setSocket(instance);

    const joinRoom = () => {
      const isReconnect = hasJoinedOnceRef.current;
      const preserveCall = isReconnect && isWebRtcHealthyRef.current;

      instance.emit(
        'room:join',
        {
          roomId,
          micEnabled: micEnabledRef.current,
          cameraEnabled: cameraEnabledRef.current,
          preserveCall,
        },
        (ack: SocketAck<RoomJoinAckData>) => {
          if (!ack.ok) {
            onRoomErrorRef.current(ack.error);
            return;
          }
          hasJoinedOnceRef.current = true;
          setSocketStatus('connected');
          setPeer(ack.data.peer);
          setPeerReconnecting(false);

          if (isReconnect) {
            onRejoinedRef.current();
          }
        },
      );
    };

    const handleConnect = () => {
      joinRoom();
    };

    const handleDisconnect = () => {
      if (intentionalCloseRef.current) {
        setSocketStatus('closed');
        return;
      }
      setSocketStatus('reconnecting');
    };

    const handleConnectError = () => {
      if (intentionalCloseRef.current) {
        return;
      }
      setSocketStatus('reconnecting');
    };

    const handlePeerJoined = (payload: PeerJoinedPayload) => {
      setPeer(payload.participant);
      setPeerReconnecting(false);
    };

    const handlePeerReconnecting = (payload: PeerReconnectingPayload) => {
      setPeer((prev) => (prev && prev.id === payload.participantId ? { ...prev, connected: false } : prev));
      setPeerReconnecting(true);
    };

    const handlePeerLeft = (payload: PeerLeftPayload) => {
      setPeer((prev) => (prev && prev.id === payload.participantId ? null : prev));
      setPeerReconnecting(false);
      onPeerLeftRef.current(payload);
    };

    const handleMediaState = (payload: RelayedMediaStatePayload) => {
      setPeer((prev) =>
        prev && prev.id === payload.participantId
          ? { ...prev, micEnabled: payload.micEnabled, cameraEnabled: payload.cameraEnabled }
          : prev,
      );
    };

    const handleCallReady = (payload: CallReadyPayload) => {
      setPeer(payload.peer);
      setPeerReconnecting(false);
      onCallReadyRef.current(payload);
    };

    const handleRoomEnded = (payload: RoomEndedPayload) => {
      intentionalCloseRef.current = true;
      setSocketStatus('closed');
      onRoomEndedRef.current(payload);
    };

    const handleRoomError = (payload: RoomErrorPayload) => {
      if (payload.code === 'SESSION_REPLACED') {
        intentionalCloseRef.current = true;
      }
      onRoomErrorRef.current(payload);
    };

    instance.on('connect', handleConnect);
    instance.on('disconnect', handleDisconnect);
    instance.on('connect_error', handleConnectError);
    instance.on('peer:joined', handlePeerJoined);
    instance.on('peer:reconnecting', handlePeerReconnecting);
    instance.on('peer:left', handlePeerLeft);
    instance.on('media:state', handleMediaState);
    instance.on('call:ready', handleCallReady);
    instance.on('room:ended', handleRoomEnded);
    instance.on('room:error', handleRoomError);

    instance.connect();

    return () => {
      intentionalCloseRef.current = true;
      instance.off('connect', handleConnect);
      instance.off('disconnect', handleDisconnect);
      instance.off('connect_error', handleConnectError);
      instance.off('peer:joined', handlePeerJoined);
      instance.off('peer:reconnecting', handlePeerReconnecting);
      instance.off('peer:left', handlePeerLeft);
      instance.off('media:state', handleMediaState);
      instance.off('call:ready', handleCallReady);
      instance.off('room:ended', handleRoomEnded);
      instance.off('room:error', handleRoomError);
      instance.disconnect();
      socketRef.current = null;
      setSocket(null);
      setSocketStatus('closed');
      setPeer(null);
      setPeerReconnecting(false);
    };
  }, [enabled, roomId, micEnabledRef, cameraEnabledRef, isWebRtcHealthyRef]);

  const emitMediaState = useCallback(
    (micEnabled: boolean, cameraEnabled: boolean) => {
      const current = socketRef.current;
      if (current?.connected) {
        current.emit('media:state', { roomId, micEnabled, cameraEnabled });
      }
    },
    [roomId],
  );

  const leaveRoom = useCallback((): Promise<void> => {
    return new Promise((resolve) => {
      const current = socketRef.current;
      intentionalCloseRef.current = true;
      if (!current?.connected) {
        current?.disconnect();
        resolve();
        return;
      }

      const timer = window.setTimeout(() => {
        current.disconnect();
        resolve();
      }, 1500);

      current.emit('room:leave', { roomId }, () => {
        window.clearTimeout(timer);
        current.disconnect();
        resolve();
      });
    });
  }, [roomId]);

  const requestCallRetry = useCallback(
    (reason: string): Promise<{ ok: boolean; throttled?: boolean }> => {
      return new Promise((resolve) => {
        const current = socketRef.current;
        if (!current?.connected) {
          resolve({ ok: false });
          return;
        }
        current.emit(
          'call:retry',
          { roomId, reason },
          (ack: SocketAck<{ callId: string | null; throttled?: boolean }>) => {
            if (!ack.ok) {
              resolve({ ok: false });
              return;
            }
            resolve({ ok: true, throttled: ack.data.throttled });
          },
        );
      });
    },
    [roomId],
  );

  const disconnectSilently = useCallback(() => {
    intentionalCloseRef.current = true;
    socketRef.current?.disconnect();
  }, []);

  return {
    socket,
    socketStatus,
    peer,
    peerReconnecting,
    emitMediaState,
    leaveRoom,
    requestCallRetry,
    disconnectSilently,
  };
}
