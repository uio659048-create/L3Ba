import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Check,
  Copy,
  Gamepad2,
  Headphones,
  HeadphoneOff,
  HelpCircle,
  LogOut,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  Play,
  RotateCcw,
  Send,
  Sliders,
  Trophy,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { GameId, RoomState, VoiceEffectId } from '../shared/types.ts';
import { GAMES_CATALOG, getGameById } from '../shared/gamesCatalog.ts';
import { PARTY_GAMES_CATALOG, getPartyGameById } from '../shared/partyGamesCatalog.ts';
import { CLASSIC_GAMES_CATALOG, getClassicGameById } from '../shared/classicGamesCatalog.ts';
import type { RtcSignalPayload } from '../hooks/useMultiplayer.ts';
import { VOICE_EFFECTS, useVoiceChat } from '../hooks/useVoiceChat.ts';
import { soundFx } from '../utils/soundFx.ts';
import { PartyGameArena } from './PartyGameArena.tsx';
import { ClassicGameArena } from './ClassicGameArena.tsx';
import { ZeroGHeist3D } from './games/ZeroGHeist3D.tsx';
import { HauntedMaintenance3D } from './games/HauntedMaintenance3D.tsx';
import { ImpostorExpress3D } from './games/ImpostorExpress3D.tsx';
import { OfficeDrift3D } from './games/OfficeDrift3D.tsx';
import { TowerClash3D } from './games/TowerClash3D.tsx';
import { GuessCelebrity3D } from './games/GuessCelebrity3D.tsx';
import { ArenaShooter3D } from './games/ArenaShooter3D.tsx';
import { BumperRoyale3D } from './games/BumperRoyale3D.tsx';
import { GlassBridge3D } from './games/GlassBridge3D.tsx';

interface Props {
  room: RoomState;
  playerId: string;
  lastEvent: { action: string; playerId: string; data?: Record<string, unknown>; seq: number } | null;
  onLeave: () => void;
  onToggleReady: (ready: boolean) => void;
  onChangeGame: (gameId: GameId) => void;
  onToggleBots: (fillWithBots: boolean) => void;
  onStart: () => void;
  onRematch: () => void;
  onSendChat: (text: string) => void;
  onSendVoiceState: (micOn: boolean, effect: VoiceEffectId) => void;
  onSendRtcSignal: (toPlayerId: string, signalType: 'offer' | 'answer' | 'ice', data: unknown) => void;
  setRtcHandler: (handler: ((sig: RtcSignalPayload) => void) | null) => void;
  onMove: (payload: {
    x: number;
    y: number;
    z: number;
    ry: number;
    vx?: number;
    vy?: number;
    vz?: number;
    extra?: Record<string, unknown>;
  }) => void;
  onAction: (action: string, data?: Record<string, unknown>) => void;
}

export const RoomLobby: React.FC<Props> = ({
  room,
  playerId,
  lastEvent,
  onLeave,
  onToggleReady,
  onChangeGame,
  onToggleBots,
  onStart,
  onRematch,
  onSendChat,
  onSendVoiceState,
  onSendRtcSignal,
  setRtcHandler,
  onMove,
  onAction,
}) => {
  const [chatText, setChatText] = useState('');
  const [copied, setCopied] = useState(false);
  const [sfxMuted, setSfxMuted] = useState(soundFx.muted);
  const [commsOpen, setCommsOpen] = useState(() => (typeof window !== 'undefined' ? window.innerWidth >= 1024 : true));
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [easyPadOpen, setEasyPadOpen] = useState(false);
  const [showControlsHelp, setShowControlsHelp] = useState(false);
  const matchRootRef = useRef<HTMLDivElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement && matchRootRef.current?.requestFullscreen) {
        await matchRootRef.current.requestFullscreen();
        setCommsOpen(false);
      } else if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
      } else {
        // Graceful fallback inside restricted iframes: toggle wide theater mode
        setIsFullscreen((v) => !v);
        setCommsOpen(false);
      }
    } catch {
      setIsFullscreen((v) => !v);
      setCommsOpen(false);
    }
  };

  const emitVirtualKey = (code: string, down: boolean) => {
    window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, bubbles: true }));
  };

  const voice = useVoiceChat({
    room,
    playerId,
    sendVoiceState: onSendVoiceState,
    sendRtcSignal: onSendRtcSignal,
    setRtcHandler,
  });

  const me = room.players.find((p) => p.id === playerId);
  const isHost = room.hostId === playerId;
  const is3D = room.gameKind === '3d' || GAMES_CATALOG.some((g) => g.id === room.gameId);
  const isClassic = room.gameKind === 'classic' || CLASSIC_GAMES_CATALOG.some((g) => g.id === room.gameId);
  const meta3D = is3D ? getGameById(room.gameId) : null;
  const metaClassic = isClassic ? getClassicGameById(room.gameId) : null;
  const metaParty = !is3D && !isClassic ? getPartyGameById(room.gameId) : null;
  const titleAr = meta3D?.titleAr || metaClassic?.titleAr || metaParty?.titleAr || room.gameId;
  const categoryAr = meta3D?.categoryAr || (isClassic ? 'ألعاب تقليدية' : metaParty?.categoryLabelAr || 'لعبة جماعية');
  const coverImage =
    meta3D?.coverImage ||
    (isClassic ? '/src/assets/images/cat_guessing_logic_1797547837419.jpg' : '/src/assets/images/cat_social_deduction_1797547836514.jpg');

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [room.chat.length]);

  const handleCopyCode = () => {
    navigator.clipboard?.writeText(room.code).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleToggleSfx = () => {
    soundFx.muted = !soundFx.muted;
    setSfxMuted(soundFx.muted);
  };

  const handleSubmitChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatText.trim()) return;
    onSendChat(chatText.trim());
    setChatText('');
  };

  const sortedPlayers = [...room.players].sort((a, b) => b.score - a.score);

  const renderVoiceAndChatPanel = (compact: boolean) => (
    <div className="flex flex-col h-full bg-[#121824] border border-white/10 rounded-xl overflow-hidden">
      {/* Voice Chat + Voice Changer */}
      <div className="p-3.5 border-b border-white/10 bg-[#151D2B] flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-extrabold text-white flex items-center gap-1.5">
            <Mic className="w-4 h-4 text-cyan-400" />
            <span>الشات الصوتي وتغيير الصوت</span>
          </div>
          <span className="text-[11px] text-slate-400 tabular-nums">
            متصلين بالصوت: {voice.peerCount}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={voice.toggleMic}
            className={`flex-1 py-2 px-3 rounded-lg font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer ${
              voice.micOn
                ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                : 'bg-[#1D2738] hover:bg-[#253247] text-slate-200 border border-white/10'
            }`}
          >
            {voice.micOn ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4 text-rose-400" />}
            <span>{voice.micOn ? 'المايك يعمل' : 'تشغيل المايك'}</span>
          </button>

          <button
            onClick={voice.toggleDeafen}
            title={voice.deafened ? 'تفعيل السماعة' : 'كتم السماعة'}
            className={`p-2 rounded-lg border transition cursor-pointer ${
              voice.deafened
                ? 'bg-rose-500/20 border-rose-400/50 text-rose-300'
                : 'bg-[#1D2738] border-white/10 text-slate-300 hover:text-white'
            }`}
          >
            {voice.deafened ? <HeadphoneOff className="w-4 h-4" /> : <Headphones className="w-4 h-4" />}
          </button>

          <button
            onClick={voice.toggleSelfMonitor}
            title="سماع صوتك المعدّل للاختبار"
            className={`px-2.5 py-2 rounded-lg border text-[11px] font-bold transition cursor-pointer ${
              voice.selfMonitor
                ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                : 'bg-[#1D2738] border-white/10 text-slate-300 hover:text-white'
            }`}
          >
            اختبار
          </button>
        </div>

        {/* Live mic level meter */}
        {voice.micOn && (
          <div className="w-full h-1.5 bg-[#0B0E14] rounded-full overflow-hidden">
            <div
              className="h-full bg-emerald-400 transition-[width] duration-75"
              style={{ width: `${Math.max(4, voice.micLevel)}%` }}
            />
          </div>
        )}

        {voice.voiceError && (
          <div className="text-[11px] text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg px-2.5 py-1.5">
            {voice.voiceError}
          </div>
        )}

        {/* Voice Changer Effect Grid */}
        <div className="flex flex-col gap-1.5">
          <div className="text-[11px] text-slate-400 flex items-center gap-1">
            <Sliders className="w-3.5 h-3.5 text-amber-400" />
            <span>مغيّر الصوت المباشر:</span>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {VOICE_EFFECTS.map((ef) => {
              const active = voice.effect === ef.id;
              return (
                <button
                  key={ef.id}
                  onClick={() => voice.changeEffect(ef.id)}
                  title={ef.descAr}
                  className={`py-1.5 px-2 rounded-md text-[11px] font-bold border transition cursor-pointer truncate ${
                    active
                      ? 'bg-cyan-500/20 border-cyan-400 text-cyan-300'
                      : 'bg-[#0B0E14] border-white/10 text-slate-300 hover:border-white/25'
                  }`}
                >
                  {ef.labelAr}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Live Players Scoreboard (compact in-game) */}
      {compact && (
        <div className="p-3 border-b border-white/10 max-h-40 overflow-y-auto">
          <div className="text-[11px] font-bold text-slate-400 mb-2">اللاعبون والنقاط</div>
          <div className="flex flex-col gap-1.5">
            {sortedPlayers.map((p) => {
              const pMic = Boolean(p.extra?.micOn);
              const pFx = String(p.extra?.voiceEffect || 'normal');
              const fxLabel = VOICE_EFFECTS.find((e) => e.id === pFx)?.labelAr;
              return (
                <div key={p.id} className="flex items-center justify-between text-xs bg-[#0B0E14] px-2.5 py-1.5 rounded-lg">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: p.color }} />
                    <span className="font-bold text-white truncate">{p.name}</span>
                    {pMic && (
                      <span className="text-[10px] text-emerald-400 shrink-0" title={fxLabel}>
                        <Mic className="w-3 h-3 inline" /> {pFx !== 'normal' ? fxLabel : ''}
                      </span>
                    )}
                  </div>
                  <span className="font-mono font-bold text-amber-400 tabular-nums">{p.score}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Text Chat Stream */}
      <div className="flex-1 min-h-0 flex flex-col">
        <div className="px-3.5 py-2 border-b border-white/5 text-[11px] font-bold text-slate-400 flex items-center gap-1.5">
          <MessageSquare className="w-3.5 h-3.5 text-cyan-400" />
          <span>الشات المباشر للغرفة</span>
        </div>
        <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-2 min-h-[140px]">
          {room.chat.map((msg) => (
            <div key={msg.id} className={`text-xs leading-relaxed ${msg.isSystem ? 'text-slate-400 italic' : 'text-slate-200'}`}>
              {!msg.isSystem && (
                <span className="font-extrabold ml-1.5" style={{ color: msg.senderColor }}>
                  {msg.senderName}:
                </span>
              )}
              <span>{msg.text}</span>
            </div>
          ))}
          <div ref={chatEndRef} />
        </div>
        <form onSubmit={handleSubmitChat} className="p-2.5 border-t border-white/10 flex gap-2 bg-[#0B0E14]">
          <input
            value={chatText}
            onChange={(e) => setChatText(e.target.value)}
            placeholder="اكتب رسالة للاعبين..."
            className="flex-1 bg-[#121824] border border-white/10 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-400"
          />
          <button
            type="submit"
            className="px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs cursor-pointer flex items-center"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </form>
      </div>
    </div>
  );

  // Active Match Screen
  if (room.phase === 'playing') {
    return (
      <div ref={matchRootRef} className="fixed inset-0 z-50 bg-[#0B0E14] flex flex-col">
        {/* Top Match Bar */}
        <header className="h-14 shrink-0 bg-[#121824] border-b border-white/10 px-3 sm:px-4 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="font-extrabold text-sm sm:text-base text-white truncate">{titleAr}</span>
            <span className="text-xs text-slate-400 hidden xl:inline whitespace-nowrap">
              {categoryAr} · كود: <span className="font-mono text-cyan-400 font-bold">{room.code}</span>
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <div className="text-xs sm:text-sm font-mono font-extrabold text-amber-400 tabular-nums px-2.5 py-1 rounded-lg bg-[#0B0E14] border border-white/10">
              {Math.ceil(room.matchTimer)}s
            </div>

            {is3D && (
              <>
                <button
                  onClick={() => setEasyPadOpen((v) => !v)}
                  title="أزرار تحكم سهلة على الشاشة"
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 border transition cursor-pointer ${
                    easyPadOpen
                      ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                      : 'bg-[#182030] border-white/10 text-slate-200 hover:border-white/25'
                  }`}
                >
                  <Gamepad2 className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">أزرار سهلة</span>
                </button>

                <button
                  onClick={() => setShowControlsHelp((v) => !v)}
                  title="دليل الأزرار وطريقة اللعب"
                  className={`p-2 rounded-lg border transition cursor-pointer ${
                    showControlsHelp
                      ? 'bg-cyan-500/20 border-cyan-400 text-cyan-300'
                      : 'bg-[#182030] border-white/10 text-slate-300 hover:text-white'
                  }`}
                >
                  <HelpCircle className="w-4 h-4" />
                </button>
              </>
            )}

            <button
              onClick={voice.toggleMic}
              className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                voice.micOn
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-[#182030] border border-white/10 text-slate-200 hover:border-white/25'
              }`}
            >
              {voice.micOn ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5 text-rose-400" />}
              <span className="hidden lg:inline">{voice.micOn ? 'المايك يعمل' : 'مايك'}</span>
            </button>

            <button
              onClick={() => setCommsOpen((v) => !v)}
              className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 border transition cursor-pointer ${
                commsOpen
                  ? 'bg-cyan-500/20 border-cyan-400 text-cyan-300'
                  : 'bg-[#182030] border-white/10 text-slate-200'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">صوت وشات</span>
            </button>

            <button
              onClick={toggleFullscreen}
              title={isFullscreen ? 'إنهاء ملء الشاشة' : 'تكبير الشاشة'}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 border transition cursor-pointer ${
                isFullscreen
                  ? 'bg-amber-500 text-slate-950 border-amber-400'
                  : 'bg-[#182030] border-white/10 text-slate-200 hover:border-white/25'
              }`}
            >
              {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              <span className="hidden xl:inline">{isFullscreen ? 'تصغير' : 'تكبير الشاشة'}</span>
            </button>

            <button
              onClick={handleToggleSfx}
              title="صوت المؤثرات"
              className="p-2 rounded-lg bg-[#182030] border border-white/10 text-slate-300 hover:text-white cursor-pointer"
            >
              {sfxMuted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-cyan-400" />}
            </button>

            <button
              onClick={onLeave}
              className="px-2.5 sm:px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 text-xs font-bold flex items-center gap-1 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">خروج</span>
            </button>
          </div>
        </header>

        {/* Quick Controls Strip when help is toggled */}
        {showControlsHelp && meta3D && (
          <div className="bg-[#151D2B] border-b border-white/10 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-200">
            <div className="flex flex-wrap items-center gap-4">
              <span className="font-bold text-amber-400">طريقة التحكم:</span>
              {meta3D.controlsAr.map((ctrl, idx) => (
                <span key={idx} className="text-slate-300">
                  {ctrl}
                </span>
              ))}
            </div>
            <button onClick={() => setShowControlsHelp(false)} className="text-cyan-400 font-bold cursor-pointer">
              إخفاء
            </button>
          </div>
        )}

        {/* Main Viewport + Comms Drawer */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row relative">
          <div className="flex-1 min-h-0 relative overflow-hidden">
            {room.gameId === 'zero-g-heist' && (
              <ZeroGHeist3D room={room} playerId={playerId} onMove={onMove} onAction={onAction} lastEvent={lastEvent} />
            )}
            {room.gameId === 'haunted-maintenance' && (
              <HauntedMaintenance3D room={room} playerId={playerId} onMove={onMove} onAction={onAction} lastEvent={lastEvent} />
            )}
            {room.gameId === 'impostor-express' && (
              <ImpostorExpress3D room={room} playerId={playerId} onMove={onMove} onAction={onAction} lastEvent={lastEvent} />
            )}
            {room.gameId === 'office-drift' && (
              <OfficeDrift3D room={room} playerId={playerId} onMove={onMove} onAction={onAction} lastEvent={lastEvent} />
            )}
            {room.gameId === 'tower-clash' && (
              <TowerClash3D room={room} playerId={playerId} onMove={onMove} onAction={onAction} lastEvent={lastEvent} />
            )}
            {room.gameId === 'guess-celebrity' && (
              <GuessCelebrity3D room={room} playerId={playerId} onAction={onAction} lastEvent={lastEvent} />
            )}
            {room.gameId === 'arena-shooter' && (
              <ArenaShooter3D room={room} playerId={playerId} onMove={onMove} onAction={onAction} />
            )}
            {room.gameId === 'bumper-royale' && (
              <BumperRoyale3D room={room} playerId={playerId} onMove={onMove} onAction={onAction} lastEvent={lastEvent} />
            )}
            {room.gameId === 'glass-bridge' && (
              <GlassBridge3D room={room} playerId={playerId} onMove={onMove} onAction={onAction} lastEvent={lastEvent} />
            )}
            {isClassic && <ClassicGameArena room={room} playerId={playerId} onAction={onAction} />}
            {!is3D && !isClassic && <PartyGameArena room={room} playerId={playerId} onAction={onAction} />}

            {/* Ergonomic Floating On-Screen D-Pad & Action Buttons for 3D Games */}
            {is3D && easyPadOpen && (
              <div className="pointer-events-none absolute inset-x-4 bottom-16 z-20 flex items-end justify-between gap-4">
                {/* Directional Pad */}
                <div className="pointer-events-auto bg-[#0B0E14]/92 border border-white/15 rounded-2xl p-2.5 grid grid-cols-3 gap-1.5 w-36 select-none">
                  <div />
                  <button
                    type="button"
                    onPointerDown={() => emitVirtualKey('KeyW', true)}
                    onPointerUp={() => emitVirtualKey('KeyW', false)}
                    onPointerLeave={() => emitVirtualKey('KeyW', false)}
                    className="h-10 rounded-lg bg-[#182030] active:bg-cyan-500 active:text-slate-950 border border-white/10 font-extrabold text-sm text-white cursor-pointer"
                  >
                    ▲
                  </button>
                  <div />
                  <button
                    type="button"
                    onPointerDown={() => emitVirtualKey('KeyA', true)}
                    onPointerUp={() => emitVirtualKey('KeyA', false)}
                    onPointerLeave={() => emitVirtualKey('KeyA', false)}
                    className="h-10 rounded-lg bg-[#182030] active:bg-cyan-500 active:text-slate-950 border border-white/10 font-extrabold text-sm text-white cursor-pointer"
                  >
                    ◀
                  </button>
                  <button
                    type="button"
                    onPointerDown={() => emitVirtualKey('KeyS', true)}
                    onPointerUp={() => emitVirtualKey('KeyS', false)}
                    onPointerLeave={() => emitVirtualKey('KeyS', false)}
                    className="h-10 rounded-lg bg-[#182030] active:bg-cyan-500 active:text-slate-950 border border-white/10 font-extrabold text-sm text-white cursor-pointer"
                  >
                    ▼
                  </button>
                  <button
                    type="button"
                    onPointerDown={() => emitVirtualKey('KeyD', true)}
                    onPointerUp={() => emitVirtualKey('KeyD', false)}
                    onPointerLeave={() => emitVirtualKey('KeyD', false)}
                    className="h-10 rounded-lg bg-[#182030] active:bg-cyan-500 active:text-slate-950 border border-white/10 font-extrabold text-sm text-white cursor-pointer"
                  >
                    ▶
                  </button>
                </div>

                {/* Action Pad */}
                <div className="pointer-events-auto bg-[#0B0E14]/92 border border-white/15 rounded-2xl p-2.5 flex flex-col gap-1.5 select-none">
                  <button
                    type="button"
                    onPointerDown={() => emitVirtualKey('Space', true)}
                    onPointerUp={() => emitVirtualKey('Space', false)}
                    onPointerLeave={() => emitVirtualKey('Space', false)}
                    className="px-4 py-2.5 rounded-lg bg-amber-500 active:bg-amber-400 text-slate-950 font-extrabold text-xs cursor-pointer"
                  >
                    قفز / توربو (Space)
                  </button>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onPointerDown={() => emitVirtualKey('KeyE', true)}
                      onPointerUp={() => emitVirtualKey('KeyE', false)}
                      onPointerLeave={() => emitVirtualKey('KeyE', false)}
                      className="flex-1 px-3 py-2 rounded-lg bg-cyan-500 active:bg-cyan-400 text-slate-950 font-extrabold text-xs cursor-pointer"
                    >
                      تفاعل (E)
                    </button>
                    <button
                      type="button"
                      onPointerDown={() => emitVirtualKey('ShiftLeft', true)}
                      onPointerUp={() => emitVirtualKey('ShiftLeft', false)}
                      onPointerLeave={() => emitVirtualKey('ShiftLeft', false)}
                      className="flex-1 px-3 py-2 rounded-lg bg-[#182030] active:bg-slate-600 border border-white/10 text-white font-bold text-xs cursor-pointer"
                    >
                      سرعة / هبوط
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {commsOpen && (
            <aside className="w-full lg:w-80 shrink-0 h-72 lg:h-full border-t lg:border-t-0 lg:border-r border-white/10 bg-[#0B0E14] p-2.5">
              {renderVoiceAndChatPanel(true)}
            </aside>
          )}
        </div>
      </div>
    );
  }

  // Ended Match Screen
  if (room.phase === 'ended') {
    return (
      <div className="min-h-screen bg-[#0B0E14] text-white p-6 flex items-center justify-center">
        <div className="max-w-3xl w-full bg-[#121824] border border-white/10 rounded-2xl p-6 md:p-8 flex flex-col gap-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-5">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-xl bg-amber-500/15 border border-amber-400/40 flex items-center justify-center">
                <Trophy className="w-6 h-6 text-amber-400" />
              </div>
              <div>
                <div className="text-xs text-slate-400">{titleAr} · كود {room.code}</div>
                <h2 className="text-2xl font-extrabold text-amber-300 mt-0.5">{room.winnerText || 'انتهت المباراة!'}</h2>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              {isHost && (
                <button
                  onClick={onRematch}
                  className="px-5 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-sm flex items-center gap-2 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>العودة للوبي / جولة جديدة</span>
                </button>
              )}
              <button
                onClick={onLeave}
                className="px-4 py-2.5 rounded-xl bg-[#182030] hover:bg-[#1E293B] border border-white/10 text-slate-200 font-bold text-sm cursor-pointer"
              >
                خروج للمنصة
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="flex flex-col gap-2.5">
              <div className="text-sm font-bold text-slate-300">الترتيب النهائي</div>
              {sortedPlayers.map((p, idx) => (
                <div
                  key={p.id}
                  className="bg-[#182030] border border-white/10 rounded-xl px-4 py-3 flex items-center justify-between"
                >
                  <div className="flex items-center gap-3">
                    <span className="font-mono font-extrabold text-amber-400 w-6">#{idx + 1}</span>
                    <span className="w-3 h-3 rounded-full" style={{ backgroundColor: p.color }} />
                    <span className="font-bold text-white">{p.name}</span>
                  </div>
                  <span className="font-mono font-extrabold text-cyan-400 tabular-nums">{p.score} نقطة</span>
                </div>
              ))}
            </div>
            <div className="h-80">{renderVoiceAndChatPanel(false)}</div>
          </div>
        </div>
      </div>
    );
  }

  // Lobby Screen
  return (
    <div className="min-h-screen bg-[#0B0E14] text-white py-8 px-4 sm:px-6">
      <div className="max-w-7xl mx-auto flex flex-col gap-6">
        {/* Top Lobby Header */}
        <div className="bg-[#121824] border border-white/10 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <img
              src={coverImage}
              alt={titleAr}
              referrerPolicy="no-referrer"
              className="w-20 h-16 rounded-xl object-cover border border-white/10 shrink-0"
            />
            <div>
              <div className="text-xs text-cyan-400 font-semibold">
                {categoryAr} · {room.players.length} لاعبين متصلين
              </div>
              <h1 className="text-2xl font-extrabold text-white mt-0.5">{titleAr}</h1>
              <div className="flex items-center gap-3 mt-1.5 text-xs text-slate-300">
                <span>كود الغرفة للمشاركة:</span>
                <button
                  onClick={handleCopyCode}
                  className="font-mono font-extrabold text-sm text-amber-300 bg-[#0B0E14] border border-amber-400/40 px-3 py-1 rounded-lg flex items-center gap-2 hover:border-amber-300 cursor-pointer"
                >
                  <span>{room.code}</span>
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {isHost ? (
              <>
                <button
                  onClick={() => onToggleBots(!room.fillWithBots)}
                  className={`px-4 py-2.5 rounded-xl border text-xs font-bold flex items-center gap-2 cursor-pointer transition ${
                    room.fillWithBots
                      ? 'bg-cyan-500/15 border-cyan-400/40 text-cyan-300'
                      : 'bg-[#182030] border-white/10 text-slate-300'
                  }`}
                >
                  <Bot className="w-4 h-4" />
                  <span>{room.fillWithBots ? 'البوتات: مفعّلة' : 'البوتات: معطّلة'}</span>
                </button>
                <button
                  onClick={() => {
                    soundFx.playScore();
                    onStart();
                  }}
                  className="px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-sm flex items-center gap-2 cursor-pointer transition"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>ابدأ المباراة الآن</span>
                </button>
              </>
            ) : (
              <button
                onClick={() => onToggleReady(!me?.ready)}
                className={`px-5 py-2.5 rounded-xl font-bold text-sm cursor-pointer transition ${
                  me?.ready
                    ? 'bg-emerald-500 text-slate-950'
                    : 'bg-[#182030] border border-white/10 text-white'
                }`}
              >
                {me?.ready ? 'أنا جاهز!' : 'اضغط للاستعداد'}
              </button>
            )}

            <button
              onClick={onLeave}
              className="px-4 py-2.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 text-sm font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>مغادرة</span>
            </button>
          </div>
        </div>

        {/* Main Lobby Grid: Roster + Game Switcher | Voice & Text Chat */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 flex flex-col gap-6">
            {/* Players Roster */}
            <div className="bg-[#121824] border border-white/10 rounded-2xl p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-extrabold text-white flex items-center gap-2">
                  <Users className="w-4 h-4 text-cyan-400" />
                  <span>اللاعبون في الغرفة ({room.players.length})</span>
                </h2>
                <span className="text-xs text-slate-400">شارك الكود {room.code} مع أصدقائك للانضمام فوراً</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {room.players.map((p) => {
                  const pMic = Boolean(p.extra?.micOn);
                  const pFx = VOICE_EFFECTS.find((e) => e.id === p.extra?.voiceEffect)?.labelAr;
                  return (
                    <div
                      key={p.id}
                      className="bg-[#182030] border border-white/10 rounded-xl px-4 py-3 flex items-center justify-between"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-3.5 h-3.5 rounded-full shrink-0" style={{ backgroundColor: p.color }} />
                        <div className="min-w-0">
                          <div className="font-bold text-sm text-white truncate">
                            {p.name} {p.id === playerId && '(أنت)'}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {p.isHost ? 'مضيف الغرفة' : p.isBot ? 'لاعب ذكي (بوت)' : 'لاعب متصل'}
                            {pMic && ` · مايك (${pFx || 'طبيعي'})`}
                          </div>
                        </div>
                      </div>
                      <span className="text-xs font-bold text-emerald-400">
                        {p.ready ? 'جاهز' : 'ينتظر'}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Host Game Switcher */}
            {isHost && (
              <div className="bg-[#121824] border border-white/10 rounded-2xl p-5 flex flex-col gap-4">
                <div className="text-sm font-extrabold text-white">تغيير اللعبة داخل الغرفة</div>
                <div>
                  <div className="text-xs text-cyan-400 font-bold mb-2">الألعاب الثلاثية الأبعاد (9 ألعاب WebGL)</div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {GAMES_CATALOG.map((g) => (
                      <button
                        key={g.id}
                        onClick={() => {
                          soundFx.playClick();
                          onChangeGame(g.id);
                        }}
                        className={`p-2.5 rounded-xl border text-right text-xs font-bold transition cursor-pointer ${
                          room.gameId === g.id
                            ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                            : 'bg-[#182030] border-white/10 text-slate-300 hover:border-white/25'
                        }`}
                      >
                        {g.titleAr}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-xs text-emerald-400 font-bold mb-2">ألعاب تقليدية عادية (6 ألعاب)</div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {CLASSIC_GAMES_CATALOG.map((cg) => (
                      <button
                        key={cg.id}
                        onClick={() => {
                          soundFx.playClick();
                          onChangeGame(cg.id);
                        }}
                        className={`p-2.5 rounded-xl border text-right text-xs font-bold transition cursor-pointer ${
                          room.gameId === cg.id
                            ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                            : 'bg-[#182030] border-white/10 text-slate-300 hover:border-white/25'
                        }`}
                      >
                        {cg.titleAr}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-xs text-amber-400 font-bold mb-2">ألعاب الجاسوس والتخمين (30 لعبة)</div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-56 overflow-y-auto pr-1">
                    {PARTY_GAMES_CATALOG.map((pg) => (
                      <button
                        key={pg.id}
                        onClick={() => {
                          soundFx.playClick();
                          onChangeGame(pg.id);
                        }}
                        className={`p-2.5 rounded-xl border text-right text-xs font-bold transition cursor-pointer ${
                          room.gameId === pg.id
                            ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                            : 'bg-[#182030] border-white/10 text-slate-300 hover:border-white/25'
                        }`}
                      >
                        {pg.titleAr}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Persistent Voice + Text Chat Sidebar */}
          <div className="h-[520px] lg:h-[640px]">{renderVoiceAndChatPanel(false)}</div>
        </div>
      </div>
    </div>
  );
};
