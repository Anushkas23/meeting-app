export type ParticipantRole = 'host' | 'guest';

export type MeetingStatus = 'open' | 'ended';

export type ConnectionPhase =
  | 'idle'
  | 'joining'
  | 'waiting'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'failed'
  | 'ended';

export interface ApiErrorPayload {
  code: string;
  message: string;
}

export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
}

export interface ApiErrorResponse {
  success: false;
  error: ApiErrorPayload;
}

export type ApiResponse<T> = ApiSuccessResponse<T> | ApiErrorResponse;

export interface CreateMeetingResponse {
  roomId: string;
  inviteUrl: string;
  role: 'host';
  participantId: string;
  displayName: string;
  expiresAt: string;
}

export interface MeetingInfoResponse {
  roomId: string;
  status: MeetingStatus;
  isMember: boolean;
  role: ParticipantRole | null;
  participantId: string | null;
  displayName: string | null;
  isFull: boolean;
  canJoin: boolean;
  expiresAt: string;
}

export interface JoinMeetingResponse {
  roomId: string;
  participantId: string;
  displayName: string;
  role: ParticipantRole;
  expiresAt: string;
}

export interface ParticipantMediaState {
  micEnabled: boolean;
  cameraEnabled: boolean;
}

export interface PublicParticipant {
  id: string;
  displayName: string;
  role: ParticipantRole;
  connected: boolean;
  micEnabled: boolean;
  cameraEnabled: boolean;
  lastJoinedAt: string | null;
  lastLeftAt: string | null;
}

export interface ParticipantsResponse {
  participants: PublicParticipant[];
}

export interface ChatMessage {
  id: string;
  roomId: string;
  senderId: string;
  clientMessageId: string;
  text: string;
  createdAt: string;
}

export interface MessagesResponse {
  messages: ChatMessage[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface IceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface IceServersResponse {
  iceServers: IceServerConfig[];
  turnConfigured: boolean;
}

export interface EndMeetingResponse {
  roomId: string;
  status: 'ended';
  endedAt: string;
}

export interface SocketAckSuccess<T> {
  ok: true;
  data: T;
}

export interface SocketAckFailure {
  ok: false;
  error: ApiErrorPayload;
}

export type SocketAck<T> = SocketAckSuccess<T> | SocketAckFailure;

export interface RoomJoinPayload {
  roomId: string;
  micEnabled: boolean;
  cameraEnabled: boolean;
  preserveCall?: boolean;
}

export interface RoomJoinAckData {
  participantId: string;
  role: ParticipantRole;
  displayName: string;
  peer: PublicParticipant | null;
  callId: string | null;
}

export interface CallReadyPayload {
  callId: string;
  role: ParticipantRole;
  peer: PublicParticipant;
}

export interface PeerJoinedPayload {
  participant: PublicParticipant;
}

export interface PeerReconnectingPayload {
  participantId: string;
  graceMs: number;
}

export interface PeerLeftPayload {
  participantId: string;
  reason: 'left' | 'timeout' | 'disconnected';
}

export interface SignalDescription {
  type: 'offer' | 'answer';
  sdp: string;
}

export interface SignalIceCandidate {
  candidate: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
  usernameFragment?: string | null;
}

export interface SignalOfferPayload {
  roomId: string;
  callId: string;
  sdp: SignalDescription;
}

export interface SignalAnswerPayload {
  roomId: string;
  callId: string;
  sdp: SignalDescription;
}

export interface SignalIcePayload {
  roomId: string;
  callId: string;
  candidate: SignalIceCandidate;
}

export interface RelayedSignalOfferPayload {
  callId: string;
  fromId: string;
  sdp: SignalDescription;
}

export interface RelayedSignalAnswerPayload {
  callId: string;
  fromId: string;
  sdp: SignalDescription;
}

export interface RelayedSignalIcePayload {
  callId: string;
  fromId: string;
  candidate: SignalIceCandidate;
}

export interface MediaStatePayload {
  roomId: string;
  micEnabled: boolean;
  cameraEnabled: boolean;
}

export interface RelayedMediaStatePayload {
  participantId: string;
  micEnabled: boolean;
  cameraEnabled: boolean;
}

export interface ChatSendPayload {
  roomId: string;
  clientMessageId: string;
  text: string;
}

export interface CallRetryPayload {
  roomId: string;
  reason?: string;
}

export interface RoomEndedPayload {
  roomId: string;
  endedAt: string;
  reason: 'host_ended' | 'expired';
}

export interface RoomErrorPayload {
  code: string;
  message: string;
}
