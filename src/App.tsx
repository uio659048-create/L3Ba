import React, { useEffect, useState } from 'react';
import {
  Bot,
  Gamepad2,
  Mic,
  Play,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Users,
} from 'lucide-react';
import type { GameId, PartyCategoryId, PublicRoomSummary } from './shared/types.ts';
import { GAMES_CATALOG, HERO_BANNER_IMAGE } from './shared/gamesCatalog.ts';
import { PARTY_CATEGORIES, PARTY_GAMES_CATALOG } from './shared/partyGamesCatalog.ts';
import { CLASSIC_GAMES_CATALOG } from './shared/classicGamesCatalog.ts';
import { useMultiplayer } from './hooks/useMultiplayer.ts';
import { HeroStage3D } from './components/HeroStage3D.tsx';
import { RoomLobby } from './components/RoomLobby.tsx';
import { soundFx } from './utils/soundFx.ts';

interface TiltCardProps {
  children: React.ReactNode;
  className?: string;
}

const InteractiveTiltCard: React.FC<TiltCardProps> = ({ children, className = '' }) => {
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, active: false });

  const handleMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({ rx: -ny * 7, ry: nx * 9, active: true });
  };

  return (
    <div
      onPointerMove={handleMove}
      onPointerLeave={() => setTilt({ rx: 0, ry: 0, active: false })}
      style={{
        transform: `perspective(950px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg) translateY(${tilt.active ? -4 : 0}px)`,
        transformStyle: 'preserve-3d',
      }}
      className={`transition-transform duration-200 ease-out will-change-transform ${className}`}
    >
      {children}
    </div>
  );
};

export default function App() {
  const mp = useMultiplayer();
  const [playerName, setPlayerName] = useState(() => localStorage.getItem('maidan_name') || 'بطل الميدان');
  const [joinCode, setJoinCode] = useState('');
  const [selectedAccent, setSelectedAccent] = useState('#F59E0B');
  const [activeSection, setActiveSection] = useState<'all' | '3d' | 'classic' | 'party'>('all');
  const [activePartyCategory, setActivePartyCategory] = useState<PartyCategoryId | 'all'>('all');
  const [publicRooms, setPublicRooms] = useState<PublicRoomSummary[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(false);

  useEffect(() => {
    localStorage.setItem('maidan_name', playerName);
  }, [playerName]);

  const fetchRooms = async () => {
    setLoadingRooms(true);
    try {
      const res = await fetch('/api/rooms');
      if (res.ok) {
        const data = (await res.json()) as { rooms: PublicRoomSummary[] };
        setPublicRooms(data.rooms || []);
      }
    } catch {
      // ignore fetch error
    } finally {
      setLoadingRooms(false);
    }
  };

  useEffect(() => {
    if (!mp.room) {
      fetchRooms();
      const id = window.setInterval(fetchRooms, 6000);
      return () => window.clearInterval(id);
    }
  }, [mp.room]);

  const handleLaunchGame = (gameId: GameId, fillWithBots: boolean) => {
    soundFx.playScore();
    mp.createRoom(playerName.trim() || 'لاعب ضيف', gameId, fillWithBots);
  };

  const handleJoinCode = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = joinCode.trim().toUpperCase();
    if (!cleaned) return;
    soundFx.playClick();
    mp.joinRoom(cleaned, playerName.trim() || 'لاعب ضيف');
  };

  if (mp.room && mp.playerId) {
    return (
      <RoomLobby
        room={mp.room}
        playerId={mp.playerId}
        lastEvent={mp.lastEvent}
        onLeave={mp.leaveRoom}
        onToggleReady={mp.toggleReady}
        onChangeGame={mp.changeGame}
        onToggleBots={mp.toggleBots}
        onStart={mp.startMatch}
        onRematch={mp.rematch}
        onSendChat={mp.sendChat}
        onSendVoiceState={mp.sendVoiceState}
        onSendRtcSignal={mp.sendRtcSignal}
        setRtcHandler={mp.setRtcHandler}
        onMove={mp.sendMove}
        onAction={mp.sendAction}
      />
    );
  }

  const filteredPartyGames =
    activePartyCategory === 'all'
      ? PARTY_GAMES_CATALOG
      : PARTY_GAMES_CATALOG.filter((g) => g.category === activePartyCategory);

  return (
    <div className="min-h-screen bg-[#0B0E14] text-slate-100 selection:bg-cyan-500/30">
      {/* 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 z-40 h-16 bg-[#0B0E14]/95 border-b border-white/10">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-8">
          {/* Zone 1: Brand wordmark only */}
          <a href="#top" className="text-xl font-extrabold tracking-tight text-white whitespace-nowrap shrink-0">
            ميدان <span className="text-amber-400">3D</span>
          </a>

          {/* Zone 2: 4 concise nav links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-semibold text-slate-300">
            <a href="#games-3d" className="hover:text-white transition whitespace-nowrap">
              الألعاب 3D
            </a>
            <a href="#classic-games" className="hover:text-white transition whitespace-nowrap">
              ألعاب تقليدية
            </a>
            <a href="#party-games" className="hover:text-white transition whitespace-nowrap">
              ألعاب الجاسوس (30)
            </a>
            <a href="#active-rooms" className="hover:text-white transition whitespace-nowrap">
              الغرف النشطة
            </a>
          </nav>

          {/* Zone 3: Primary CTA */}
          <button
            onClick={() => handleLaunchGame('zero-g-heist', true)}
            className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-sm whitespace-nowrap shrink-0 cursor-pointer transition"
          >
            إنشاء غرفة الآن
          </button>
        </div>
      </header>

      {/* Error Toast */}
      {mp.error && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-4">
          <div className="bg-rose-500/15 border border-rose-500/40 rounded-xl px-4 py-3 flex items-center justify-between text-sm text-rose-200">
            <span>{mp.error}</span>
            <button onClick={mp.clearError} className="text-xs font-bold underline cursor-pointer">
              إغلاق
            </button>
          </div>
        </div>
      )}

      {/* Hero Section with Generated Backdrop + Live 3D Stage */}
      <section id="top" className="relative overflow-hidden border-b border-white/10">
        <div className="absolute inset-0 pointer-events-none">
          <img
            src={HERO_BANNER_IMAGE}
            alt="ساحة الألعاب الجماعية ثلاثية الأبعاد"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover opacity-20"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#0B0E14]/70 via-[#0B0E14]/85 to-[#0B0E14]" />
        </div>

        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 py-10 lg:py-14 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          {/* Hero Copy & Quick Room Controls */}
          <div className="lg:col-span-6 flex flex-col gap-6">
            <div>
              <div className="text-xs font-bold text-cyan-400">
                9 ألعاب ثلاثية الأبعاد · 30 لعبة جاسوس وخداع · شات صوتي وتغيير الصوت
              </div>
              <h1 className="text-4xl sm:text-5xl font-extrabold text-white leading-tight mt-2">
                العب مع أصحابك <span className="text-amber-400">أونلاين 3D</span> بتحدي وميكروفون
              </h1>
              <p className="text-slate-300 text-base leading-relaxed mt-3 max-w-xl">
                منصة ألعاب جماعية متكاملة داخل المتصفح — أنشئ غرفة بكود، ادخل مع أصدقائك صوت وصورة 3D، غيّر صوتك لروبوت أو هيليوم أو وحش، وتنافسوا في الفيزياء والتصويب والجاسوس!
              </p>
            </div>

            {/* Player Identity & Join by Code Bar */}
            <div className="bg-[#121824] border border-white/10 rounded-2xl p-4 flex flex-col gap-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">اسمك داخل الألعاب</label>
                  <input
                    value={playerName}
                    onChange={(e) => setPlayerName(e.target.value)}
                    maxLength={18}
                    placeholder="اكتب اسمك..."
                    className="w-full bg-[#0B0E14] border border-white/15 rounded-xl px-3.5 py-2.5 text-sm text-white font-bold focus:outline-none focus:border-cyan-400"
                  />
                </div>
                <form onSubmit={handleJoinCode} className="flex flex-col">
                  <label className="block text-xs text-slate-400 mb-1">لديك كود غرفة؟</label>
                  <div className="flex gap-2">
                    <input
                      value={joinCode}
                      onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                      maxLength={6}
                      placeholder="مثال: K7P9X2"
                      className="flex-1 min-w-0 bg-[#0B0E14] border border-white/15 rounded-xl px-3 py-2.5 text-sm font-mono tracking-widest text-white uppercase focus:outline-none focus:border-amber-400"
                    />
                    <button
                      type="submit"
                      className="px-4 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-extrabold text-sm cursor-pointer shrink-0"
                    >
                      انضمام
                    </button>
                  </div>
                </form>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  onClick={() => handleLaunchGame('guess-celebrity', true)}
                  className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-sm flex items-center gap-2 cursor-pointer transition"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>خمن مشهور 3D</span>
                </button>
                <button
                  onClick={() => handleLaunchGame('arena-shooter', true)}
                  className="px-4 py-2.5 rounded-xl bg-[#182030] hover:bg-[#1F2A3F] border border-white/15 text-white font-bold text-sm flex items-center gap-2 cursor-pointer transition"
                >
                  <Gamepad2 className="w-4 h-4 text-rose-400" />
                  <span>ساحة القتال 3D</span>
                </button>
                <button
                  onClick={() => handleLaunchGame('classic-xo', true)}
                  className="px-4 py-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/35 text-emerald-300 font-bold text-sm cursor-pointer transition"
                >
                  العب XO سريع
                </button>
              </div>
            </div>
          </div>

          {/* Interactive 3D Viewport */}
          <div className="lg:col-span-6">
            <div className="h-[340px] sm:h-[390px] rounded-2xl overflow-hidden border border-white/15 bg-[#0B0E14] relative">
              <HeroStage3D activeAccentHex={selectedAccent} />
              <div className="absolute bottom-3 right-3 left-3 flex items-center justify-between text-xs text-slate-300 pointer-events-none px-2">
                <span>حرّك الماوس لتدوير المنصة ثلاثية الأبعاد</span>
                <span className="font-mono text-cyan-400">WebGL Live</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Easy Section Filter Bar */}
      <div className="border-b border-white/10 bg-[#0E131D]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'all', label: 'عرض كل الأقسام (45 لعبة)' },
                { id: '3d', label: 'ألعاب 3D أونلاين (9)' },
                { id: 'classic', label: 'ألعاب تقليدية عادية (6)' },
                { id: 'party', label: 'ألعاب الجاسوس والخداع (30)' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveSection(tab.id)}
                className={`px-4 py-2 rounded-xl text-xs font-extrabold border transition cursor-pointer ${
                  activeSection === tab.id
                    ? 'bg-amber-500 text-slate-950 border-amber-400'
                    : 'bg-[#121824] text-slate-300 border-white/10 hover:border-white/25'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <span className="text-xs text-slate-400">يدعم تكبير الشاشة · أزرار لمس سهلة · شات صوتي وتغيير الصوت</span>
        </div>
      </div>

      {/* Section 1: 9 Featured 3D WebGL Games */}
      {(activeSection === 'all' || activeSection === '3d') && (
      <section id="games-3d" className="max-w-7xl mx-auto px-4 sm:px-6 py-12">
        <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
          <div>
            <div className="text-xs font-bold text-amber-400">تحديات WebGL / Three.js متعددة اللاعبين</div>
            <h2 className="text-3xl font-extrabold text-white mt-1">ألعاب ثلاثية الأبعاد أونلاين (9 ألعاب)</h2>
          </div>
          <span className="text-sm text-slate-400">اختر أي لعبة لإنشاء غرفة مع أصدقائك أو اللعب ضد البوتات</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {GAMES_CATALOG.map((game) => (
            <InteractiveTiltCard key={game.id}>
              <article
                onMouseEnter={() => setSelectedAccent(game.accentColor)}
                className="h-full bg-[#121824] border border-white/10 hover:border-white/25 rounded-2xl overflow-hidden flex flex-col transition-colors"
              >
                <div className="aspect-[4/3] w-full bg-[#0E131D] overflow-hidden relative">
                  <img
                    src={game.coverImage}
                    alt={game.titleAr}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      e.currentTarget.style.display = 'none';
                    }}
                    className="w-full h-full object-cover transition-transform duration-500 hover:scale-105"
                  />
                </div>

                <div className="p-5 flex-1 flex flex-col gap-3">
                  <div>
                    <div className="text-xs font-bold text-cyan-400">
                      {game.categoryAr} · {game.playersLabel}
                    </div>
                    <h3 className="text-xl font-extrabold text-white mt-1">{game.titleAr}</h3>
                  </div>

                  <p className="text-sm text-slate-300 leading-relaxed line-clamp-3">{game.gameplaySummaryAr}</p>

                  <div className="text-xs text-amber-300/90 leading-relaxed bg-[#161E2E] border border-white/5 rounded-xl p-3">
                    <span className="font-bold text-amber-400">سر المتعة: </span>
                    {game.funSecretAr}
                  </div>

                  <div className="text-xs text-slate-400 mt-auto pt-2 border-t border-white/10">
                    {game.mechanicsTags.join(' · ')}
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 pt-1">
                    <button
                      onClick={() => handleLaunchGame(game.id, false)}
                      className="py-2.5 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition"
                    >
                      <Users className="w-3.5 h-3.5" />
                      <span>غرفة أصدقاء</span>
                    </button>
                    <button
                      onClick={() => handleLaunchGame(game.id, true)}
                      className="py-2.5 px-3 rounded-xl bg-[#182030] hover:bg-[#222D42] border border-white/10 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition"
                    >
                      <Bot className="w-3.5 h-3.5 text-cyan-400" />
                      <span>لعب بالبوتات</span>
                    </button>
                  </div>
                </div>
              </article>
            </InteractiveTiltCard>
          ))}
        </div>
      </section>
      )}

      {/* Section: Traditional / Classic Games (ألعاب تقليدية) */}
      {(activeSection === 'all' || activeSection === 'classic') && (
      <section id="classic-games" className="border-t border-white/10 bg-[#0D121C] py-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
            <div>
              <div className="text-xs font-bold text-emerald-400">XO · أربع في صف · أتوبيس كومبليت · حجر ورقة مقص</div>
              <h2 className="text-3xl font-extrabold text-white mt-1">قسم الألعاب التقليدية (6 ألعاب عادية)</h2>
            </div>
            <span className="text-sm text-slate-400">ألعاب خفيفة وسريعة للعب الفردي ضد البوت أو مع أصدقائك أونلاين</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {CLASSIC_GAMES_CATALOG.map((cg) => {
              const glyph =
                cg.classicMode === 'xo'
                  ? 'X · O'
                  : cg.classicMode === 'connect4'
                    ? '● ○ ● ○'
                    : cg.classicMode === 'rps'
                      ? '✊ ✋ ✌️'
                      : cg.classicMode === 'autobees'
                        ? 'أ · ب · ج'
                        : cg.classicMode === 'memory'
                          ? '💎 👑 ⚡'
                          : '7 × 8 = ؟';
              return (
                <div
                  key={cg.id}
                  className="bg-[#121824] border border-white/10 hover:border-white/25 rounded-2xl overflow-hidden flex flex-col transition"
                >
                  <div
                    className="h-24 px-5 flex items-center justify-between border-b border-white/10"
                    style={{
                      background: `linear-gradient(135deg, ${cg.accentColor}22 0%, #0B0E14 100%)`,
                    }}
                  >
                    <span className="font-mono text-2xl font-extrabold tracking-wide" style={{ color: cg.accentColor }}>
                      {glyph}
                    </span>
                    <span className="text-xs font-mono text-slate-400">{cg.titleEn}</span>
                  </div>

                  <div className="p-5 flex-1 flex flex-col gap-3">
                    <div>
                      <div className="text-xs font-bold" style={{ color: cg.accentColor }}>
                        ألعاب تقليدية · {cg.playersLabel}
                      </div>
                      <h3 className="text-xl font-extrabold text-white mt-0.5">{cg.titleAr}</h3>
                    </div>

                    <p className="text-sm text-slate-300 leading-relaxed flex-1">{cg.descriptionAr}</p>

                    <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-white/10">
                      <button
                        onClick={() => handleLaunchGame(cg.id, false)}
                        className="py-2.5 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition"
                      >
                        <Users className="w-3.5 h-3.5" />
                        <span>تحدَّ صديق</span>
                      </button>
                      <button
                        onClick={() => handleLaunchGame(cg.id, true)}
                        className="py-2.5 px-3 rounded-xl bg-[#182030] hover:bg-[#222D42] border border-white/10 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition"
                      >
                        <Bot className="w-3.5 h-3.5 text-cyan-400" />
                        <span>لعب ضد البوت</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>
      )}

      {/* Section 2: 30 Social Deduction / Secret Word / Guessing / Bluffing Games */}
      {(activeSection === 'all' || activeSection === 'party') && (
      <section id="party-games" className="border-t border-white/10 bg-[#0E131D]/60 py-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
            <div>
              <div className="text-xs font-bold text-cyan-400">المافيا · الكلمة السرية · الاستنتاج · الرسم والخداع</div>
              <h2 className="text-3xl font-extrabold text-white mt-1">موسوعة ألعاب الجاسوس والقعدات (30 لعبة)</h2>
            </div>
            <span className="text-sm text-slate-400">كل لعبة تفتح غرفة أونلاين حقيقية مع شات صوتي وتغيير الصوت</span>
          </div>

          {/* 4 Category Showcase Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
            {PARTY_CATEGORIES.map((cat) => {
              const selected = activePartyCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  onClick={() => setActivePartyCategory(selected ? 'all' : cat.id)}
                  className={`text-right rounded-2xl overflow-hidden border transition cursor-pointer bg-[#121824] flex flex-col ${
                    selected ? 'border-cyan-400' : 'border-white/10 hover:border-white/25'
                  }`}
                >
                  <div className="aspect-[4/3] w-full bg-[#0B0E14] overflow-hidden">
                    <img
                      src={cat.coverImage}
                      alt={cat.titleAr}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="p-4">
                    <div className="font-extrabold text-sm text-white">{cat.titleAr}</div>
                    <div className="text-xs text-slate-400 mt-1">{cat.subtitleAr}</div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Filter Strip */}
          <div className="flex flex-wrap items-center gap-2 mb-6">
            <button
              onClick={() => setActivePartyCategory('all')}
              className={`px-4 py-2 rounded-xl text-xs font-bold border cursor-pointer transition ${
                activePartyCategory === 'all'
                  ? 'bg-cyan-500 text-slate-950 border-cyan-400'
                  : 'bg-[#121824] text-slate-300 border-white/10 hover:border-white/25'
              }`}
            >
              الكل ({PARTY_GAMES_CATALOG.length})
            </button>
            {PARTY_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                onClick={() => setActivePartyCategory(cat.id)}
                className={`px-4 py-2 rounded-xl text-xs font-bold border cursor-pointer transition ${
                  activePartyCategory === cat.id
                    ? 'bg-cyan-500 text-slate-950 border-cyan-400'
                    : 'bg-[#121824] text-slate-300 border-white/10 hover:border-white/25'
                }`}
              >
                {cat.titleAr}
              </button>
            ))}
          </div>

          {/* 30 Party Game Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredPartyGames.map((pg) => (
              <div
                key={pg.id}
                className="bg-[#121824] border border-white/10 hover:border-white/25 rounded-2xl p-5 flex flex-col gap-3 transition"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs text-amber-400 font-semibold">
                      {pg.categoryLabelAr} · {pg.playersLabel}
                    </div>
                    <h3 className="text-lg font-extrabold text-white mt-0.5">{pg.titleAr}</h3>
                  </div>
                  <span className="text-[11px] font-mono text-slate-500 shrink-0">{pg.titleEn}</span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed flex-1">{pg.descriptionAr}</p>
                <button
                  onClick={() => handleLaunchGame(pg.id, false)}
                  className="mt-1 py-2.5 px-4 rounded-xl bg-[#182030] hover:bg-cyan-500 hover:text-slate-950 border border-white/10 text-cyan-300 font-bold text-xs flex items-center justify-center gap-2 cursor-pointer transition"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>افتح غرفة {pg.titleAr}</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      </section>
      )}

      {/* Section 3: Active Public Rooms */}
      <section id="active-rooms" className="max-w-7xl mx-auto px-4 sm:px-6 py-12 border-t border-white/10">
        <div className="flex items-center justify-between gap-4 mb-6">
          <div>
            <h2 className="text-2xl font-extrabold text-white">الغرف النشطة الآن</h2>
            <p className="text-xs text-slate-400 mt-1">انضم فوراً لأي غرفة مفتوحة بنقرة واحدة</p>
          </div>
          <button
            onClick={fetchRooms}
            className="px-4 py-2 rounded-xl bg-[#121824] border border-white/10 hover:border-white/25 text-xs font-bold text-slate-200 flex items-center gap-2 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingRooms ? 'animate-spin' : ''}`} />
            <span>تحديث القائمة</span>
          </button>
        </div>

        {publicRooms.length === 0 ? (
          <div className="bg-[#121824] border border-white/10 rounded-2xl p-8 text-center text-sm text-slate-400">
            لا توجد غرف مفتوحة حالياً — أنشئ أول غرفة من الأعلى وشارك الكود مع أصدقائك!
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {publicRooms.map((r) => (
              <div
                key={r.code}
                className="bg-[#121824] border border-white/10 rounded-2xl p-4 flex items-center justify-between gap-3"
              >
                <div>
                  <div className="font-mono font-extrabold text-amber-400 text-sm">{r.code}</div>
                  <div className="font-bold text-white text-sm mt-0.5">{r.hostName}</div>
                  <div className="text-xs text-slate-400 mt-0.5">
                    {r.humanCount} لاعب · {r.phase === 'lobby' ? 'في الانتظار' : 'مباراة جارية'}
                  </div>
                </div>
                <button
                  onClick={() => mp.joinRoom(r.code, playerName.trim() || 'لاعب ضيف')}
                  className="px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-extrabold text-xs cursor-pointer"
                >
                  دخول
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Section 4: Voice Chat + Voice Changer & Platform Guide */}
      <section id="voice-guide" className="border-t border-white/10 bg-[#0E131D]/70 py-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="bg-[#121824] border border-white/10 rounded-2xl p-5 flex flex-col gap-2">
            <Mic className="w-6 h-6 text-emerald-400" />
            <h3 className="font-extrabold text-white text-base">شات صوتي وتغيير الصوت أثناء اللعب</h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              تحدّث مباشرة عبر الميكروفون مع كل اللاعبين داخل الغرفة، واختر مؤثر الصوت الفوري: طبيعي، روبوت آلي، هيليوم رفيع، وحش عميق، لاسلكي فضاء، أو صدى مسرحي.
            </p>
          </div>

          <div className="bg-[#121824] border border-white/10 rounded-2xl p-5 flex flex-col gap-2">
            <Sparkles className="w-6 h-6 text-amber-400" />
            <h3 className="font-extrabold text-white text-base">رسائل فورية + لعبة خمن مشهور 3D</h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              اكتب في الشات الجانبي أثناء أي جولة 3D أو لعبة جماعية، وتنافس على مسرح الأضواء ثلاثي الأبعاد لتخمين المشاهير العرب والعالميين بأسرع وقت.
            </p>
          </div>

          <div className="bg-[#121824] border border-white/10 rounded-2xl p-5 flex flex-col gap-2">
            <ShieldAlert className="w-6 h-6 text-cyan-400" />
            <h3 className="font-extrabold text-white text-base">غرف فورية بكود أو ضد البوتات</h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              أنشئ غرفة بضغطة واحدة وانسخ الكود لأصدقائك للعب المشترك، أو فعّل البوتات الذكية لتجربة جميع الألعاب التسع ثلاثية الأبعاد فوراً.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
