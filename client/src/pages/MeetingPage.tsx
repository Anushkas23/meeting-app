import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Loader2, Users } from 'lucide-react';
import {
  ROOM_ID_PATTERN,
  type CallReadyPayload,
  type ConnectionPhase,
  type ParticipantRole,
  type RoomErrorPayload,
} from '@meetly/shared';
import { BrandLogo } from '../components/common/BrandLogo.js';
import { Button } from '../components/common/Button.js';
import { Modal } from '../components/common/Modal.js';
import { ToastContainer } from '../components/common/Toast.js';
import { ChatPanel } from '../components/meeting/ChatPanel.js';
import { ConnectionStatus } from '../components/meeting/ConnectionStatus.js';
import { InviteLink } from '../components/meeting/InviteLink.js';
import { Lobby } from '../components/meeting/Lobby.js';
import { MeetingControls } from '../components/meeting/MeetingControls.js';
import { VideoGrid } from '../components/meeting/VideoGrid.js';
import { useChat } from '../hooks/useChat.js';
import { useMedia } from '../hooks/useMedia.js';
import { useSocket } from '../hooks/useSocket.js';
import { useWebRTC } from '../hooks/useWebRTC.js';
import { ApiClientError, meetingApi } from '../services/api.js';
import type { ToastItem } from '../types/index.js';
import {
  buildInviteUrl,
  formatDuration,
  getSavedDisplayName,
  saveDisplayName,
} from '../utils/format.js';
import { MeetingEndedPage, type MeetingStatusVariant } from './MeetingEndedPage.js';

type MeetingView =
  | 'validating'
  | 'lobby'
  | 'call'
  | MeetingStatusVariant;

export function MeetingPage() {
  const { roomId = '' } = useParams<{ roomId: string }>();
  // Keying by roomId ensures all hooks, chat history, modals, and toasts reset cleanly when switching rooms.
  return <MeetingRoom key={roomId} roomId={roomId} />;
}

function MeetingRoom({ roomId }: { roomId: string }) {
  const navigate = useNavigate();
  const inviteUrl = useMemo(() => buildInviteUrl(roomId), [roomId]);

  const [view, setView] = useState<MeetingView>('validating');
  const [role, setRole] = useState<ParticipantRole | null>(null);
  const [participantId, setParticipantId] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState(() => getSavedDisplayName());
  const [isJoining, setIsJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [endModalOpen, setEndModalOpen] = useState(false);
  const [isEnding, setIsEnding] = useState(false);
  const [endError, setEndError] = useState<string | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const media = useMedia();
  const stopAllMediaRef = useRef(media.stopAllMedia);
  useEffect(() => {
    stopAllMediaRef.current = media.stopAllMedia;
  }, [media.stopAllMedia]);

  const toastTimersRef = useRef<Map<string, number>>(new Map());
  const validationSeqRef = useRef(0);

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      for (const id of timers.values()) {
        window.clearTimeout(id);
      }
      timers.clear();
    };
  }, []);

  const addToast = useCallback((message: string, tone: ToastItem['tone'] = 'info') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    const timerId = window.setTimeout(() => {
      toastTimersRef.current.delete(id);
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4500);
    toastTimersRef.current.set(id, timerId);
  }, []);

  const dismissToast = useCallback((id: string) => {
    const timerId = toastTimersRef.current.get(id);
    if (timerId !== undefined) {
      window.clearTimeout(timerId);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  // Validate meeting room BEFORE asking for camera or microphone permissions.
  const validateRoom = useCallback(async () => {
    const seq = ++validationSeqRef.current;
    if (!ROOM_ID_PATTERN.test(roomId)) {
      setView('invalid');
      return;
    }

    setView('validating');
    try {
      const info = await meetingApi.getInfo(roomId);
      if (validationSeqRef.current !== seq) {
        return;
      }
      if (!info.canJoin && info.isFull) {
        setView('full');
        return;
      }
      setRole(info.role);
      setParticipantId(info.participantId);
      if (info.displayName) {
        setDisplayName(info.displayName);
      }
      setView('lobby');
    } catch (error) {
      if (validationSeqRef.current !== seq) {
        return;
      }
      if (error instanceof ApiClientError) {
        if (error.code === 'MEETING_ENDED') {
          setView('ended');
          return;
        }
        if (error.code === 'MEETING_EXPIRED') {
          setView('expired');
          return;
        }
        if (error.code === 'ROOM_FULL') {
          setView('full');
          return;
        }
        if (error.code === 'MEETING_NOT_FOUND' || error.statusCode === 400 || error.statusCode === 404) {
          setView('invalid');
          return;
        }
      }
      setView('failed');
    }
  }, [roomId]);

  useEffect(() => {
    void validateRoom();
  }, [validateRoom]);

  // Acquire local media only when entering the lobby.
  useEffect(() => {
    if (view === 'lobby') {
      void media.acquireInitialMedia();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  // Stop all media tracks whenever the user leaves the meeting route entirely.
  useEffect(() => {
    return () => {
      stopAllMediaRef.current();
    };
  }, []);

  const inCall = view === 'call';

  const requestRetryRef = useRef<(reason: string) => Promise<{ ok: boolean; throttled?: boolean }>>(
    async () => ({ ok: false }),
  );
  const handleRequestRetry = useCallback((reason: string) => requestRetryRef.current(reason), []);

  const webrtcRef = useRef<{
    startCall: (payload: CallReadyPayload) => Promise<void>;
    closeConnection: (opts?: { resetTimer?: boolean; resetRetries?: boolean }) => void;
  } | null>(null);

  const syncHistoryRef = useRef<() => Promise<void>>(async () => {});
  const isWebRtcHealthyRef = useRef(false);
  const peerReconnectingRef = useRef(false);

  const handleCallReady = useCallback((payload: CallReadyPayload) => {
    void webrtcRef.current?.startCall(payload);
  }, []);

  const handlePeerLeft = useCallback(() => {
    webrtcRef.current?.closeConnection({ resetTimer: true, resetRetries: true });
    setElapsedSeconds(0);
    addToast('The other participant left the meeting.', 'info');
  }, [addToast]);

  const handleRoomEnded = useCallback(() => {
    webrtcRef.current?.closeConnection({ resetTimer: true, resetRetries: true });
    media.stopAllMedia();
    setElapsedSeconds(0);
    setView('ended');
  }, [media]);

  const handleRoomError = useCallback(
    (payload: RoomErrorPayload) => {
      if (payload.code === 'SESSION_REPLACED') {
        webrtcRef.current?.closeConnection({ resetTimer: true, resetRetries: true });
        media.stopAllMedia();
        setView('replaced');
        return;
      }
      if (payload.code === 'MEETING_ENDED') {
        handleRoomEnded();
        return;
      }
      if (payload.code === 'MEETING_EXPIRED') {
        webrtcRef.current?.closeConnection({ resetTimer: true, resetRetries: true });
        media.stopAllMedia();
        setView('expired');
        return;
      }
      if (payload.code === 'FORBIDDEN' || payload.code === 'ROOM_FULL') {
        webrtcRef.current?.closeConnection({ resetTimer: true, resetRetries: true });
        media.stopAllMedia();
        setView(payload.code === 'ROOM_FULL' ? 'full' : 'invalid');
        return;
      }
      addToast(payload.message, 'error');
    },
    [media, handleRoomEnded, addToast],
  );

  const handleRejoined = useCallback(() => {
    void syncHistoryRef.current();
  }, []);

  const socketState = useSocket({
    roomId,
    enabled: inCall,
    micEnabledRef: media.micEnabledRef,
    cameraEnabledRef: media.cameraEnabledRef,
    isWebRtcHealthyRef,
    onCallReady: handleCallReady,
    onPeerLeft: handlePeerLeft,
    onRoomEnded: handleRoomEnded,
    onRoomError: handleRoomError,
    onRejoined: handleRejoined,
  });

  useEffect(() => {
    requestRetryRef.current = socketState.requestCallRetry;
  }, [socketState.requestCallRetry]);

  useEffect(() => {
    peerReconnectingRef.current = socketState.peerReconnecting;
  }, [socketState.peerReconnecting]);

  const webrtc = useWebRTC({
    roomId,
    socket: socketState.socket,
    isHealthyRef: isWebRtcHealthyRef,
    peerReconnectingRef,
    getLocalTracks: media.getLocalTracks,
    onRequestRetry: handleRequestRetry,
  });

  useEffect(() => {
    webrtcRef.current = {
      startCall: webrtc.startCall,
      closeConnection: webrtc.closeConnection,
    };
  }, [webrtc.startCall, webrtc.closeConnection]);

  // Keep active WebRTC senders and peer media state in sync if initial media finishes acquiring after entering the call.
  const {
    localStream: currentLocalStream,
    micEnabled: currentMicEnabled,
    cameraEnabled: currentCameraEnabled,
    getLocalTracks: currentGetLocalTracks,
  } = media;
  const {
    replaceAudioTrack: currentReplaceAudioTrack,
    replaceVideoTrack: currentReplaceVideoTrack,
  } = webrtc;
  const {
    socketStatus: currentSocketStatus,
    emitMediaState: currentEmitMediaState,
  } = socketState;

  const syncedMediaRef = useRef<{
    audioId: string | null;
    videoId: string | null;
    mic: boolean;
    cam: boolean;
  }>({ audioId: null, videoId: null, mic: true, cam: true });

  useEffect(() => {
    if (!inCall) {
      syncedMediaRef.current = {
        audioId: null,
        videoId: null,
        mic: currentMicEnabled,
        cam: currentCameraEnabled,
      };
      return;
    }

    const { audioTrack, videoTrack } = currentGetLocalTracks();
    const audioId = audioTrack?.id ?? null;
    const videoId = videoTrack?.id ?? null;
    const prev = syncedMediaRef.current;

    if (audioTrack && audioId !== prev.audioId) {
      void currentReplaceAudioTrack(audioTrack);
    }
    if (videoTrack && videoId !== prev.videoId) {
      void currentReplaceVideoTrack(videoTrack);
    }
    let nextMic = prev.mic;
    let nextCam = prev.cam;
    if (currentSocketStatus === 'connected') {
      if (currentMicEnabled !== prev.mic || currentCameraEnabled !== prev.cam) {
        currentEmitMediaState(currentMicEnabled, currentCameraEnabled);
      }
      nextMic = currentMicEnabled;
      nextCam = currentCameraEnabled;
    }

    syncedMediaRef.current = { audioId, videoId, mic: nextMic, cam: nextCam };
  }, [
    inCall,
    currentLocalStream,
    currentMicEnabled,
    currentCameraEnabled,
    currentGetLocalTracks,
    currentReplaceAudioTrack,
    currentReplaceVideoTrack,
    currentSocketStatus,
    currentEmitMediaState,
  ]);

  const handleChatError = useCallback(
    (message: string) => {
      addToast(message, 'error');
    },
    [addToast],
  );

  const chat = useChat({
    roomId,
    enabled: inCall && Boolean(participantId),
    participantId,
    socket: socketState.socket,
    isOpen: chatOpen,
    onError: handleChatError,
  });

  useEffect(() => {
    syncHistoryRef.current = chat.syncHistory;
  }, [chat.syncHistory]);

  // Run the meeting duration timer only after WebRTC reaches the connected state.
  useEffect(() => {
    if (!inCall || webrtc.connectedAt === null) {
      setElapsedSeconds(0);
      return;
    }

    const updateElapsed = () => {
      setElapsedSeconds(Math.floor((Date.now() - (webrtc.connectedAt ?? Date.now())) / 1000));
    };
    updateElapsed();
    const timer = window.setInterval(updateElapsed, 1000);
    return () => window.clearInterval(timer);
  }, [inCall, webrtc.connectedAt]);

  const connectionPhase: ConnectionPhase = useMemo(() => {
    if (view === 'ended') return 'ended';
    if (socketState.socketStatus === 'connecting') return 'joining';
    if (!socketState.peer) {
      return socketState.socketStatus === 'reconnecting' ? 'reconnecting' : 'waiting';
    }
    if (webrtc.webrtcPhase === 'connected' && !socketState.peerReconnecting) return 'connected';
    if (socketState.socketStatus === 'reconnecting') return 'reconnecting';
    if (webrtc.webrtcPhase === 'failed') return 'failed';
    if (webrtc.webrtcPhase === 'reconnecting' || socketState.peerReconnecting) return 'reconnecting';
    return 'connecting';
  }, [view, socketState.socketStatus, socketState.peer, socketState.peerReconnecting, webrtc.webrtcPhase]);

  const handleJoinFromLobby = async (chosenName: string) => {
    if (isJoining) {
      return;
    }
    setIsJoining(true);
    setJoinError(null);

    try {
      const joined = await meetingApi.join(roomId, chosenName);
      saveDisplayName(joined.displayName);
      setRole(joined.role);
      setParticipantId(joined.participantId);
      setDisplayName(joined.displayName);
      setView('call');
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.code === 'ROOM_FULL') {
          media.stopAllMedia();
          setView('full');
          return;
        }
        if (error.code === 'MEETING_ENDED') {
          media.stopAllMedia();
          setView('ended');
          return;
        }
        if (error.code === 'MEETING_EXPIRED') {
          media.stopAllMedia();
          setView('expired');
          return;
        }
        setJoinError(error.message);
      } else {
        setJoinError('Could not join the meeting. Please try again.');
      }
    } finally {
      setIsJoining(false);
    }
  };

  const handleToggleMic = async () => {
    const result = await media.toggleMic();
    if (result.replaced) {
      await webrtc.replaceAudioTrack(result.track);
    }
    if (inCall) {
      socketState.emitMediaState(result.enabled, media.cameraEnabledRef.current);
    }
    if (result.issue) {
      addToast(result.issue.message, 'error');
    }
  };

  const handleToggleCamera = async () => {
    const result = await media.toggleCamera();
    if (result.replaced) {
      await webrtc.replaceVideoTrack(result.track);
    }
    if (inCall) {
      socketState.emitMediaState(media.micEnabledRef.current, result.enabled);
    }
    if (result.issue) {
      addToast(result.issue.message, 'error');
    }
  };

  const handleRetryMediaAccess = async () => {
    const acquired = await media.acquireInitialMedia(true);
    if (inCall) {
      if (acquired.audioTrack) {
        await webrtc.replaceAudioTrack(acquired.audioTrack);
      }
      if (acquired.videoTrack) {
        await webrtc.replaceVideoTrack(acquired.videoTrack);
      }
      socketState.emitMediaState(Boolean(acquired.audioTrack), Boolean(acquired.videoTrack));
    }
  };

  const handleLeaveMeeting = async () => {
    webrtc.closeConnection({ resetTimer: true, resetRetries: true });
    media.stopAllMedia();
    setElapsedSeconds(0);
    setChatOpen(false);
    await socketState.leaveRoom();
    setView('left');
  };

  const handleConfirmEndMeeting = async () => {
    if (isEnding) {
      return;
    }
    setIsEnding(true);
    setEndError(null);
    try {
      await meetingApi.end(roomId);
      setEndModalOpen(false);
      webrtc.closeConnection({ resetTimer: true, resetRetries: true });
      media.stopAllMedia();
      socketState.disconnectSilently();
      setElapsedSeconds(0);
      setView('ended');
    } catch (error) {
      const message =
        error instanceof ApiClientError
          ? error.message
          : 'Could not end the meeting. Please retry or leave locally.';
      setEndError(message);
    } finally {
      setIsEnding(false);
    }
  };

  if (view === 'validating') {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex flex-col items-center justify-center gap-3 text-[#64748B]">
        <Loader2 className="h-6 w-6 animate-spin text-[#4F46E5]" aria-hidden="true" />
        <p className="text-sm font-medium">Checking meeting room...</p>
      </div>
    );
  }

  if (
    view === 'ended' ||
    view === 'left' ||
    view === 'invalid' ||
    view === 'expired' ||
    view === 'full' ||
    view === 'failed' ||
    view === 'replaced'
  ) {
    return (
      <MeetingEndedPage
        variant={view}
        onRejoin={() => void validateRoom()}
        onRetry={() => void validateRoom()}
      />
    );
  }

  if (view === 'lobby') {
    return (
      <Lobby
        inviteUrl={inviteUrl}
        initialDisplayName={displayName}
        role={role}
        localStream={media.localStream}
        micEnabled={media.micEnabled}
        cameraEnabled={media.cameraEnabled}
        mediaIssue={media.mediaIssue}
        isAcquiring={media.isAcquiring}
        isJoining={isJoining}
        joinError={joinError}
        onToggleMic={() => void handleToggleMic()}
        onToggleCamera={() => void handleToggleCamera()}
        onRetryMedia={() => void handleRetryMediaAccess()}
        onJoin={(name) => void handleJoinFromLobby(name)}
      />
    );
  }

  const participantCount = socketState.peer ? 2 : 1;

  return (
    <div className="flex h-dvh flex-col bg-[#0F1117] text-white overflow-hidden">
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />

      {/* Header */}
      <header className="flex h-16 shrink-0 items-center justify-between border-b border-white/10 px-3 sm:px-6">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            to="/"
            onClick={(event) => {
              event.preventDefault();
              void handleLeaveMeeting().then(() => navigate('/'));
            }}
            aria-label="Meetly home"
            className="shrink-0"
          >
            <BrandLogo tone="dark" size="sm" />
          </Link>
          <ConnectionStatus phase={connectionPhase} />
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          <span
            className="hidden sm:inline-flex items-center gap-1.5 rounded-[10px] border border-white/10 bg-[#1B1E27] px-2.5 py-1.5 text-xs text-slate-300"
            title="Participants in room"
          >
            <Users className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            {participantCount}/2
          </span>

          <InviteLink url={inviteUrl} variant="compact" />

          {webrtc.connectedAt !== null && (
            <span
              className="rounded-[10px] border border-white/10 bg-[#1B1E27] px-2.5 py-1.5 font-mono text-xs text-slate-200 tabular-nums"
              aria-label={`Meeting duration ${formatDuration(elapsedSeconds)}`}
            >
              {formatDuration(elapsedSeconds)}
            </span>
          )}
        </div>
      </header>

      {/* Main video + optional chat panel */}
      <main className="flex min-h-0 flex-1 gap-3 p-3 sm:gap-4 sm:p-4">
        <div className="min-w-0 flex-1">
          <VideoGrid
            localStream={media.localStream}
            remoteStream={webrtc.remoteStream}
            localDisplayName={displayName || 'You'}
            localMicEnabled={media.micEnabled}
            localCameraEnabled={media.cameraEnabled}
            peer={socketState.peer}
            peerReconnecting={socketState.peerReconnecting}
            socketReconnecting={socketState.socketStatus === 'reconnecting'}
            turnConfigured={webrtc.turnConfigured}
            phase={connectionPhase}
            inviteUrl={inviteUrl}
            onRetryConnection={() => void webrtc.manualRetry()}
          />
        </div>

        <ChatPanel
          open={chatOpen}
          onClose={() => setChatOpen(false)}
          messages={chat.messages}
          participantId={participantId}
          peerName={socketState.peer?.displayName ?? null}
          hasMore={chat.hasMore}
          isLoadingHistory={chat.isLoadingHistory}
          isLoadingOlder={chat.isLoadingOlder}
          onLoadOlder={() => void chat.loadOlderMessages()}
          onSend={chat.sendMessage}
          onRetry={chat.retryMessage}
        />
      </main>

      {/* Device warning banner inside active call */}
      {media.mediaIssue && (
        <div className="mx-3 mb-2 rounded-[10px] border border-[#F59E0B]/40 bg-[#2A2112] px-3.5 py-2 text-xs text-amber-200 sm:mx-4 flex items-center justify-between gap-3">
          <span>{media.mediaIssue.message}</span>
          {media.mediaIssue.kind !== 'unsupported' && (
            <button
              type="button"
              onClick={() => void handleRetryMediaAccess()}
              className="shrink-0 font-semibold underline hover:text-white cursor-pointer"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {/* Control bar */}
      <footer className="shrink-0 border-t border-white/10 bg-[#0F1117] px-3 py-3 sm:px-6 sm:py-4">
        <MeetingControls
          micEnabled={media.micEnabled}
          cameraEnabled={media.cameraEnabled}
          chatOpen={chatOpen}
          unreadCount={chat.unreadCount}
          isHost={role === 'host'}
          inviteUrl={inviteUrl}
          onToggleMic={() => void handleToggleMic()}
          onToggleCamera={() => void handleToggleCamera()}
          onToggleChat={() => setChatOpen((prev) => !prev)}
          onLeave={() => void handleLeaveMeeting()}
          onEndMeeting={() => {
            setEndError(null);
            setEndModalOpen(true);
          }}
        />
      </footer>

      {/* Host-only End Meeting Confirmation */}
      <Modal
        open={endModalOpen}
        title="End meeting for everyone?"
        description="This immediately disconnects both participants and permanently closes the invitation link."
        onClose={() => setEndModalOpen(false)}
        tone="dark"
      >
        {endError && (
          <p
            className="mb-4 rounded-[10px] border border-red-500/40 bg-red-950/60 px-3 py-2 text-xs text-red-200"
            role="alert"
          >
            {endError}
          </p>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="dark" onClick={() => setEndModalOpen(false)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            loading={isEnding}
            onClick={() => void handleConfirmEndMeeting()}
          >
            End meeting
          </Button>
        </div>
      </Modal>
    </div>
  );
}
