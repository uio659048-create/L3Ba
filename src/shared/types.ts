export type ThreeDGameId =
  | 'zero-g-heist'
  | 'haunted-maintenance'
  | 'impostor-express'
  | 'office-drift'
  | 'tower-clash'
  | 'guess-celebrity'
  | 'arena-shooter'
  | 'bumper-royale'
  | 'glass-bridge';

export type GameId = ThreeDGameId | string;

export type PartyCategoryId = 'roles' | 'secret-word' | 'deduction' | 'bluff-draw';

export type RoomPhase = 'lobby' | 'playing' | 'ended';

export interface PlayerInfo {
  id: string;
  name: string;
  color: string;
  isHost: boolean;
  isBot: boolean;
  ready: boolean;
  score: number;
  team?: 'A' | 'B';
  x: number;
  y: number;
  z: number;
  ry: number;
  vx?: number;
  vy?: number;
  vz?: number;
  extra?: Record<string, unknown>;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderColor: string;
  text: string;
  timestamp: number;
  isSystem?: boolean;
}

export interface RoomState {
  code: string;
  gameId: GameId;
  gameKind: '3d' | 'party' | 'classic';
  hostId: string;
  phase: RoomPhase;
  players: PlayerInfo[];
  chat: ChatMessage[];
  fillWithBots: boolean;
  matchTimer: number;
  maxTimer: number;
  gameState: Record<string, unknown>;
  winnerText?: string;
}

export interface PublicRoomSummary {
  code: string;
  gameId: GameId;
  gameKind: '3d' | 'party' | 'classic';
  phase: RoomPhase;
  humanCount: number;
  totalCount: number;
  maxPlayers: number;
  hostName: string;
}

export type VoiceEffectId = 'normal' | 'robot' | 'helium' | 'deep' | 'radio' | 'echo';

export type ClientWsMessage =
  | {
      type: 'room:create';
      payload: { playerName: string; gameId: GameId; gameKind?: '3d' | 'party'; fillWithBots: boolean };
    }
  | { type: 'room:join'; payload: { code: string; playerName: string } }
  | { type: 'room:leave' }
  | { type: 'room:ready'; payload: { ready: boolean } }
  | { type: 'room:change_game'; payload: { gameId: GameId; gameKind?: '3d' | 'party' } }
  | { type: 'room:toggle_bots'; payload: { fillWithBots: boolean } }
  | { type: 'room:start' }
  | { type: 'room:rematch' }
  | { type: 'chat:send'; payload: { text: string } }
  | { type: 'voice:state'; payload: { micOn: boolean; effect: VoiceEffectId } }
  | { type: 'rtc:signal'; payload: { toPlayerId: string; signalType: 'offer' | 'answer' | 'ice'; data: unknown } }
  | {
      type: 'player:move';
      payload: {
        x: number;
        y: number;
        z: number;
        ry: number;
        vx?: number;
        vy?: number;
        vz?: number;
        extra?: Record<string, unknown>;
      };
    }
  | { type: 'game:action'; payload: { action: string; data?: Record<string, unknown> } };

export type ServerWsMessage =
  | { type: 'room:joined'; payload: { playerId: string; room: RoomState } }
  | { type: 'room:state'; payload: { room: RoomState } }
  | {
      type: 'room:players_tick';
      payload: {
        players: Array<
          Pick<PlayerInfo, 'id' | 'x' | 'y' | 'z' | 'ry' | 'vx' | 'vy' | 'vz' | 'score' | 'team' | 'extra'>
        >;
        matchTimer: number;
        gameState: Record<string, unknown>;
      };
    }
  | { type: 'chat:message'; payload: { message: ChatMessage } }
  | { type: 'rtc:signal'; payload: { fromPlayerId: string; signalType: 'offer' | 'answer' | 'ice'; data: unknown } }
  | { type: 'game:event'; payload: { action: string; playerId: string; data?: Record<string, unknown> } }
  | { type: 'room:error'; payload: { message: string } };
