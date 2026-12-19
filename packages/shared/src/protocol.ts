import type {
  ActionType,
  Announcement,
  DissolveVoteState,
  GoldTier,
  MatchSummary,
  PlayerActionInput,
  RoomConfig,
  RoomSnapshot,
  RoundResult,
  SanitizedGameState,
  SeatIndex,
  TileId,
} from './types.js';

// ============================================================
// WebSocket 客户端 -> 服务端消息协议
// ============================================================

export type ClientMessage =
  | { type: 'AUTH'; token: string }
  | { type: 'PING'; ts: number }
  | { type: 'CREATE_ROOM'; config?: Partial<RoomConfig>; clubId?: string; requestId?: string }
  | { type: 'JOIN_ROOM'; roomCode: string; requestId?: string }
  | { type: 'LEAVE_ROOM'; roomId?: string; expectedStatus?: 'WAITING' | 'PLAYING'; expectedTransfer?: boolean }
  | { type: 'READY'; roomId?: string; ready: boolean }
  | { type: 'START_GAME'; roomId?: string; fillAi?: boolean; expectedFee?: number }
  | { type: 'ADD_AI'; roomId?: string; seat?: SeatIndex }
  | { type: 'REMOVE_AI'; roomId?: string; seat: SeatIndex }
  | { type: 'SET_AI_SPEED'; aiActionDelayMs: number }
  | {
      type: 'GAME_ACTION';
      action: Omit<PlayerActionInput, 'seat'>;
      expectedRound?: number;
      expectedSeq?: number;
    }
  | { type: 'NEXT_ROUND'; expectedRound?: number; roomId?: string }
  | { type: 'REQUEST_DISSOLVE'; roomId?: string; expectedStatus?: 'WAITING' | 'PLAYING' }
  | { type: 'VOTE_DISSOLVE'; agree: boolean; roomId?: string; voteId?: string }
  | { type: 'TOGGLE_AUTO_PLAY'; enabled: boolean; roomId?: string; expectedRound?: number; expectedSeq?: number }
  | { type: 'CHAT_QUICK'; quickId: string }
  | { type: 'CHAT_EMOJI'; emojiId: string }
  | { type: 'CHAT_TEXT'; text: string }
  | { type: 'CHAT_VOICE'; audioBase64: string; mimeType: string; durationMs: number }
  | { type: 'CHAT_PROP'; propId: string; targetSeat: SeatIndex }
  | { type: 'QUICK_MATCH'; tier: GoldTier }
  | { type: 'QUICK_MATCH_FILL_AI' }
  | { type: 'CANCEL_MATCH' }
  | { type: 'RECONNECT_SYNC' };

// ============================================================
// WebSocket 服务端 -> 客户端消息协议
// ============================================================

export interface ActionEffectPayload {
  seq: number;
  seat: SeatIndex;
  effect: ActionType | 'OPENING_TI' | 'OPENING_KAN' | 'WUFU_ALARM' | 'HUANG_ZHUANG';
  tileId?: TileId;
  text: string;
  scoreDelta?: number;
}

export type ServerMessage =
  | { type: 'AUTH_OK'; userId: string; activeRoomCode?: string }
  | { type: 'ROOM_LEFT'; roomId: string }
  | { type: 'AUTH_ERROR'; code: string; message: string }
  | { type: 'PONG'; ts: number; serverTime: number }
  | { type: 'ERROR'; code: string; message: string; requestId?: string }
  | { type: 'ROOM_STATE'; serverTime?: number; room: RoomSnapshot }
  | { type: 'GAME_STATE'; serverTime?: number; state: SanitizedGameState; turnDeadlineAt: number | null }
  | { type: 'ACTION_EFFECT'; payload: ActionEffectPayload }
  | { type: 'ROUND_SETTLEMENT'; result: RoundResult }
  | { type: 'MATCH_SETTLEMENT'; summary: MatchSummary }
  | { type: 'DISSOLVE_UPDATE'; serverTime?: number; vote: DissolveVoteState | null; dissolved?: boolean; settledRounds?: number; rejectedBy?: SeatIndex }
  | {
      type: 'CHAT_BROADCAST';
      seat: SeatIndex;
      userId: string;
      nickname: string;
      kind: 'QUICK' | 'EMOJI' | 'TEXT' | 'VOICE' | 'PROP';
      contentId: string;
      text: string;
      messageId?: string;
      sentAt?: number;
      audioBase64?: string;
      mimeType?: string;
      durationMs?: number;
      targetSeat?: SeatIndex;
    }
  | {
      type: 'MATCH_STATUS';
      status: 'MATCHING' | 'MATCHED' | 'CANCELLED';
      tier?: GoldTier;
      roomCode?: string;
      queueCount?: number;
      aiFillInMs?: number;
    }
  | { type: 'PLAYER_PRESENCE'; seat: SeatIndex; isOnline: boolean; isAutoPlay: boolean; autoPlayReason?: 'TIMEOUT' }
  | { type: 'ANNOUNCEMENT'; announcement: Announcement };

// ============================================================
// 统一 REST API 响应包装
// ============================================================

export interface ApiSuccess<T> {
  ok: true;
  data: T;
}

export interface ApiFailure {
  ok: false;
  code: string;
  message: string;
}

export type ApiResponse<T> = ApiSuccess<T> | ApiFailure;
