import { RefreshCw, WifiOff } from 'lucide-react';
import type { ConnectionPhase, PublicParticipant } from '@meetly/shared';
import { Button } from '../common/Button.js';
import { InviteLink } from './InviteLink.js';
import { VideoTile } from './VideoTile.js';

interface VideoGridProps {
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  localDisplayName: string;
  localMicEnabled: boolean;
  localCameraEnabled: boolean;
  peer: PublicParticipant | null;
  peerReconnecting: boolean;
  socketReconnecting?: boolean;
  turnConfigured?: boolean | null;
  phase: ConnectionPhase;
  inviteUrl: string;
  onRetryConnection: () => void;
}

export function VideoGrid({
  localStream,
  remoteStream,
  localDisplayName,
  localMicEnabled,
  localCameraEnabled,
  peer,
  peerReconnecting,
  socketReconnecting = false,
  turnConfigured = null,
  phase,
  inviteUrl,
  onRetryConnection,
}: VideoGridProps) {
  return (
    <div className="relative h-full w-full overflow-hidden rounded-[16px]">
      {peer ? (
        <div className="relative h-full w-full">
          <VideoTile
            stream={remoteStream}
            displayName={peer.displayName}
            micEnabled={peer.micEnabled}
            cameraEnabled={peer.cameraEnabled}
            className="h-full w-full"
          />

          {(peerReconnecting || phase === 'reconnecting' || socketReconnecting) && (
            <div className="absolute inset-x-0 top-4 z-10 flex justify-center px-4">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#F59E0B]/40 bg-[#1B1E27]/90 px-4 py-1.5 text-xs font-medium text-amber-200 backdrop-blur-sm">
                <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                {peerReconnecting
                  ? `${peer.displayName} is reconnecting...`
                  : phase === 'connected' && socketReconnecting
                    ? 'Reconnecting chat & signaling...'
                    : 'Reconnecting call...'}
              </div>
            </div>
          )}

          {phase === 'failed' && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 bg-[#0F1117]/85 p-6 text-center backdrop-blur-sm">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#DC2626]/20 text-red-400">
                <WifiOff className="h-6 w-6" aria-hidden="true" />
              </div>
              <div className="max-w-sm">
                <h3 className="text-lg font-semibold text-white">We couldn&apos;t establish the call.</h3>
                <p className="mt-1.5 text-sm text-slate-400">
                  The peer connection could not recover automatically. You can retry connecting while staying in chat.
                </p>
                {turnConfigured === false && (
                  <p className="mt-3 rounded-[10px] border border-[#F59E0B]/30 bg-[#2A2112]/80 px-3 py-2 text-xs text-amber-200">
                    No TURN relay server is configured on this server. Calls across different Wi-Fi or mobile networks may fail to connect.
                  </p>
                )}
              </div>
              <Button variant="primary" size="md" onClick={onRetryConnection}>
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Retry connection
              </Button>
            </div>
          )}
        </div>
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center gap-5 rounded-[16px] border border-white/10 bg-[#1B1E27] p-6 text-center">
          <div className="max-w-md space-y-2">
            <h2 className="text-xl font-semibold text-white">Waiting for the other participant</h2>
            <p className="text-sm text-slate-400">
              Share this private invitation link to start your one-to-one video call.
            </p>
          </div>
          <InviteLink url={inviteUrl} variant="dark-inline" />
        </div>
      )}

      {/* Local self-preview PiP */}
      <div className="absolute right-3 bottom-3 z-10 h-28 w-40 sm:right-4 sm:bottom-4 sm:h-36 sm:w-52 shadow-2xl rounded-[16px]">
        <VideoTile
          stream={localStream}
          displayName={localDisplayName}
          isLocal
          micEnabled={localMicEnabled}
          cameraEnabled={localCameraEnabled}
          compact
          className="h-full w-full border-white/20"
        />
      </div>
    </div>
  );
}
