import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import type {
  GameId,
  PlayerInfo,
  RoomState,
  ChatMessage,
  ClientWsMessage,
  ServerWsMessage,
  PublicRoomSummary,
} from './src/shared/types.ts';
import { getGameById, GAMES_CATALOG } from './src/shared/gamesCatalog.ts';
import {
  getPartyGameById,
  SECRET_WORD_BANK,
  WAVELENGTH_PAIRS,
  BLACK_STORIES_BANK,
  FIBBAGE_BANK,
  CELEBRITY_BANK,
} from './src/shared/partyGamesCatalog.ts';
import { getClassicGameById, CLASSIC_GAMES_CATALOG, AUTOBEES_LETTERS } from './src/shared/classicGamesCatalog.ts';

const PORT = Number(process.env.PORT) || 3000;
const PLAYER_COLORS = ['#06B6D4', '#F59E0B', '#EF4444', '#10B981', '#A855F7', '#EC4899', '#3B82F6', '#84CC16'];
const BOT_NAMES = ['روبوت زيكو', 'روبوت نورة', 'روبوت طارق', 'روبوت ليلى', 'روبوت فهد', 'روبوت سارة'];

interface InternalRoom extends RoomState {
  sockets: Map<string, WebSocket>;
  lastTickAt: number;
  simTime: number;
}

const rooms = new Map<string, InternalRoom>();
const socketToPlayer = new Map<WebSocket, { roomCode: string; playerId: string }>();

function makeId(len = 6): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < len; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function sanitizeName(raw: string): string {
  const trimmed = String(raw || '').trim().slice(0, 20);
  return trimmed || 'لاعب ضيف';
}

function isThreeDGame(gameId: GameId): boolean {
  return GAMES_CATALOG.some((g) => g.id === gameId);
}

function isClassicGame(gameId: GameId): boolean {
  return CLASSIC_GAMES_CATALOG.some((g) => g.id === gameId);
}

function resolveGameKind(gameId: GameId): '3d' | 'party' | 'classic' {
  if (isThreeDGame(gameId)) return '3d';
  if (isClassicGame(gameId)) return 'classic';
  return 'party';
}

function getGameMeta(gameId: GameId): { maxPlayers: number; targetBotCount: number; durationSec: number; titleAr: string } {
  if (isThreeDGame(gameId)) {
    const g = getGameById(gameId);
    return {
      maxPlayers: g.maxPlayers,
      targetBotCount: g.targetBotCount,
      durationSec: g.durationSec,
      titleAr: g.titleAr,
    };
  }
  const cg = getClassicGameById(gameId);
  if (cg) {
    return {
      maxPlayers: cg.maxPlayers,
      targetBotCount: Math.min(cg.maxPlayers, Math.max(2, cg.minPlayers)),
      durationSec: 180,
      titleAr: cg.titleAr,
    };
  }
  const pg = getPartyGameById(gameId);
  if (pg) {
    return {
      maxPlayers: pg.maxPlayers,
      targetBotCount: Math.min(4, Math.max(3, pg.minPlayers)),
      durationSec: 180,
      titleAr: pg.titleAr,
    };
  }
  return { maxPlayers: 6, targetBotCount: 4, durationSec: 120, titleAr: 'غرفة لعب' };
}

function sendTo(ws: WebSocket | undefined, msg: ServerWsMessage): void {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcast(room: InternalRoom, msg: ServerWsMessage): void {
  const raw = JSON.stringify(msg);
  for (const ws of room.sockets.values()) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(raw);
    }
  }
}

function publicRoomState(room: InternalRoom): RoomState {
  return {
    code: room.code,
    gameId: room.gameId,
    gameKind: room.gameKind,
    hostId: room.hostId,
    phase: room.phase,
    players: room.players,
    chat: room.chat.slice(-40),
    fillWithBots: room.fillWithBots,
    matchTimer: room.matchTimer,
    maxTimer: room.maxTimer,
    gameState: room.gameState,
    winnerText: room.winnerText,
  };
}

function addSystemChat(room: InternalRoom, text: string): void {
  const message: ChatMessage = {
    id: makeId(8),
    senderId: 'system',
    senderName: 'النظام',
    senderColor: '#94A3B8',
    text,
    timestamp: Date.now(),
    isSystem: true,
  };
  room.chat.push(message);
  if (room.chat.length > 50) room.chat.shift();
  broadcast(room, { type: 'chat:message', payload: { message } });
}

function syncBotSlots(room: InternalRoom): void {
  if (room.phase !== 'lobby') return;
  const meta = getGameMeta(room.gameId);
  room.players = room.players.filter((p) => !p.isBot);
  if (!room.fillWithBots) return;

  const targetCount = Math.min(meta.maxPlayers, Math.max(meta.targetBotCount, room.players.length + 1));
  let botIdx = 0;
  while (room.players.length < targetCount) {
    const usedColors = new Set(room.players.map((p) => p.color));
    const color =
      PLAYER_COLORS.find((c) => !usedColors.has(c)) || PLAYER_COLORS[room.players.length % PLAYER_COLORS.length];
    const botName = BOT_NAMES[botIdx % BOT_NAMES.length];
    botIdx++;
    room.players.push({
      id: `bot_${makeId(5)}`,
      name: botName,
      color,
      isHost: false,
      isBot: true,
      ready: true,
      score: 0,
      x: 0,
      y: 0,
      z: 0,
      ry: 0,
      extra: {},
    });
  }
}

function pickCelebrityRound(usedIds: string[]): Record<string, unknown> {
  const pool = CELEBRITY_BANK.filter((c) => !usedIds.includes(c.id));
  const chosen = (pool.length > 0 ? pool : CELEBRITY_BANK)[Math.floor(Math.random() * (pool.length || CELEBRITY_BANK.length))];
  return {
    celebrityId: chosen.id,
    celebrityName: chosen.name,
    aliases: chosen.aliases,
    category: chosen.category,
    nationality: chosen.nationality,
    clues: chosen.clues,
    options: chosen.options,
    accentHex: chosen.accentHex,
    trait: chosen.trait,
    cluesRevealed: 1,
    roundTimer: 26,
    solvedBy: [] as string[],
    roundNumber: usedIds.length + 1,
    totalRounds: 4,
    usedIds: [...usedIds, chosen.id],
    revealAnswer: false,
  };
}

function initGameStateForMatch(room: InternalRoom): void {
  const meta = getGameMeta(room.gameId);
  room.maxTimer = meta.durationSec;
  room.matchTimer = meta.durationSec;
  room.winnerText = undefined;
  room.simTime = 0;

  room.players.forEach((p, idx) => {
    p.score = 0;
    p.vx = 0;
    p.vy = 0;
    p.vz = 0;
    p.extra = {};

    if (room.gameId === 'zero-g-heist') {
      const angle = (idx / Math.max(1, room.players.length)) * Math.PI * 2;
      p.x = Math.cos(angle) * 8;
      p.y = 2.5 + (idx % 2) * 1.5;
      p.z = Math.sin(angle) * 8;
      p.ry = angle + Math.PI;
      p.extra = { holdingId: null };
    } else if (room.gameId === 'haunted-maintenance') {
      p.x = -12 + (idx % 3) * 2.5;
      p.y = 0;
      p.z = -3 + Math.floor(idx / 3) * 4;
      p.ry = 0;
      p.extra = { caught: false, noise: 0 };
    } else if (room.gameId === 'impostor-express') {
      const car = idx % 3;
      p.x = -14 + car * 14 + (idx % 2) * 2;
      p.y = 0;
      p.z = idx % 2 === 0 ? -1.2 : 1.2;
      p.ry = 0;
      p.extra = { alive: true, tasksDone: 0, role: 'passenger' };
    } else if (room.gameId === 'office-drift') {
      p.x = -6 + (idx % 2) * 3;
      p.y = 0;
      p.z = 18 + Math.floor(idx / 2) * 3.5;
      p.ry = 0;
      p.extra = { lap: 1, checkpoint: 0, boost: 100, finished: false };
    } else if (room.gameId === 'tower-clash') {
      const team: 'A' | 'B' = idx % 2 === 0 ? 'A' : 'B';
      p.team = team;
      p.x = team === 'A' ? -18 : 18;
      p.y = 0;
      p.z = ((idx % 4) - 1.5) * 3;
      p.ry = team === 'A' ? Math.PI / 2 : -Math.PI / 2;
      p.extra = { blocksLeft: 10 };
    } else if (room.gameId === 'arena-shooter') {
      const a = (idx / Math.max(1, room.players.length)) * Math.PI * 2;
      p.x = Math.cos(a) * 14;
      p.y = 1.7;
      p.z = Math.sin(a) * 14;
      p.ry = a;
      p.extra = { hp: 100, kills: 0 };
    } else if (room.gameId === 'bumper-royale') {
      const a = (idx / Math.max(1, room.players.length)) * Math.PI * 2;
      p.x = Math.cos(a) * 7.5;
      p.y = 0;
      p.z = Math.sin(a) * 7.5;
      p.ry = a + Math.PI;
      p.extra = { alive: true };
    } else if (room.gameId === 'glass-bridge') {
      p.x = (idx - (room.players.length - 1) / 2) * 1.4;
      p.y = 0;
      p.z = 16;
      p.ry = Math.PI;
      p.extra = { alive: true, finished: false };
    }
  });

  if (room.gameId === 'zero-g-heist') {
    room.gameState = {
      alarmLevel: 0,
      alarmTimer: 0,
      artifacts: [
        { id: 'art_1', name: 'تاج المريخ الذهبي', weight: 1.8, value: 300, x: 0, y: 3.5, z: 0, holderId: null, extracted: false, color: '#F59E0B' },
        { id: 'art_2', name: 'بلورة السديم', weight: 1.2, value: 200, x: -5, y: 4.5, z: -4, holderId: null, extracted: false, color: '#06B6D4' },
        { id: 'art_3', name: 'قلب الكوكب الأزرق', weight: 2.2, value: 400, x: 5, y: 2.8, z: -5, holderId: null, extracted: false, color: '#3B82F6' },
        { id: 'art_4', name: 'تمثال النجم الماسي', weight: 1.4, value: 250, x: -4, y: 3.0, z: 5, holderId: null, extracted: false, color: '#EC4899' },
        { id: 'art_5', name: 'نيزك الكريستال', weight: 1.6, value: 300, x: 5, y: 5.0, z: 4, holderId: null, extracted: false, color: '#10B981' },
      ],
    };
  } else if (room.gameId === 'haunted-maintenance') {
    room.gameState = {
      monster: { x: 14, y: 0, z: 6, ry: Math.PI, state: 'patrol', targetX: 0, targetZ: 0, alertLevel: 0 },
      stations: [
        { id: 'st_1', label: 'لوحة الكهرباء الرئيسية', x: -8, z: -10, progress: 0, fixed: false, code: 'أحمر - أزرق - أخضر' },
        { id: 'st_2', label: 'صمام بخار الممر', x: 10, z: -10, progress: 0, fixed: false, code: 'أخضر - أصفر - أزرق' },
        { id: 'st_3', label: 'خادم كاميرات الأمن', x: -8, z: 10, progress: 0, fixed: false, code: 'أزرق - أحمر - أصفر' },
        { id: 'st_4', label: 'مولد الطوارئ الخلفي', x: 10, z: 10, progress: 0, fixed: false, code: 'أصفر - أخضر - أحمر' },
      ],
    };
  } else if (room.gameId === 'impostor-express') {
    const idxImpostor = Math.floor(Math.random() * room.players.length);
    const impId = room.players[idxImpostor]?.id || '';
    room.players.forEach((p, idx) => {
      p.extra = { alive: true, tasksDone: 0, role: idx === idxImpostor ? 'impostor' : 'passenger' };
    });
    room.gameState = {
      impostorId: impId,
      lightsOut: false,
      lightsTimer: 0,
      lockedCar: -1,
      lockTimer: 0,
      meetingActive: false,
      meetingTimer: 0,
      votes: {},
      tasksTotal: Math.max(1, (room.players.length - 1) * 3),
      tasksCompleted: 0,
      tasks: [
        { id: 't_1', label: 'ضبط ضغط المرجل (المحرك)', car: 0, x: -21, z: -1.5, doneBy: [] },
        { id: 't_2', label: 'فحص لوحة القيادة', car: 0, x: -16, z: 1.5, doneBy: [] },
        { id: 't_3', label: 'ترتيب عربة المطعم', car: 1, x: -2, z: -1.5, doneBy: [] },
        { id: 't_4', label: 'إصلاح مكابح العربة', car: 1, x: 4, z: 1.5, doneBy: [] },
        { id: 't_5', label: 'تأمين أمتعة الكابينة', car: 2, x: 16, z: -1.5, doneBy: [] },
        { id: 't_6', label: 'قفل بوابة الشحن', car: 2, x: 22, z: 1.5, doneBy: [] },
      ],
    };
  } else if (room.gameId === 'office-drift') {
    room.gameState = {
      totalLaps: 2,
      finishedOrder: [],
      spills: [
        { id: 'sp_1', x: 18, z: 6, active: true },
        { id: 'sp_2', x: -18, z: -12, active: true },
        { id: 'sp_3', x: 4, z: -22, active: true },
      ],
    };
  } else if (room.gameId === 'tower-clash') {
    room.gameState = {
      subPhase: 'build',
      subTimer: 30,
      coreA: { hp: 100, maxHp: 100 },
      coreB: { hp: 100, maxHp: 100 },
      blocks: [
        { id: 'b_a1', team: 'A', mat: 'stone', x: -18, y: 0.75, z: -2, hp: 60 },
        { id: 'b_a2', team: 'A', mat: 'stone', x: -18, y: 0.75, z: 2, hp: 60 },
        { id: 'b_a3', team: 'A', mat: 'wood', x: -16, y: 0.75, z: 0, hp: 35 },
        { id: 'b_a4', team: 'A', mat: 'steel', x: -18, y: 2.25, z: 0, hp: 90 },
        { id: 'b_b1', team: 'B', mat: 'stone', x: 18, y: 0.75, z: -2, hp: 60 },
        { id: 'b_b2', team: 'B', mat: 'stone', x: 18, y: 0.75, z: 2, hp: 60 },
        { id: 'b_b3', team: 'B', mat: 'wood', x: 16, y: 0.75, z: 0, hp: 35 },
        { id: 'b_b4', team: 'B', mat: 'steel', x: 18, y: 2.25, z: 0, hp: 90 },
      ],
    };
  } else if (room.gameId === 'guess-celebrity') {
    room.gameState = pickCelebrityRound([]);
  } else if (room.gameId === 'arena-shooter') {
    room.gameState = {
      wave: 1,
      targetsEliminated: 0,
    };
  } else if (room.gameId === 'bumper-royale') {
    room.gameState = {
      arenaRadius: 13.5,
    };
  } else if (room.gameId === 'glass-bridge') {
    const rows = Array.from({ length: 8 }, (_, idx) => {
      const safeSide = Math.random() > 0.5 ? 0 : 1;
      return {
        row: idx,
        z: 11 - idx * 3.4,
        safeSide,
        brokenLeft: false,
        brokenRight: false,
        revealedSafe: false,
      };
    });
    room.gameState = {
      rows,
      finishedOrder: [],
    };
  } else if (isClassicGame(room.gameId)) {
    const cMeta = getClassicGameById(room.gameId);
    const cMode = cMeta?.classicMode || 'xo';
    if (cMode === 'xo') {
      room.gameState = {
        classicMode: 'xo',
        board: Array(9).fill(''),
        turnIdx: 0,
        round: 1,
        roundWinner: '',
        winLine: [] as number[],
      };
    } else if (cMode === 'connect4') {
      room.gameState = {
        classicMode: 'connect4',
        grid: Array(42).fill(-1), // 6 rows * 7 cols
        turnIdx: 0,
        round: 1,
        roundWinner: '',
      };
    } else if (cMode === 'rps') {
      room.gameState = {
        classicMode: 'rps',
        round: 1,
        picks: {} as Record<string, string>,
        revealed: false,
        roundSummary: '',
      };
    } else if (cMode === 'autobees') {
      const letter = AUTOBEES_LETTERS[Math.floor(Math.random() * AUTOBEES_LETTERS.length)];
      room.gameState = {
        classicMode: 'autobees',
        letter,
        round: 1,
        submissions: {} as Record<string, { name: string; animal: string; plant: string; object: string; country: string }>,
        revealed: false,
      };
    } else if (cMode === 'memory') {
      const symbols = ['🦁', '🚀', '💎', '⚽', '🎯', '🔥', '👑', '⚡'];
      const deck = [...symbols, ...symbols].sort(() => Math.random() - 0.5).map((sym, idx) => ({
        idx,
        sym,
        matched: false,
      }));
      room.gameState = {
        classicMode: 'memory',
        deck,
        flipped: [] as number[],
        turnIdx: 0,
        flipCooldown: 0,
      };
    } else if (cMode === 'math') {
      const a = 3 + Math.floor(Math.random() * 18);
      const b = 2 + Math.floor(Math.random() * 15);
      const op = Math.random() > 0.35 ? '+' : '×';
      const ans = op === '+' ? a + b : a * Math.min(9, b);
      const wrong1 = ans + (Math.random() > 0.5 ? 2 : -2);
      const wrong2 = ans + (Math.random() > 0.5 ? 5 : -3);
      const wrong3 = ans + 10;
      const options = Array.from(new Set([ans, wrong1, wrong2, wrong3])).sort(() => Math.random() - 0.5);
      room.gameState = {
        classicMode: 'math',
        qIndex: 1,
        question: `${a} ${op} ${op === '×' ? Math.min(9, b) : b} = ؟`,
        answer: ans,
        options,
        lastSolver: '',
      };
    }
  } else {
    // Party Games Engine initialization
    const partyMeta = getPartyGameById(room.gameId);
    const mode = partyMeta?.engineMode || 'roles';
    if (mode === 'roles') {
      const spyIdx = Math.floor(Math.random() * room.players.length);
      const docIdx = (spyIdx + 1) % room.players.length;
      const detIdx = (spyIdx + 2) % room.players.length;
      const rolesMap: Record<string, string> = {};
      room.players.forEach((p, idx) => {
        if (idx === spyIdx) rolesMap[p.id] = 'المتسلل / المافيا';
        else if (idx === docIdx) rolesMap[p.id] = 'الطبيب الحامي';
        else if (idx === detIdx) rolesMap[p.id] = 'المحقق الذكي';
        else rolesMap[p.id] = 'مواطن بريء';
        p.extra = { alive: true, roleLabel: rolesMap[p.id] };
      });
      room.gameState = {
        mode,
        subPhase: 'discussion',
        spyId: room.players[spyIdx]?.id || '',
        rolesMap,
        votes: {},
        round: 1,
      };
    } else if (mode === 'secret-word') {
      const pair = SECRET_WORD_BANK[Math.floor(Math.random() * SECRET_WORD_BANK.length)];
      const spyIdx = Math.floor(Math.random() * room.players.length);
      const wordMap: Record<string, string> = {};
      room.players.forEach((p, idx) => {
        wordMap[p.id] = idx === spyIdx ? `متخفي (${pair.undercover})` : pair.word;
        p.extra = { alive: true, clue: '' };
      });
      room.gameState = {
        mode,
        word: pair.word,
        location: pair.location,
        undercover: pair.undercover,
        spyId: room.players[spyIdx]?.id || '',
        wordMap,
        clues: [] as Array<{ playerId: string; playerName: string; text: string }>,
        votes: {},
      };
    } else if (mode === 'bulls-cows') {
      const digits = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
      const secret: string[] = [];
      while (secret.length < 4) {
        const pick = digits.splice(Math.floor(Math.random() * digits.length), 1)[0];
        secret.push(pick);
      }
      room.gameState = {
        mode,
        secretCode: secret.join(''),
        attempts: [] as Array<{ playerId: string; playerName: string; guess: string; bulls: number; cows: number }>,
        solved: false,
      };
    } else if (mode === 'wavelength') {
      const pair = WAVELENGTH_PAIRS[Math.floor(Math.random() * WAVELENGTH_PAIRS.length)];
      const leader = room.players[0];
      room.gameState = {
        mode,
        leftLabel: pair.left,
        rightLabel: pair.right,
        targetValue: 15 + Math.floor(Math.random() * 70),
        leaderId: leader?.id || '',
        clueText: '',
        guesses: {} as Record<string, number>,
        revealed: false,
      };
    } else if (mode === 'black-stories') {
      const story = BLACK_STORIES_BANK[Math.floor(Math.random() * BLACK_STORIES_BANK.length)];
      room.gameState = {
        mode,
        title: story.title,
        prompt: story.prompt,
        answer: story.answer,
        revealed: false,
        questions: [] as Array<{ id: string; senderName: string; text: string; tag: string }>,
      };
    } else if (mode === 'drawing') {
      const pair = SECRET_WORD_BANK[Math.floor(Math.random() * SECRET_WORD_BANK.length)];
      const fakeIdx = Math.floor(Math.random() * room.players.length);
      room.gameState = {
        mode,
        topic: pair.word,
        fakeArtistId: room.players[fakeIdx]?.id || '',
        strokes: [] as Array<{ points: Array<{ x: number; y: number }>; color: string; playerId: string }>,
        votes: {},
      };
    } else if (mode === 'liars-dice') {
      const diceMap: Record<string, number[]> = {};
      room.players.forEach((p) => {
        diceMap[p.id] = Array.from({ length: 5 }, () => 1 + Math.floor(Math.random() * 6));
      });
      room.gameState = {
        mode,
        diceMap,
        currentBid: { count: 2, face: 3, bidderId: '', bidderName: 'بداية الجولة' },
        revealedResult: '',
      };
    } else if (mode === 'fibbage') {
      const item = FIBBAGE_BANK[Math.floor(Math.random() * FIBBAGE_BANK.length)];
      room.gameState = {
        mode,
        prompt: item.prompt,
        truth: item.truth,
        lies: {} as Record<string, string>,
        votes: {} as Record<string, string>,
        revealed: false,
      };
    }
  }
}

function endMatch(room: InternalRoom, winnerText: string): void {
  if (room.phase === 'ended') return;
  room.phase = 'ended';
  room.winnerText = winnerText;
  addSystemChat(room, `انتهت الجولة: ${winnerText}`);
  broadcast(room, { type: 'room:state', payload: { room: publicRoomState(room) } });
}

function stepBotsAndRules(room: InternalRoom, dt: number): void {
  if (room.phase !== 'playing') return;
  room.simTime += dt;
  room.matchTimer = Math.max(0, room.matchTimer - dt);

  const gs = room.gameState;

  if (room.gameId === 'zero-g-heist') {
    const artifacts =
      (gs.artifacts as Array<{
        id: string;
        name: string;
        weight: number;
        value: number;
        x: number;
        y: number;
        z: number;
        holderId: string | null;
        extracted: boolean;
        color: string;
      }>) || [];

    if ((gs.alarmTimer as number) > 0) {
      gs.alarmTimer = Math.max(0, (gs.alarmTimer as number) - dt);
      if (gs.alarmTimer === 0) gs.alarmLevel = 0;
    }

    for (const art of artifacts) {
      if (art.extracted) continue;
      if (art.holderId) {
        const holder = room.players.find((p) => p.id === art.holderId);
        if (holder) {
          art.x = holder.x;
          art.y = holder.y + 1.3;
          art.z = holder.z;
          if (holder.z > 12.5 && Math.abs(holder.x) < 4) {
            art.extracted = true;
            art.holderId = null;
            holder.extra = { ...(holder.extra || {}), holdingId: null };
            holder.score += art.value;
            broadcast(room, {
              type: 'game:event',
              payload: { action: 'artifact_extracted', playerId: holder.id, data: { name: art.name, value: art.value } },
            });
          }
        } else {
          art.holderId = null;
        }
      }
    }

    for (const p of room.players) {
      if (!p.isBot) continue;
      const holdingId = p.extra?.holdingId as string | null;
      const targetArt = holdingId
        ? artifacts.find((a) => a.id === holdingId)
        : artifacts.find((a) => !a.extracted && !a.holderId);

      let tx = 0;
      let ty = 3;
      let tz = 13.5;

      if (!holdingId && targetArt) {
        tx = targetArt.x;
        ty = targetArt.y;
        tz = targetArt.z;
        const dist = Math.hypot(tx - p.x, ty - p.y, tz - p.z);
        if (dist < 1.8) {
          targetArt.holderId = p.id;
          p.extra = { ...(p.extra || {}), holdingId: targetArt.id };
        }
      } else if (!holdingId) {
        tx = Math.sin(room.simTime * 0.7 + p.name.length) * 6;
        tz = Math.cos(room.simTime * 0.6 + p.name.length) * 6;
      }

      const dx = tx - p.x;
      const dy = ty - p.y;
      const dz = tz - p.z;
      const len = Math.hypot(dx, dy, dz) || 1;
      const spd = holdingId ? 3.2 : 4.2;
      p.x += (dx / len) * spd * dt;
      p.y += (dy / len) * spd * dt;
      p.z += (dz / len) * spd * dt;
      p.ry = Math.atan2(dx, dz);
    }

    if (artifacts.every((a) => a.extracted) || room.matchTimer <= 0) {
      const sorted = [...room.players].sort((a, b) => b.score - a.score);
      const top = sorted[0];
      endMatch(room, top ? `الفائز: ${top.name} برصيد ${top.score} نقطة!` : 'انتهت السرقة!');
    }
  } else if (room.gameId === 'haunted-maintenance') {
    const stations =
      (gs.stations as Array<{
        id: string;
        label: string;
        x: number;
        z: number;
        progress: number;
        fixed: boolean;
        code: string;
      }>) || [];
    const monster = gs.monster as {
      x: number;
      y: number;
      z: number;
      ry: number;
      state: string;
      targetX: number;
      targetZ: number;
      alertLevel: number;
    };

    for (const p of room.players) {
      if (!p.isBot || p.extra?.caught) continue;
      const distMon = Math.hypot(monster.x - p.x, monster.z - p.z);
      if (distMon < 6.5) {
        const ax = p.x - monster.x;
        const az = p.z - monster.z;
        const l = Math.hypot(ax, az) || 1;
        p.x = Math.max(-15, Math.min(15, p.x + (ax / l) * 4.5 * dt));
        p.z = Math.max(-13, Math.min(13, p.z + (az / l) * 4.5 * dt));
        p.ry = Math.atan2(ax, az);
      } else {
        const unfixed = stations.find((s) => !s.fixed);
        if (unfixed) {
          const dx = unfixed.x - p.x;
          const dz = unfixed.z - p.z;
          const d = Math.hypot(dx, dz);
          if (d > 2.0) {
            p.x += (dx / d) * 3.4 * dt;
            p.z += (dz / d) * 3.4 * dt;
            p.ry = Math.atan2(dx, dz);
          } else {
            unfixed.progress = Math.min(100, unfixed.progress + 12 * dt);
            if (unfixed.progress >= 100 && !unfixed.fixed) {
              unfixed.fixed = true;
              p.score += 150;
              broadcast(room, {
                type: 'game:event',
                payload: { action: 'station_fixed', playerId: p.id, data: { label: unfixed.label } },
              });
            }
          }
        }
      }
    }

    monster.alertLevel = Math.max(0, monster.alertLevel - dt * 15);
    let loudestPlayer: PlayerInfo | null = null;
    let maxNoise = 25;
    for (const p of room.players) {
      if (p.extra?.caught) continue;
      const noise = Number(p.extra?.noise || 0);
      if (noise > maxNoise) {
        maxNoise = noise;
        loudestPlayer = p;
      }
      if (p.extra && noise > 0) {
        p.extra.noise = Math.max(0, noise - dt * 35);
      }
    }

    if (loudestPlayer) {
      monster.state = 'chase';
      monster.targetX = loudestPlayer.x;
      monster.targetZ = loudestPlayer.z;
      monster.alertLevel = 100;
    } else if (Math.hypot(monster.targetX - monster.x, monster.targetZ - monster.z) < 1.5) {
      monster.state = 'patrol';
      const wp = stations[Math.floor(Math.random() * stations.length)];
      monster.targetX = wp ? wp.x * 0.7 : 0;
      monster.targetZ = wp ? wp.z * 0.7 : 0;
    }

    const mdx = monster.targetX - monster.x;
    const mdz = monster.targetZ - monster.z;
    const md = Math.hypot(mdx, mdz) || 1;
    const mSpd = monster.state === 'chase' ? 5.6 : 3.2;
    monster.x += (mdx / md) * mSpd * dt;
    monster.z += (mdz / md) * mSpd * dt;
    monster.ry = Math.atan2(mdx, mdz);

    for (const p of room.players) {
      if (p.extra?.caught) continue;
      if (Math.hypot(p.x - monster.x, p.z - monster.z) < 1.65) {
        p.extra = { ...(p.extra || {}), caught: true };
        broadcast(room, {
          type: 'game:event',
          payload: { action: 'player_caught', playerId: p.id, data: { name: p.name } },
        });
      }
    }

    const allFixed = stations.every((s) => s.fixed);
    const activeHumans = room.players.filter((p) => !p.extra?.caught);
    if (allFixed) {
      endMatch(room, 'نجح فريق الصيانة في إصلاح جميع المحطات والهروب!');
    } else if (activeHumans.length === 0 || room.matchTimer <= 0) {
      endMatch(room, 'أمسك وحش الظل بالعمال قبل إتمام الصيانة!');
    }
  } else if (room.gameId === 'impostor-express') {
    if ((gs.lightsTimer as number) > 0) {
      gs.lightsTimer = Math.max(0, (gs.lightsTimer as number) - dt);
      if (gs.lightsTimer === 0) gs.lightsOut = false;
    }
    if ((gs.lockTimer as number) > 0) {
      gs.lockTimer = Math.max(0, (gs.lockTimer as number) - dt);
      if (gs.lockTimer === 0) gs.lockedCar = -1;
    }

    if (gs.meetingActive) {
      gs.meetingTimer = Math.max(0, (gs.meetingTimer as number) - dt);
      if (gs.meetingTimer === 0) {
        const votes = (gs.votes as Record<string, string>) || {};
        const counts = new Map<string, number>();
        for (const target of Object.values(votes)) {
          if (target && target !== 'skip') {
            counts.set(target, (counts.get(target) || 0) + 1);
          }
        }
        let topId = '';
        let topVotes = 0;
        for (const [id, c] of counts.entries()) {
          if (c > topVotes) {
            topVotes = c;
            topId = id;
          }
        }
        gs.meetingActive = false;
        gs.votes = {};
        if (topId && topVotes > 0) {
          const ejected = room.players.find((p) => p.id === topId);
          if (ejected) {
            ejected.extra = { ...(ejected.extra || {}), alive: false };
            const wasImp = ejected.id === gs.impostorId;
            addSystemChat(
              room,
              `تم طرد ${ejected.name} من القطار (${wasImp ? 'كان هو المتسلل!' : 'كان راكباً بريئاً!'})`
            );
            if (wasImp) {
              endMatch(room, `فاز الركاب! تم كشف المتسلل (${ejected.name})`);
              return;
            }
          }
        } else {
          addSystemChat(room, 'انتهى التصويت دون طرد أي راكب.');
        }
      }
    } else {
      const tasks = (gs.tasks as Array<{ id: string; x: number; z: number; doneBy: string[] }>) || [];
      for (const p of room.players) {
        if (!p.isBot || !p.extra?.alive) continue;
        const tIdx = (p.name.length + Math.floor(room.simTime / 5)) % tasks.length;
        const target = tasks[tIdx];
        if (target) {
          const dx = target.x - p.x;
          const dz = target.z - p.z;
          const d = Math.hypot(dx, dz);
          if (d > 1.2) {
            p.x += (dx / d) * 3.0 * dt;
            p.z += (dz / d) * 3.0 * dt;
            p.ry = Math.atan2(dx, dz);
          } else if (p.id !== gs.impostorId && !target.doneBy.includes(p.id)) {
            target.doneBy.push(p.id);
            gs.tasksCompleted = (gs.tasksCompleted as number) + 1;
            p.score += 100;
          }
        }
      }
    }

    const alivePassengers = room.players.filter((p) => p.extra?.alive && p.id !== gs.impostorId);
    const impAlive = room.players.find((p) => p.id === gs.impostorId)?.extra?.alive;
    const minNeededToWin = room.players.length >= 4 ? 1 : 0;
    if (!impAlive) {
      endMatch(room, 'فاز الركاب! تم طرد المتسلل.');
    } else if (room.players.length >= 2 && alivePassengers.length <= minNeededToWin) {
      const imp = room.players.find((p) => p.id === gs.impostorId);
      endMatch(room, `سيطر المتسلل (${imp?.name || 'المتسلل'}) على القطار!`);
    } else if ((gs.tasksCompleted as number) >= (gs.tasksTotal as number)) {
      endMatch(room, 'أتمّ الركاب جميع مهام القطار ووصلوا بأمان!');
    } else if (room.matchTimer <= 0) {
      endMatch(room, 'وصل القطار للمحطة — تعادل مثير!');
    }
  } else if (room.gameId === 'office-drift') {
    const waypoints = [
      { x: 0, z: -22 },
      { x: 24, z: -22 },
      { x: 24, z: 22 },
      { x: -24, z: 22 },
      { x: -24, z: -22 },
      { x: 0, z: -22 },
    ];
    for (const p of room.players) {
      if (!p.isBot || p.extra?.finished) continue;
      const cp = Number(p.extra?.checkpoint || 0);
      const wp = waypoints[cp % waypoints.length];
      const dx = wp.x - p.x;
      const dz = wp.z - p.z;
      const d = Math.hypot(dx, dz);
      const spd = 12.5 + (p.name.length % 3) * 1.1;
      if (d < 4.5) {
        const nextCp = (cp + 1) % waypoints.length;
        let lap = Number(p.extra?.lap || 1);
        if (nextCp === 0) {
          lap += 1;
          if (lap > 2) {
            p.extra = { ...(p.extra || {}), lap: 2, finished: true };
            const finishedOrder = (gs.finishedOrder as string[]) || [];
            if (!finishedOrder.includes(p.id)) {
              finishedOrder.push(p.id);
              p.score += Math.max(100, 400 - finishedOrder.length * 80);
            }
          } else {
            p.extra = { ...(p.extra || {}), lap, checkpoint: nextCp };
          }
        } else {
          p.extra = { ...(p.extra || {}), checkpoint: nextCp };
        }
      } else {
        p.x += (dx / d) * spd * dt;
        p.z += (dz / d) * spd * dt;
        p.ry = Math.atan2(dx, dz);
        p.score = Math.round((Number(p.extra?.lap || 1) - 1) * 600 + Number(p.extra?.checkpoint || 0) * 100);
      }
    }

    const finishedOrder = (gs.finishedOrder as string[]) || [];
    if (finishedOrder.length >= room.players.length || room.matchTimer <= 0) {
      const winnerId = finishedOrder[0];
      const top =
        room.players.find((p) => p.id === winnerId) || [...room.players].sort((a, b) => b.score - a.score)[0];
      endMatch(room, top ? `بطل السباق: ${top.name}!` : 'انتهى سباق الكراسي!');
    }
  } else if (room.gameId === 'tower-clash') {
    const subTimer = Math.max(0, (gs.subTimer as number) - dt);
    gs.subTimer = subTimer;

    if (gs.subPhase === 'build') {
      for (const p of room.players) {
        if (!p.isBot) continue;
        const left = Number(p.extra?.blocksLeft || 0);
        if (left > 0 && Math.random() < dt * 0.45) {
          const team = p.team || 'B';
          const blocks = (gs.blocks as Array<Record<string, unknown>>) || [];
          const bx = team === 'A' ? -15 - Math.random() * 6 : 15 + Math.random() * 6;
          const bz = (Math.random() - 0.5) * 8;
          const by = 0.75 + Math.floor(Math.random() * 2) * 1.5;
          const mat = Math.random() > 0.5 ? 'stone' : 'wood';
          blocks.push({ id: `b_${makeId(5)}`, team, mat, x: bx, y: by, z: bz, hp: mat === 'stone' ? 60 : 35 });
          p.extra = { ...(p.extra || {}), blocksLeft: left - 1 };
          p.score += 20;
        }
      }

      if (subTimer <= 0) {
        gs.subPhase = 'destroy';
        gs.subTimer = 70;
        addSystemChat(room, 'انتهى وقت البناء! بدأت مرحلة القصف بالمدافع!');
        broadcast(room, { type: 'game:event', payload: { action: 'phase_destroy', playerId: 'system' } });
      }
    } else {
      for (const p of room.players) {
        if (!p.isBot) continue;
        if (Math.random() < dt * 0.35) {
          const targetTeam = p.team === 'A' ? 'B' : 'A';
          const targetX = targetTeam === 'A' ? -18 + (Math.random() - 0.5) * 5 : 18 + (Math.random() - 0.5) * 5;
          const targetZ = (Math.random() - 0.5) * 6;
          applyCannonHit(room, p, targetX, 1.5, targetZ);
        }
      }

      const coreA = gs.coreA as { hp: number };
      const coreB = gs.coreB as { hp: number };
      if (coreA.hp <= 0) {
        endMatch(room, 'فاز الفريق الأزرق (B) بتدمير نواة البرج!');
      } else if (coreB.hp <= 0) {
        endMatch(room, 'فاز الفريق الذهبي (A) بتدمير نواة البرج!');
      } else if (room.matchTimer <= 0) {
        const winner =
          coreA.hp === coreB.hp
            ? 'تعادل الفريقين!'
            : coreA.hp > coreB.hp
              ? 'فاز الفريق الذهبي (A)!'
              : 'فاز الفريق الأزرق (B)!';
        endMatch(room, winner);
      }
    }
  } else if (room.gameId === 'guess-celebrity') {
    const rt = Math.max(0, Number(gs.roundTimer || 0) - dt);
    gs.roundTimer = rt;
    const elapsed = 26 - rt;
    const expectedClues = Math.min(4, 1 + Math.floor(elapsed / 5.5));
    if (expectedClues > Number(gs.cluesRevealed || 1)) {
      gs.cluesRevealed = expectedClues;
    }
    const solvedBy = (gs.solvedBy as string[]) || [];
    // Bots occasionally guess after 2+ clues are visible
    if (expectedClues >= 2) {
      for (const p of room.players) {
        if (!p.isBot || solvedBy.includes(p.id)) continue;
        if (Math.random() < dt * 0.14) {
          solvedBy.push(p.id);
          p.score += Math.max(100, 450 - expectedClues * 75);
          broadcast(room, {
            type: 'game:event',
            payload: { action: 'celebrity_guessed', playerId: p.id, data: { name: p.name } },
          });
        }
      }
    }
    if (rt <= 0) {
      const roundNum = Number(gs.roundNumber || 1);
      const totalRounds = Number(gs.totalRounds || 4);
      if (roundNum >= totalRounds) {
        const sorted = [...room.players].sort((a, b) => b.score - a.score);
        const top = sorted[0];
        endMatch(room, top ? `نجم التحدي: ${top.name} برصيد ${top.score} نقطة!` : 'انتهى تحدي المشاهير!');
      } else {
        const usedIds = (gs.usedIds as string[]) || [];
        room.gameState = pickCelebrityRound(usedIds);
        addSystemChat(room, `بدأت الجولة ${roundNum + 1} من خمن مشهور!`);
      }
    }
  } else if (room.gameId === 'arena-shooter') {
    for (const p of room.players) {
      if (!p.isBot) continue;
      p.x = Math.sin(room.simTime * 0.9 + p.name.length) * 14;
      p.z = Math.cos(room.simTime * 0.8 + p.name.length) * 14;
      p.ry = Math.atan2(-p.x, -p.z);
    }
    if (room.matchTimer <= 0) {
      const sorted = [...room.players].sort((a, b) => b.score - a.score);
      const top = sorted[0];
      endMatch(room, top ? `قناص الساحة الأول: ${top.name} (${top.score} نقطة)!` : 'انتهت معركة الساحة!');
    }
  } else if (room.gameId === 'bumper-royale') {
    const radius = Math.max(6.2, 13.5 - room.simTime * 0.08);
    gs.arenaRadius = radius;
    for (const p of room.players) {
      if (!p.extra?.alive) continue;
      if (p.isBot) {
        // Steer toward center + bump nearest rival
        const target = room.players.find((o) => o.id !== p.id && o.extra?.alive);
        const tx = target ? target.x * 0.7 : 0;
        const tz = target ? target.z * 0.7 : 0;
        const dx = tx - p.x;
        const dz = tz - p.z;
        const d = Math.hypot(dx, dz) || 1;
        p.x += (dx / d) * 4.8 * dt;
        p.z += (dz / d) * 4.8 * dt;
        p.ry = Math.atan2(dx, dz);
      }
      if (Math.hypot(p.x, p.z) > radius + 0.5) {
        p.extra = { ...(p.extra || {}), alive: false };
        broadcast(room, { type: 'game:event', payload: { action: 'bumper_fall', playerId: p.id, data: { name: p.name } } });
      } else {
        p.score += Math.round(15 * dt);
      }
    }
    const alive = room.players.filter((p) => p.extra?.alive);
    const shouldEndSolo = room.players.length === 1 && alive.length === 0;
    const shouldEndMulti = room.players.length > 1 && alive.length <= 1;
    if (shouldEndSolo || shouldEndMulti || room.matchTimer <= 0) {
      const winner = alive[0] || [...room.players].sort((a, b) => b.score - a.score)[0];
      endMatch(room, winner ? `بطل الصدام الملكي: ${winner.name}!` : 'انتهت حلبة الصدام!');
    }
  } else if (room.gameId === 'glass-bridge') {
    const rows = (gs.rows as Array<{ row: number; z: number; safeSide: number; brokenLeft: boolean; brokenRight: boolean; revealedSafe: boolean }>) || [];
    const finishedOrder = (gs.finishedOrder as string[]) || [];
    for (const p of room.players) {
      if (!p.isBot || !p.extra?.alive || p.extra?.finished) continue;
      const spd = 2.6 + (p.name.length % 3) * 0.4;
      const nextRow = rows.find((r) => r.z < p.z - 0.5);
      const targetX = nextRow ? (nextRow.safeSide === 0 ? -1.8 : 1.8) : 0;
      const targetZ = nextRow ? nextRow.z : -17;
      const dx = targetX - p.x;
      const dz = targetZ - p.z;
      const d = Math.hypot(dx, dz) || 1;
      p.x += (dx / d) * spd * dt;
      p.z += (dz / d) * spd * dt;
      p.ry = Math.atan2(dx, dz);
      p.score = Math.max(p.score, Math.round((16 - p.z) * 15));
      if (p.z < -15.5) {
        p.extra = { ...(p.extra || {}), finished: true };
        if (!finishedOrder.includes(p.id)) finishedOrder.push(p.id);
        p.score += 400;
      }
    }
    if (finishedOrder.length >= 1 && finishedOrder.length >= room.players.filter((p) => p.extra?.alive).length) {
      const w = room.players.find((p) => p.id === finishedOrder[0]);
      endMatch(room, w ? `الناجي الأول على الجسر: ${w.name}!` : 'انتهى تحدي الجسر!');
    } else if (room.matchTimer <= 0) {
      const top = [...room.players].sort((a, b) => b.score - a.score)[0];
      endMatch(room, top ? `المتصدر: ${top.name} (${top.score} نقطة)!` : 'انتهى تحدي الجسر!');
    }
  } else if (isClassicGame(room.gameId)) {
    const cMode = String(gs.classicMode || 'xo');
    if (cMode === 'xo' && !gs.roundWinner) {
      const turnIdx = Number(gs.turnIdx || 0) % Math.max(1, Math.min(2, room.players.length));
      const activePlayer = room.players[turnIdx];
      if (activePlayer?.isBot && Math.random() < dt * 1.4) {
        const board = (gs.board as string[]) || [];
        const empty = board.map((v, i) => (v === '' ? i : -1)).filter((i) => i !== -1);
        if (empty.length > 0) {
          const pick = empty[Math.floor(Math.random() * empty.length)];
          applyXoMove(room, activePlayer, pick);
        }
      }
    } else if (cMode === 'connect4' && !gs.roundWinner) {
      const turnIdx = Number(gs.turnIdx || 0) % Math.max(1, Math.min(2, room.players.length));
      const activePlayer = room.players[turnIdx];
      if (activePlayer?.isBot && Math.random() < dt * 1.3) {
        const grid = (gs.grid as number[]) || [];
        const validCols = [0, 1, 2, 3, 4, 5, 6].filter((c) => grid[c] === -1);
        if (validCols.length > 0) {
          const col = validCols[Math.floor(Math.random() * validCols.length)];
          applyConnect4Drop(room, activePlayer, col);
        }
      }
    } else if (cMode === 'rps' && !gs.revealed) {
      const picks = (gs.picks as Record<string, string>) || {};
      const opts = ['rock', 'paper', 'scissors'];
      for (const p of room.players) {
        if (p.isBot && !picks[p.id] && Math.random() < dt * 1.5) {
          picks[p.id] = opts[Math.floor(Math.random() * opts.length)];
        }
      }
      if (Object.keys(picks).length >= room.players.length && room.players.length >= 2) {
        resolveRpsRound(room);
      }
    } else if (cMode === 'memory') {
      if ((gs.flipCooldown as number) > 0) {
        gs.flipCooldown = Math.max(0, (gs.flipCooldown as number) - dt);
        if (gs.flipCooldown === 0) {
          gs.flipped = [];
          gs.turnIdx = (Number(gs.turnIdx || 0) + 1) % Math.max(1, room.players.length);
        }
      } else {
        const turnIdx = Number(gs.turnIdx || 0) % Math.max(1, room.players.length);
        const activePlayer = room.players[turnIdx];
        if (activePlayer?.isBot && Math.random() < dt * 1.4) {
          const deck = (gs.deck as Array<{ idx: number; sym: string; matched: boolean }>) || [];
          const flipped = (gs.flipped as number[]) || [];
          const avail = deck.filter((c) => !c.matched && !flipped.includes(c.idx));
          if (avail.length > 0) {
            const pick = avail[Math.floor(Math.random() * avail.length)];
            applyMemoryFlip(room, activePlayer, pick.idx);
          }
        }
      }
    } else if (cMode === 'math') {
      for (const p of room.players) {
        if (p.isBot && Math.random() < dt * 0.14) {
          applyMathAnswer(room, p, Number(gs.answer || 0));
          break;
        }
      }
    }

    if (room.matchTimer <= 0) {
      const sorted = [...room.players].sort((a, b) => b.score - a.score);
      const top = sorted[0];
      endMatch(room, top ? `انتهى الوقت! الفائز: ${top.name} (${top.score} نقطة)` : 'انتهت اللعبة!');
    }
  } else {
    // Party games countdown
    if (room.matchTimer <= 0) {
      const sorted = [...room.players].sort((a, b) => b.score - a.score);
      const top = sorted[0];
      endMatch(room, top ? `انتهت الجولة! المتصدر: ${top.name} (${top.score} نقطة)` : 'انتهت جولة اللعب!');
    }
  }
}

function applyCannonHit(room: InternalRoom, shooter: PlayerInfo, tx: number, ty: number, tz: number): void {
  const gs = room.gameState;
  const blocks =
    (gs.blocks as Array<{ id: string; team: string; mat: string; x: number; y: number; z: number; hp: number }>) || [];
  const targetTeam = shooter.team === 'A' ? 'B' : 'A';

  let hitBlock = false;
  for (let i = blocks.length - 1; i >= 0; i--) {
    const b = blocks[i];
    if (b.team !== targetTeam) continue;
    const dist = Math.hypot(b.x - tx, b.y - ty, b.z - tz);
    if (dist < 3.0) {
      b.hp -= 35;
      hitBlock = true;
      shooter.score += 30;
      if (b.hp <= 0) {
        blocks.splice(i, 1);
        shooter.score += 40;
      }
    }
  }

  const corePos = targetTeam === 'A' ? { x: -18, z: 0 } : { x: 18, z: 0 };
  const distCore = Math.hypot(corePos.x - tx, corePos.z - tz);
  if (distCore < 3.2 && !hitBlock) {
    const coreKey = targetTeam === 'A' ? 'coreA' : 'coreB';
    const core = gs[coreKey] as { hp: number; maxHp: number };
    core.hp = Math.max(0, core.hp - 22);
    shooter.score += 100;
  }

  broadcast(room, {
    type: 'game:event',
    payload: {
      action: 'cannon_fire',
      playerId: shooter.id,
      data: { fromX: shooter.team === 'A' ? -12 : 12, fromZ: 0, tx, ty, tz, targetTeam },
    },
  });
}

function handleGameAction(room: InternalRoom, player: PlayerInfo, action: string, data?: Record<string, unknown>): void {
  if (room.phase !== 'playing') return;
  const gs = room.gameState;

  if (room.gameId === 'zero-g-heist') {
    const artifacts =
      (gs.artifacts as Array<{
        id: string;
        name: string;
        weight: number;
        value: number;
        x: number;
        y: number;
        z: number;
        holderId: string | null;
        extracted: boolean;
      }>) || [];

    if (action === 'grab_or_drop') {
      const holdingId = player.extra?.holdingId as string | null;
      if (holdingId) {
        const art = artifacts.find((a) => a.id === holdingId);
        if (art) {
          art.holderId = null;
          art.x = player.x + Math.sin(player.ry) * 1.4;
          art.y = player.y;
          art.z = player.z + Math.cos(player.ry) * 1.4;
        }
        player.extra = { ...(player.extra || {}), holdingId: null };
      } else {
        let best: (typeof artifacts)[0] | null = null;
        let bestDist = 3.2;
        for (const art of artifacts) {
          if (art.extracted || art.holderId) continue;
          const d = Math.hypot(art.x - player.x, art.y - player.y, art.z - player.z);
          if (d < bestDist) {
            bestDist = d;
            best = art;
          }
        }
        if (best) {
          best.holderId = player.id;
          player.extra = { ...(player.extra || {}), holdingId: best.id };
          broadcast(room, {
            type: 'game:event',
            payload: { action: 'artifact_grabbed', playerId: player.id, data: { name: best.name } },
          });
        }
      }
    } else if (action === 'laser_trip') {
      gs.alarmLevel = 1;
      gs.alarmTimer = 4;
      const holdingId = player.extra?.holdingId as string | null;
      if (holdingId) {
        const art = artifacts.find((a) => a.id === holdingId);
        if (art) {
          art.holderId = null;
          art.y += 1.8;
        }
        player.extra = { ...(player.extra || {}), holdingId: null };
      }
      broadcast(room, { type: 'game:event', payload: { action: 'laser_alarm', playerId: player.id } });
    }
  } else if (room.gameId === 'haunted-maintenance') {
    const stations =
      (gs.stations as Array<{ id: string; label: string; x: number; z: number; progress: number; fixed: boolean }>) || [];
    if (action === 'repair_tick') {
      for (const st of stations) {
        if (st.fixed) continue;
        if (Math.hypot(st.x - player.x, st.z - player.z) < 3.5) {
          st.progress = Math.min(100, st.progress + 20);
          player.extra = { ...(player.extra || {}), noise: Math.min(100, Number(player.extra?.noise || 0) + 18) };
          if (st.progress >= 100) {
            st.fixed = true;
            player.score += 200;
            broadcast(room, {
              type: 'game:event',
              payload: { action: 'station_fixed', playerId: player.id, data: { label: st.label } },
            });
          }
          break;
        }
      }
    } else if (action === 'emit_noise') {
      const lvl = Number(data?.level || 70);
      player.extra = { ...(player.extra || {}), noise: Math.min(100, Math.max(Number(player.extra?.noise || 0), lvl)) };
      broadcast(room, {
        type: 'game:event',
        payload: { action: 'noise_ripple', playerId: player.id, data: { x: player.x, z: player.z, level: lvl } },
      });
    }
  } else if (room.gameId === 'impostor-express') {
    if (action === 'do_task') {
      const tasks = (gs.tasks as Array<{ id: string; label: string; x: number; z: number; doneBy: string[] }>) || [];
      for (const t of tasks) {
        if (!t.doneBy.includes(player.id) && Math.hypot(t.x - player.x, t.z - player.z) < 3.5) {
          t.doneBy.push(player.id);
          gs.tasksCompleted = (gs.tasksCompleted as number) + 1;
          player.score += 120;
          broadcast(room, {
            type: 'game:event',
            payload: { action: 'task_done', playerId: player.id, data: { label: t.label } },
          });
          break;
        }
      }
    } else if (action === 'sabotage_lights' && player.id === gs.impostorId) {
      gs.lightsOut = true;
      gs.lightsTimer = 10;
      addSystemChat(room, 'تحذير: انقطعت أنوار القطار فجأة!');
    } else if (action === 'eliminate' && player.id === gs.impostorId) {
      const victim = room.players.find(
        (other) => other.id !== player.id && other.extra?.alive && Math.hypot(other.x - player.x, other.z - player.z) < 3.6
      );
      if (victim) {
        victim.extra = { ...(victim.extra || {}), alive: false };
        player.score += 200;
        broadcast(room, {
          type: 'game:event',
          payload: { action: 'player_eliminated', playerId: victim.id, data: { name: victim.name } },
        });
      }
    } else if (action === 'call_meeting' && !gs.meetingActive) {
      gs.meetingActive = true;
      gs.meetingTimer = 20;
      gs.votes = {};
      addSystemChat(room, `دعا ${player.name} لاجتماع تصويت طارئ!`);
    } else if (action === 'cast_vote' && gs.meetingActive) {
      const targetId = String(data?.targetId || 'skip');
      const votes = (gs.votes as Record<string, string>) || {};
      votes[player.id] = targetId;
      gs.votes = votes;
    }
  } else if (room.gameId === 'office-drift') {
    if (action === 'lap_finish') {
      const finishedOrder = (gs.finishedOrder as string[]) || [];
      if (!finishedOrder.includes(player.id)) {
        finishedOrder.push(player.id);
        player.extra = { ...(player.extra || {}), finished: true };
        player.score += Math.max(150, 500 - finishedOrder.length * 90);
        broadcast(room, {
          type: 'game:event',
          payload: { action: 'racer_finished', playerId: player.id, data: { place: finishedOrder.length } },
        });
      }
    } else if (action === 'use_grapple') {
      broadcast(room, {
        type: 'game:event',
        payload: { action: 'grapple_pulse', playerId: player.id, data: { x: player.x, z: player.z } },
      });
    }
  } else if (room.gameId === 'tower-clash') {
    if (action === 'place_block' && gs.subPhase === 'build') {
      const left = Number(player.extra?.blocksLeft || 0);
      if (left <= 0) return;
      const mat = String(data?.mat || 'wood');
      const x = Number(data?.x || 0);
      const y = Number(data?.y || 0.75);
      const z = Number(data?.z || 0);
      const team = player.team || 'A';
      if ((team === 'A' && x > -8) || (team === 'B' && x < 8)) return;
      const blocks = (gs.blocks as Array<Record<string, unknown>>) || [];
      const hp = mat === 'steel' ? 90 : mat === 'stone' ? 60 : 35;
      blocks.push({ id: `b_${makeId(6)}`, team, mat, x, y, z, hp });
      player.extra = { ...(player.extra || {}), blocksLeft: left - 1 };
      player.score += 25;
    } else if (action === 'fire_cannon' && gs.subPhase === 'destroy') {
      const tx = Number(data?.tx || 0);
      const ty = Number(data?.ty || 1.5);
      const tz = Number(data?.tz || 0);
      applyCannonHit(room, player, tx, ty, tz);
    }
  } else if (room.gameId === 'guess-celebrity') {
    if (action === 'guess_celebrity') {
      const solvedBy = (gs.solvedBy as string[]) || [];
      if (solvedBy.includes(player.id)) return;
      const answer = String(data?.guess || '').trim().toLowerCase();
      const targetName = String(gs.celebrityName || '').toLowerCase();
      const aliases = ((gs.aliases as string[]) || []).map((a) => a.toLowerCase());
      const correct = answer === targetName || aliases.some((a) => answer.includes(a) || a.includes(answer) && answer.length >= 3);
      if (correct) {
        solvedBy.push(player.id);
        gs.solvedBy = solvedBy;
        gs.revealAnswer = true;
        const pts = Math.max(150, 500 - Number(gs.cluesRevealed || 1) * 75);
        player.score += pts;
        addSystemChat(room, `أحسنت يا ${player.name}! خمنت المشهور (${gs.celebrityName}) وكسبت ${pts} نقطة!`);
        broadcast(room, {
          type: 'game:event',
          payload: { action: 'celebrity_guessed', playerId: player.id, data: { name: player.name, celebrity: gs.celebrityName } },
        });
      } else {
        broadcast(room, {
          type: 'game:event',
          payload: { action: 'celebrity_wrong', playerId: player.id },
        });
      }
    } else if (action === 'reveal_clue') {
      gs.cluesRevealed = Math.min(4, Number(gs.cluesRevealed || 1) + 1);
    } else if (action === 'next_celebrity' && player.id === room.hostId) {
      const roundNum = Number(gs.roundNumber || 1);
      const totalRounds = Number(gs.totalRounds || 4);
      if (roundNum >= totalRounds) {
        const sorted = [...room.players].sort((a, b) => b.score - a.score);
        const top = sorted[0];
        endMatch(room, top ? `نجم التحدي: ${top.name} برصيد ${top.score} نقطة!` : 'انتهى تحدي المشاهير!');
      } else {
        const usedIds = (gs.usedIds as string[]) || [];
        room.gameState = pickCelebrityRound(usedIds);
      }
    }
  } else if (room.gameId === 'arena-shooter') {
    if (action === 'score_kill') {
      const pts = Number(data?.pts || 100);
      player.score += pts;
      gs.targetsEliminated = Number(gs.targetsEliminated || 0) + 1;
      if (Number(gs.targetsEliminated) % 5 === 0) {
        gs.wave = Number(gs.wave || 1) + 1;
      }
    } else if (action === 'player_respawn') {
      player.extra = { ...(player.extra || {}), hp: 100 };
    }
  } else if (room.gameId === 'bumper-royale') {
    if (action === 'bumper_dash') {
      broadcast(room, { type: 'game:event', payload: { action: 'bumper_dash', playerId: player.id } });
    } else if (action === 'bumper_fall') {
      player.extra = { ...(player.extra || {}), alive: false };
    }
  } else if (room.gameId === 'glass-bridge') {
    if (action === 'step_glass') {
      const rowIdx = Number(data?.row || 0);
      const side = Number(data?.side || 0); // 0 left, 1 right
      const rows = (gs.rows as Array<{ row: number; safeSide: number; brokenLeft: boolean; brokenRight: boolean; revealedSafe: boolean }>) || [];
      const row = rows.find((r) => r.row === rowIdx);
      if (row) {
        if (side === row.safeSide) {
          row.revealedSafe = true;
          player.score = Math.max(player.score, (rowIdx + 1) * 50);
        } else {
          if (side === 0) row.brokenLeft = true;
          else row.brokenRight = true;
          broadcast(room, { type: 'game:event', payload: { action: 'glass_shatter', playerId: player.id, data: { row: rowIdx, side } } });
        }
      }
    } else if (action === 'bridge_finish') {
      const finishedOrder = (gs.finishedOrder as string[]) || [];
      if (!finishedOrder.includes(player.id)) {
        finishedOrder.push(player.id);
        player.extra = { ...(player.extra || {}), finished: true };
        player.score += 500;
        endMatch(room, `وصل ${player.name} أولاً إلى نهاية الجسر الزجاجي!`);
      }
    }
  } else {
    // Party Games Actions
    const mode = String(gs.mode || 'roles');
    if (mode === 'roles') {
      if (action === 'cast_vote') {
        const targetId = String(data?.targetId || 'skip');
        const votes = (gs.votes as Record<string, string>) || {};
        votes[player.id] = targetId;
        gs.votes = votes;
      } else if (action === 'resolve_votes' && player.id === room.hostId) {
        const votes = (gs.votes as Record<string, string>) || {};
        const counts = new Map<string, number>();
        for (const t of Object.values(votes)) {
          if (t !== 'skip') counts.set(t, (counts.get(t) || 0) + 1);
        }
        let topId = '';
        let topCount = 0;
        for (const [id, c] of counts.entries()) {
          if (c > topCount) {
            topCount = c;
            topId = id;
          }
        }
        if (topId) {
          const target = room.players.find((p) => p.id === topId);
          if (target) {
            target.extra = { ...(target.extra || {}), alive: false };
            const wasSpy = target.id === gs.spyId;
            if (wasSpy) {
              room.players.forEach((p) => {
                if (p.id !== gs.spyId) p.score += 200;
              });
              endMatch(room, `انكشف المتسلل (${target.name})! فاز الفريق!`);
              return;
            }
            addSystemChat(room, `تم إقصاء ${target.name} ولم يكن هو المتسلل!`);
          }
        }
        gs.votes = {};
        gs.round = Number(gs.round || 1) + 1;
      }
    } else if (mode === 'secret-word') {
      if (action === 'submit_clue') {
        const text = String(data?.text || '').trim().slice(0, 40);
        if (!text) return;
        const clues = (gs.clues as Array<{ playerId: string; playerName: string; text: string }>) || [];
        clues.push({ playerId: player.id, playerName: player.name, text });
        gs.clues = clues;
        player.score += 30;
      } else if (action === 'cast_vote') {
        const targetId = String(data?.targetId || '');
        const votes = (gs.votes as Record<string, string>) || {};
        votes[player.id] = targetId;
        gs.votes = votes;
        if (targetId === gs.spyId) {
          player.score += 150;
          endMatch(room, `كشف ${player.name} المتخفي! الكلمة كانت (${gs.word})`);
        }
      }
    } else if (mode === 'bulls-cows') {
      if (action === 'guess_code') {
        const guess = String(data?.guess || '').trim().slice(0, 4);
        const secret = String(gs.secretCode || '1234');
        if (!/^\d{4}$/.test(guess)) return;
        let bulls = 0;
        let cows = 0;
        for (let i = 0; i < 4; i++) {
          if (guess[i] === secret[i]) bulls++;
          else if (secret.includes(guess[i])) cows++;
        }
        const attempts =
          (gs.attempts as Array<{ playerId: string; playerName: string; guess: string; bulls: number; cows: number }>) || [];
        attempts.unshift({ playerId: player.id, playerName: player.name, guess, bulls, cows });
        gs.attempts = attempts.slice(0, 20);
        if (bulls === 4) {
          player.score += 300;
          gs.solved = true;
          endMatch(room, `فكّ ${player.name} الشفرة (${secret}) وفاز بالجولة!`);
        } else {
          player.score += bulls * 25 + cows * 10;
        }
      }
    } else if (mode === 'wavelength') {
      if (action === 'set_clue' && player.id === gs.leaderId) {
        gs.clueText = String(data?.clue || '').trim().slice(0, 60);
      } else if (action === 'guess_dial') {
        const val = Math.max(0, Math.min(100, Number(data?.value || 50)));
        const guesses = (gs.guesses as Record<string, number>) || {};
        guesses[player.id] = val;
        gs.guesses = guesses;
      } else if (action === 'reveal_dial' && player.id === room.hostId) {
        gs.revealed = true;
        const target = Number(gs.targetValue || 50);
        const guesses = (gs.guesses as Record<string, number>) || {};
        for (const p of room.players) {
          const g = guesses[p.id];
          if (g !== undefined) {
            const diff = Math.abs(target - g);
            p.score += Math.max(0, Math.round(200 - diff * 4));
          }
        }
      }
    } else if (mode === 'black-stories') {
      if (action === 'ask_story_q') {
        const text = String(data?.text || '').trim().slice(0, 100);
        if (!text) return;
        const questions = (gs.questions as Array<{ id: string; senderName: string; text: string; tag: string }>) || [];
        questions.unshift({ id: makeId(5), senderName: player.name, text, tag: 'قيد المراجعة' });
        gs.questions = questions.slice(0, 20);
      } else if (action === 'tag_story_q' && player.id === room.hostId) {
        const qId = String(data?.qId || '');
        const tag = String(data?.tag || 'نعم');
        const questions = (gs.questions as Array<{ id: string; tag: string }>) || [];
        const found = questions.find((q) => q.id === qId);
        if (found) found.tag = tag;
      } else if (action === 'reveal_story' && player.id === room.hostId) {
        gs.revealed = true;
      }
    } else if (mode === 'drawing') {
      if (action === 'draw_stroke') {
        const stroke = data?.stroke as { points: Array<{ x: number; y: number }>; color: string } | undefined;
        if (stroke && Array.isArray(stroke.points)) {
          const strokes = (gs.strokes as Array<Record<string, unknown>>) || [];
          strokes.push({ ...stroke, playerId: player.id });
          if (strokes.length > 150) strokes.shift();
          gs.strokes = strokes;
        }
      } else if (action === 'clear_canvas') {
        gs.strokes = [];
      } else if (action === 'cast_vote') {
        const targetId = String(data?.targetId || '');
        const votes = (gs.votes as Record<string, string>) || {};
        votes[player.id] = targetId;
        gs.votes = votes;
        if (targetId === gs.fakeArtistId) {
          player.score += 180;
          endMatch(room, `تم كشف الفنان المزيف! الموضوع كان (${gs.topic})`);
        }
      }
    } else if (mode === 'liars-dice') {
      if (action === 'place_bid') {
        const count = Math.max(1, Math.min(40, Number(data?.count || 2)));
        const face = Math.max(1, Math.min(6, Number(data?.face || 3)));
        gs.currentBid = { count, face, bidderId: player.id, bidderName: player.name };
        gs.revealedResult = '';
      } else if (action === 'call_liar') {
        const bid = gs.currentBid as { count: number; face: number; bidderId: string; bidderName: string };
        const diceMap = (gs.diceMap as Record<string, number[]>) || {};
        let totalMatching = 0;
        for (const arr of Object.values(diceMap)) {
          for (const d of arr) {
            if (d === bid.face) totalMatching++;
          }
        }
        const bidderWon = totalMatching >= bid.count;
        if (bidderWon) {
          const bidder = room.players.find((p) => p.id === bid.bidderId);
          if (bidder) bidder.score += 150;
          gs.revealedResult = `المزايدة كانت صادقة! وُجد ${totalMatching} من الرقم ${bid.face}.`;
        } else {
          player.score += 180;
          gs.revealedResult = `أحسنت! كشفت الكذبة — لم يوجد سوى ${totalMatching} من الرقم ${bid.face}.`;
        }
        // Re-roll dice for next round
        room.players.forEach((p) => {
          diceMap[p.id] = Array.from({ length: 5 }, () => 1 + Math.floor(Math.random() * 6));
        });
      }
    } else if (mode === 'fibbage') {
      if (action === 'submit_lie') {
        const lie = String(data?.lie || '').trim().slice(0, 80);
        if (!lie) return;
        const lies = (gs.lies as Record<string, string>) || {};
        lies[player.id] = lie;
        gs.lies = lies;
      } else if (action === 'vote_answer') {
        const choice = String(data?.choice || '');
        const votes = (gs.votes as Record<string, string>) || {};
        votes[player.id] = choice;
        gs.votes = votes;
      } else if (action === 'reveal_fibbage' && player.id === room.hostId) {
        gs.revealed = true;
        const votes = (gs.votes as Record<string, string>) || {};
        for (const [voterId, choice] of Object.entries(votes)) {
          if (choice === 'TRUTH') {
            const p = room.players.find((pl) => pl.id === voterId);
            if (p) p.score += 200;
          } else {
            const author = room.players.find((pl) => pl.id === choice);
            if (author && author.id !== voterId) author.score += 120;
          }
        }
      }
    } else if (isClassicGame(room.gameId)) {
      const cMode = String(gs.classicMode || 'xo');
      if (cMode === 'xo') {
        if (action === 'xo_move') {
          applyXoMove(room, player, Number(data?.index ?? -1));
        } else if (action === 'classic_next_round') {
          gs.board = Array(9).fill('');
          gs.winLine = [];
          gs.roundWinner = '';
          gs.round = Number(gs.round || 1) + 1;
          gs.turnIdx = (Number(gs.round) - 1) % Math.max(1, Math.min(2, room.players.length));
        }
      } else if (cMode === 'connect4') {
        if (action === 'c4_drop') {
          applyConnect4Drop(room, player, Number(data?.col ?? -1));
        } else if (action === 'classic_next_round') {
          gs.grid = Array(42).fill(-1);
          gs.roundWinner = '';
          gs.round = Number(gs.round || 1) + 1;
          gs.turnIdx = (Number(gs.round) - 1) % Math.max(1, Math.min(2, room.players.length));
        }
      } else if (cMode === 'rps') {
        if (action === 'rps_pick' && !gs.revealed) {
          const picks = (gs.picks as Record<string, string>) || {};
          picks[player.id] = String(data?.pick || 'rock');
          gs.picks = picks;
          if (Object.keys(picks).length >= room.players.length) {
            resolveRpsRound(room);
          }
        } else if (action === 'classic_next_round') {
          gs.picks = {};
          gs.revealed = false;
          gs.roundSummary = '';
          gs.round = Number(gs.round || 1) + 1;
        }
      } else if (cMode === 'autobees') {
        if (action === 'autobees_submit' && !gs.revealed) {
          const subs =
            (gs.submissions as Record<string, { name: string; animal: string; plant: string; object: string; country: string }>) || {};
          const entry = {
            name: String(data?.name || '').trim().slice(0, 24),
            animal: String(data?.animal || '').trim().slice(0, 24),
            plant: String(data?.plant || '').trim().slice(0, 24),
            object: String(data?.object || '').trim().slice(0, 24),
            country: String(data?.country || '').trim().slice(0, 24),
          };
          subs[player.id] = entry;
          gs.submissions = subs;
          const letter = String(gs.letter || 'أ').replace('ـ', '');
          let pts = 0;
          Object.values(entry).forEach((v) => {
            if (v && (v.startsWith(letter) || (letter === 'أ' && (v.startsWith('ا') || v.startsWith('إ') || v.startsWith('آ'))))) {
              pts += 20;
            } else if (v.length >= 2) {
              pts += 5;
            }
          });
          player.score += pts;
          if (Object.keys(subs).length >= room.players.filter((p) => !p.isBot).length) {
            gs.revealed = true;
          }
        } else if (action === 'classic_next_round') {
          gs.letter = AUTOBEES_LETTERS[Math.floor(Math.random() * AUTOBEES_LETTERS.length)];
          gs.submissions = {};
          gs.revealed = false;
          gs.round = Number(gs.round || 1) + 1;
        }
      } else if (cMode === 'memory') {
        if (action === 'memory_flip') {
          applyMemoryFlip(room, player, Number(data?.idx ?? -1));
        }
      } else if (cMode === 'math') {
        if (action === 'math_answer') {
          applyMathAnswer(room, player, Number(data?.choice ?? NaN));
        }
      }
    }
  }
}

function applyXoMove(room: InternalRoom, player: PlayerInfo, idx: number): void {
  const gs = room.gameState;
  if (gs.roundWinner) return;
  const maxActive = Math.min(2, room.players.length);
  const pIdx = room.players.indexOf(player);
  const turnIdx = Number(gs.turnIdx || 0) % maxActive;
  if (maxActive >= 2 && pIdx !== turnIdx) return;
  const board = (gs.board as string[]) || [];
  if (idx < 0 || idx > 8 || board[idx] !== '') return;

  const mark = turnIdx === 0 ? 'X' : 'O';
  board[idx] = mark;
  const lines = [
    [0, 1, 2],
    [3, 4, 5],
    [6, 7, 8],
    [0, 3, 6],
    [1, 4, 7],
    [2, 5, 8],
    [0, 4, 8],
    [2, 4, 6],
  ];
  for (const line of lines) {
    const [a, b, c] = line;
    if (board[a] && board[a] === board[b] && board[a] === board[c]) {
      gs.winLine = line;
      gs.roundWinner = `فاز ${player.name} (${mark}) بهذه الجولة!`;
      player.score += 100;
      broadcast(room, { type: 'game:event', payload: { action: 'xo_win', playerId: player.id } });
      return;
    }
  }
  if (board.every((cell) => cell !== '')) {
    gs.roundWinner = 'تعادل! اضغط جولة جديدة للمواصلة.';
    return;
  }
  gs.turnIdx = maxActive >= 2 ? (turnIdx + 1) % 2 : 0;
}

function applyConnect4Drop(room: InternalRoom, player: PlayerInfo, col: number): void {
  const gs = room.gameState;
  if (gs.roundWinner || col < 0 || col > 6) return;
  const maxActive = Math.min(2, room.players.length);
  const pIdx = room.players.indexOf(player);
  const turnIdx = Number(gs.turnIdx || 0) % maxActive;
  if (maxActive >= 2 && pIdx !== turnIdx) return;

  const grid = (gs.grid as number[]) || [];
  let rowPlaced = -1;
  for (let r = 5; r >= 0; r--) {
    if (grid[r * 7 + col] === -1) {
      grid[r * 7 + col] = turnIdx;
      rowPlaced = r;
      break;
    }
  }
  if (rowPlaced === -1) return;

  const dirs = [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, -1],
  ];
  for (const [dr, dc] of dirs) {
    let count = 1;
    for (const sign of [1, -1]) {
      let nr = rowPlaced + dr * sign;
      let nc = col + dc * sign;
      while (nr >= 0 && nr < 6 && nc >= 0 && nc < 7 && grid[nr * 7 + nc] === turnIdx) {
        count++;
        nr += dr * sign;
        nc += dc * sign;
      }
    }
    if (count >= 4) {
      gs.roundWinner = `أحسنت يا ${player.name}! 4 في صف!`;
      player.score += 150;
      broadcast(room, { type: 'game:event', payload: { action: 'c4_win', playerId: player.id } });
      return;
    }
  }
  if (grid.every((v) => v !== -1)) {
    gs.roundWinner = 'امتلأت الشبكة بالتعادل!';
    return;
  }
  gs.turnIdx = maxActive >= 2 ? (turnIdx + 1) % 2 : 0;
}

function resolveRpsRound(room: InternalRoom): void {
  const gs = room.gameState;
  const picks = (gs.picks as Record<string, string>) || {};
  gs.revealed = true;
  const beats: Record<string, string> = { rock: 'scissors', paper: 'rock', scissors: 'paper' };
  const winners: string[] = [];
  for (const p of room.players) {
    const mine = picks[p.id];
    if (!mine) continue;
    let pts = 0;
    for (const o of room.players) {
      if (o.id === p.id) continue;
      if (beats[mine] === picks[o.id]) pts += 50;
    }
    if (pts > 0) {
      p.score += pts;
      winners.push(p.name);
    }
  }
  gs.roundSummary = winners.length > 0 ? `الفائزون في هذه الجولة: ${winners.join(' · ')}` : 'تعادل في هذه الجولة!';
}

function applyMemoryFlip(room: InternalRoom, player: PlayerInfo, idx: number): void {
  const gs = room.gameState;
  if ((gs.flipCooldown as number) > 0) return;
  const turnIdx = Number(gs.turnIdx || 0) % Math.max(1, room.players.length);
  if (room.players.indexOf(player) !== turnIdx) return;

  const deck = (gs.deck as Array<{ idx: number; sym: string; matched: boolean }>) || [];
  const flipped = (gs.flipped as number[]) || [];
  const card = deck[idx];
  if (!card || card.matched || flipped.includes(idx)) return;

  flipped.push(idx);
  gs.flipped = flipped;
  if (flipped.length === 2) {
    const c1 = deck[flipped[0]];
    const c2 = deck[flipped[1]];
    if (c1 && c2 && c1.sym === c2.sym) {
      c1.matched = true;
      c2.matched = true;
      player.score += 100;
      gs.flipped = [];
      if (deck.every((c) => c.matched)) {
        const sorted = [...room.players].sort((a, b) => b.score - a.score);
        endMatch(room, `اكتملت البطاقات! البطل: ${sorted[0]?.name || player.name}`);
      }
    } else {
      gs.flipCooldown = 0.9;
    }
  }
}

function applyMathAnswer(room: InternalRoom, player: PlayerInfo, choice: number): void {
  const gs = room.gameState;
  const ans = Number(gs.answer || 0);
  if (choice === ans) {
    player.score += 60;
    gs.lastSolver = `${player.name} أجاب أولاً!`;
    gs.qIndex = Number(gs.qIndex || 1) + 1;
    const a = 4 + Math.floor(Math.random() * 22);
    const b = 3 + Math.floor(Math.random() * 16);
    const op = Math.random() > 0.35 ? '+' : '×';
    const nextAns = op === '+' ? a + b : a * Math.min(9, b);
    const opts = Array.from(new Set([nextAns, nextAns + 3, Math.max(1, nextAns - 2), nextAns + 7])).sort(() => Math.random() - 0.5);
    gs.question = `${a} ${op} ${op === '×' ? Math.min(9, b) : b} = ؟`;
    gs.answer = nextAns;
    gs.options = opts;
    broadcast(room, { type: 'game:event', payload: { action: 'math_correct', playerId: player.id } });
  } else {
    player.score = Math.max(0, player.score - 10);
  }
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json());

  app.get('/api/rooms', (_req, res) => {
    const list: PublicRoomSummary[] = [];
    for (const room of rooms.values()) {
      const meta = getGameMeta(room.gameId);
      const host = room.players.find((p) => p.id === room.hostId);
      list.push({
        code: room.code,
        gameId: room.gameId,
        gameKind: room.gameKind,
        phase: room.phase,
        humanCount: room.players.filter((p) => !p.isBot).length,
        totalCount: room.players.length,
        maxPlayers: meta.maxPlayers,
        hostName: host?.name || 'مضيف',
      });
    }
    res.json({ rooms: list });
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    ws.on('message', (raw) => {
      let msg: ClientWsMessage;
      try {
        msg = JSON.parse(String(raw)) as ClientWsMessage;
      } catch {
        return;
      }

      if (msg.type === 'room:create') {
        const code = makeId(6);
        const playerId = `p_${makeId(6)}`;
        const name = sanitizeName(msg.payload.playerName);
        const gameId: GameId = msg.payload.gameId || 'zero-g-heist';
        const gameKind = resolveGameKind(gameId);
        const meta = getGameMeta(gameId);

        const hostPlayer: PlayerInfo = {
          id: playerId,
          name,
          color: PLAYER_COLORS[0],
          isHost: true,
          isBot: false,
          ready: true,
          score: 0,
          x: 0,
          y: 0,
          z: 0,
          ry: 0,
          extra: {},
        };

        const room: InternalRoom = {
          code,
          gameId,
          gameKind,
          hostId: playerId,
          phase: 'lobby',
          players: [hostPlayer],
          chat: [],
          fillWithBots: Boolean(msg.payload.fillWithBots),
          matchTimer: meta.durationSec,
          maxTimer: meta.durationSec,
          gameState: {},
          sockets: new Map([[playerId, ws]]),
          lastTickAt: Date.now(),
          simTime: 0,
        };

        syncBotSlots(room);
        rooms.set(code, room);
        socketToPlayer.set(ws, { roomCode: code, playerId });
        addSystemChat(room, `أنشأ ${name} الغرفة (${code}) — ${meta.titleAr}`);
        sendTo(ws, { type: 'room:joined', payload: { playerId, room: publicRoomState(room) } });
        return;
      }

      if (msg.type === 'room:join') {
        const code = String(msg.payload.code || '').trim().toUpperCase();
        const room = rooms.get(code);
        if (!room) {
          sendTo(ws, { type: 'room:error', payload: { message: 'لم يتم العثور على الغرفة. تأكد من الكود.' } });
          return;
        }
        const meta = getGameMeta(room.gameId);
        const humans = room.players.filter((p) => !p.isBot);
        if (humans.length >= meta.maxPlayers) {
          sendTo(ws, { type: 'room:error', payload: { message: 'الغرفة ممتلئة باللاعبين.' } });
          return;
        }

        const playerId = `p_${makeId(6)}`;
        const name = sanitizeName(msg.payload.playerName);
        const usedColors = new Set(room.players.filter((p) => !p.isBot).map((p) => p.color));
        const color =
          PLAYER_COLORS.find((c) => !usedColors.has(c)) || PLAYER_COLORS[humans.length % PLAYER_COLORS.length];

        const player: PlayerInfo = {
          id: playerId,
          name,
          color,
          isHost: false,
          isBot: false,
          ready: true,
          score: 0,
          x: 0,
          y: 0,
          z: 0,
          ry: 0,
          extra: {},
        };

        room.players.push(player);
        room.sockets.set(playerId, ws);
        socketToPlayer.set(ws, { roomCode: code, playerId });
        syncBotSlots(room);
        addSystemChat(room, `انضم ${name} إلى الغرفة!`);
        sendTo(ws, { type: 'room:joined', payload: { playerId, room: publicRoomState(room) } });
        broadcast(room, { type: 'room:state', payload: { room: publicRoomState(room) } });
        return;
      }

      const binding = socketToPlayer.get(ws);
      if (!binding) return;
      const room = rooms.get(binding.roomCode);
      if (!room) return;
      const player = room.players.find((p) => p.id === binding.playerId);
      if (!player) return;

      if (msg.type === 'room:leave') {
        handleDisconnect(ws);
      } else if (msg.type === 'room:ready') {
        player.ready = Boolean(msg.payload.ready);
        broadcast(room, { type: 'room:state', payload: { room: publicRoomState(room) } });
      } else if (msg.type === 'room:change_game' && player.id === room.hostId && room.phase === 'lobby') {
        room.gameId = msg.payload.gameId;
        room.gameKind = resolveGameKind(room.gameId);
        const meta = getGameMeta(room.gameId);
        room.maxTimer = meta.durationSec;
        room.matchTimer = meta.durationSec;
        syncBotSlots(room);
        addSystemChat(room, `تم تغيير اللعبة إلى: ${meta.titleAr}`);
        broadcast(room, { type: 'room:state', payload: { room: publicRoomState(room) } });
      } else if (msg.type === 'room:toggle_bots' && player.id === room.hostId && room.phase === 'lobby') {
        room.fillWithBots = Boolean(msg.payload.fillWithBots);
        syncBotSlots(room);
        broadcast(room, { type: 'room:state', payload: { room: publicRoomState(room) } });
      } else if (msg.type === 'room:start' && player.id === room.hostId) {
        initGameStateForMatch(room);
        room.phase = 'playing';
        room.lastTickAt = Date.now();
        addSystemChat(room, 'بدأت المباراة! حظاً موفقاً للجميع.');
        broadcast(room, { type: 'room:state', payload: { room: publicRoomState(room) } });
      } else if (msg.type === 'room:rematch' && player.id === room.hostId) {
        room.phase = 'lobby';
        syncBotSlots(room);
        broadcast(room, { type: 'room:state', payload: { room: publicRoomState(room) } });
      } else if (msg.type === 'chat:send') {
        const text = String(msg.payload.text || '').trim().slice(0, 160);
        if (!text) return;
        const message: ChatMessage = {
          id: makeId(8),
          senderId: player.id,
          senderName: player.name,
          senderColor: player.color,
          text,
          timestamp: Date.now(),
        };
        room.chat.push(message);
        if (room.chat.length > 50) room.chat.shift();
        broadcast(room, { type: 'chat:message', payload: { message } });
      } else if (msg.type === 'voice:state') {
        player.extra = {
          ...(player.extra || {}),
          micOn: Boolean(msg.payload.micOn),
          voiceEffect: msg.payload.effect || 'normal',
        };
        broadcast(room, { type: 'room:state', payload: { room: publicRoomState(room) } });
      } else if (msg.type === 'rtc:signal') {
        const targetWs = room.sockets.get(msg.payload.toPlayerId);
        if (targetWs) {
          sendTo(targetWs, {
            type: 'rtc:signal',
            payload: {
              fromPlayerId: player.id,
              signalType: msg.payload.signalType,
              data: msg.payload.data,
            },
          });
        }
      } else if (msg.type === 'player:move' && room.phase === 'playing') {
        player.x = msg.payload.x;
        player.y = msg.payload.y;
        player.z = msg.payload.z;
        player.ry = msg.payload.ry;
        if (msg.payload.vx !== undefined) player.vx = msg.payload.vx;
        if (msg.payload.vy !== undefined) player.vy = msg.payload.vy;
        if (msg.payload.vz !== undefined) player.vz = msg.payload.vz;
        if (msg.payload.extra) {
          player.extra = { ...(player.extra || {}), ...msg.payload.extra };
        }
      } else if (msg.type === 'game:action') {
        handleGameAction(room, player, msg.payload.action, msg.payload.data);
      }
    });

    ws.on('close', () => handleDisconnect(ws));
  });

  function handleDisconnect(ws: WebSocket): void {
    const binding = socketToPlayer.get(ws);
    if (!binding) return;
    socketToPlayer.delete(ws);

    const room = rooms.get(binding.roomCode);
    if (!room) return;
    const leaving = room.players.find((p) => p.id === binding.playerId);
    room.sockets.delete(binding.playerId);
    room.players = room.players.filter((p) => p.id !== binding.playerId);

    const remainingHumans = room.players.filter((p) => !p.isBot);
    if (remainingHumans.length === 0) {
      rooms.delete(room.code);
      return;
    }

    if (room.hostId === binding.playerId) {
      room.hostId = remainingHumans[0].id;
      remainingHumans[0].isHost = true;
    }
    if (leaving) {
      addSystemChat(room, `غادر ${leaving.name} الغرفة.`);
    }
    syncBotSlots(room);
    broadcast(room, { type: 'room:state', payload: { room: publicRoomState(room) } });
  }

  setInterval(() => {
    const now = Date.now();
    for (const room of rooms.values()) {
      if (room.phase !== 'playing') continue;
      const dt = Math.min(0.1, (now - room.lastTickAt) / 1000);
      room.lastTickAt = now;
      stepBotsAndRules(room, dt);
      if (room.phase === 'playing') {
        broadcast(room, {
          type: 'room:players_tick',
          payload: {
            players: room.players.map((p) => ({
              id: p.id,
              x: p.x,
              y: p.y,
              z: p.z,
              ry: p.ry,
              vx: p.vx,
              vy: p.vy,
              vz: p.vz,
              score: p.score,
              team: p.team,
              extra: p.extra,
            })),
            matchTimer: room.matchTimer,
            gameState: room.gameState,
          },
        });
      }
    }
  }, 50);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Maidan 3D multiplayer server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
