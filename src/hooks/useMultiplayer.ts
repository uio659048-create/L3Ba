import { useCallback, useEffect, useRef, useState } from 'react';
import type { ClientWsMessage, GameId, RoomState, ServerWsMessage, VoiceEffectId } from '../shared/types.ts';

export interface RtcSignalPayload {
  fromPlayerId: string;
  signalType: 'offer' | 'answer' | 'ice';
  data: unknown;
}

export interface MultiplayerHook {
  connected: boolean;
  playerId: string | null;
  room: RoomState | null;
  error: string | null;
  lastEvent: { action: string; playerId: string; data?: Record<string, unknown>; seq: number } | null;
  clearError: () => void;
  createRoom: (playerName: string, gameId: GameId, fillWithBots: boolean) => void;
  joinRoom: (code: string, playerName: string) => void;
  leaveRoom: () => void;
  toggleReady: (ready: boolean) => void;
  changeGame: (gameId: GameId) => void;
  toggleBots: (fillWithBots: boolean) => void;
  startMatch: () => void;
  rematch: () => void;
  sendChat: (text: string) => void;
  sendVoiceState: (micOn: boolean, effect: VoiceEffectId) => void;
  sendRtcSignal: (toPlayerId: string, signalType: 'offer' | 'answer' | 'ice', data: unknown) => void;
  setRtcHandler: (handler: ((sig: RtcSignalPayload) => void) | null) => void;
  sendMove: (payload: {
    x: number;
    y: number;
    z: number;
    ry: number;
    vx?: number;
    vy?: number;
    vz?: number;
    extra?: Record<string, unknown>;
  }) => void;
  sendAction: (action: string, data?: Record<string, unknown>) => void;
}

export function useMultiplayer(): MultiplayerHook {
  const wsRef = useRef<WebSocket | null>(null);
  const [connected, setConnected] = useState(false);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [room, setRoom] = useState<RoomState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastEvent, setLastEvent] = useState<MultiplayerHook['lastEvent']>(null);
  const eventSeqRef = useRef(0);
  const pendingQueueRef = useRef<ClientWsMessage[]>([]);
  const rtcHandlerRef = useRef<((sig: RtcSignalPayload) => void) | null>(null);

  const reconnectTimerRef = useRef<number | null>(null);
  const unmountedRef = useRef(false);

  const connect = useCallback(() => {
    if (unmountedRef.current) return;
    if (wsRef.current && (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING)) {
      return;
    }
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
    wsRef.current = ws;

    ws.onopen = () => {
      setConnected(true);
      while (pendingQueueRef.current.length > 0) {
        const queued = pendingQueueRef.current.shift();
        if (queued) ws.send(JSON.stringify(queued));
      }
    };

    ws.onmessage = (ev) => {
      let msg: ServerWsMessage;
      try {
        msg = JSON.parse(String(ev.data)) as ServerWsMessage;
      } catch {
        return;
      }

      if (msg.type === 'room:joined') {
        setPlayerId(msg.payload.playerId);
        setRoom(msg.payload.room);
        setError(null);
      } else if (msg.type === 'room:state') {
        setRoom(msg.payload.room);
      } else if (msg.type === 'room:players_tick') {
        setRoom((prev) => {
          if (!prev) return prev;
          const map = new Map(msg.payload.players.map((u) => [u.id, u]));
          return {
            ...prev,
            matchTimer: msg.payload.matchTimer,
            gameState: msg.payload.gameState,
            players: prev.players.map((p) => {
              const u = map.get(p.id);
              return u ? { ...p, ...u } : p;
            }),
          };
        });
      } else if (msg.type === 'chat:message') {
        setRoom((prev) => {
          if (!prev) return prev;
          if (prev.chat.some((c) => c.id === msg.payload.message.id)) return prev;
          return { ...prev, chat: [...prev.chat.slice(-49), msg.payload.message] };
        });
      } else if (msg.type === 'rtc:signal') {
        rtcHandlerRef.current?.(msg.payload);
      } else if (msg.type === 'game:event') {
        eventSeqRef.current += 1;
        setLastEvent({ ...msg.payload, seq: eventSeqRef.current });
      } else if (msg.type === 'room:error') {
        setError(msg.payload.message);
      }
    };

    ws.onclose = () => {
      setConnected(false);
      if (!unmountedRef.current) {
        if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = window.setTimeout(() => {
          connect();
        }, 1800);
      }
    };
  }, []);

  useEffect(() => {
    unmountedRef.current = false;
    connect();
    return () => {
      unmountedRef.current = true;
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
    };
  }, [connect]);

  const send = useCallback(
    (msg: ClientWsMessage) => {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify(msg));
      } else {
        pendingQueueRef.current.push(msg);
        connect();
      }
    },
    [connect]
  );

  const createRoom = useCallback(
    (playerName: string, gameId: GameId, fillWithBots: boolean) => {
      send({ type: 'room:create', payload: { playerName, gameId, fillWithBots } });
    },
    [send]
  );

  const joinRoom = useCallback(
    (code: string, playerName: string) => {
      send({ type: 'room:join', payload: { code, playerName } });
    },
    [send]
  );

  const leaveRoom = useCallback(() => {
    send({ type: 'room:leave' });
    setRoom(null);
    setPlayerId(null);
  }, [send]);

  const toggleReady = useCallback((ready: boolean) => send({ type: 'room:ready', payload: { ready } }), [send]);
  const changeGame = useCallback((gameId: GameId) => send({ type: 'room:change_game', payload: { gameId } }), [send]);
  const toggleBots = useCallback((fillWithBots: boolean) => send({ type: 'room:toggle_bots', payload: { fillWithBots } }), [send]);
  const startMatch = useCallback(() => send({ type: 'room:start' }), [send]);
  const rematch = useCallback(() => send({ type: 'room:rematch' }), [send]);
  const sendChat = useCallback((text: string) => send({ type: 'chat:send', payload: { text } }), [send]);
  const sendVoiceState = useCallback(
    (micOn: boolean, effect: VoiceEffectId) => send({ type: 'voice:state', payload: { micOn, effect } }),
    [send]
  );
  const sendRtcSignal = useCallback(
    (toPlayerId: string, signalType: 'offer' | 'answer' | 'ice', data: unknown) =>
      send({ type: 'rtc:signal', payload: { toPlayerId, signalType, data } }),
    [send]
  );
  const setRtcHandler = useCallback((handler: ((sig: RtcSignalPayload) => void) | null) => {
    rtcHandlerRef.current = handler;
  }, []);
  const sendMove = useCallback(
    (payload: { x: number; y: number; z: number; ry: number; vx?: number; vy?: number; vz?: number; extra?: Record<string, unknown> }) => {
      send({ type: 'player:move', payload });
    },
    [send]
  );
  const sendAction = useCallback((action: string, data?: Record<string, unknown>) => send({ type: 'game:action', payload: { action, data } }), [send]);

  return {
    connected,
    playerId,
    room,
    error,
    lastEvent,
    clearError: () => setError(null),
    createRoom,
    joinRoom,
    leaveRoom,
    toggleReady,
    changeGame,
    toggleBots,
    startMatch,
    rematch,
    sendChat,
    sendVoiceState,
    sendRtcSignal,
    setRtcHandler,
    sendMove,
    sendAction,
  };
}
