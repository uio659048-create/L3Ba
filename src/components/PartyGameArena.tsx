import React, { useEffect, useRef, useState } from 'react';
import type { RoomState } from '../shared/types.ts';
import { getPartyGameById } from '../shared/partyGamesCatalog.ts';
import { soundFx } from '../utils/soundFx.ts';

interface Props {
  room: RoomState;
  playerId: string;
  onAction: (action: string, data?: Record<string, unknown>) => void;
}

export const PartyGameArena: React.FC<Props> = ({ room, playerId, onAction }) => {
  const meta = getPartyGameById(room.gameId);
  const gs = room.gameState;
  const mode = String(gs.mode || meta?.engineMode || 'roles');
  const isHost = room.hostId === playerId;

  // Local inputs
  const [clueInput, setClueInput] = useState('');
  const [codeInput, setCodeInput] = useState('');
  const [dialValue, setDialValue] = useState(50);
  const [storyQ, setStoryQ] = useState('');
  const [lieInput, setLieInput] = useState('');
  const [bidCount, setBidCount] = useState(3);
  const [bidFace, setBidFace] = useState(4);

  // Drawing canvas state
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [brushColor, setBrushColor] = useState('#06B6D4');
  const isDrawingRef = useRef(false);
  const currentPtsRef = useRef<Array<{ x: number; y: number }>>([]);

  useEffect(() => {
    if (mode !== 'drawing') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#0F1520';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Subtle grid lines
    ctx.strokeStyle = 'rgba(255,255,255,0.04)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= canvas.width; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, canvas.height);
      ctx.stroke();
    }
    for (let y = 0; y <= canvas.height; y += 40) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(canvas.width, y);
      ctx.stroke();
    }

    const strokes = (gs.strokes as Array<{ points: Array<{ x: number; y: number }>; color: string }>) || [];
    for (const s of strokes) {
      if (!s.points || s.points.length < 2) continue;
      ctx.strokeStyle = s.color || '#06B6D4';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(s.points[0].x * canvas.width, s.points[0].y * canvas.height);
      for (let i = 1; i < s.points.length; i++) {
        ctx.lineTo(s.points[i].x * canvas.width, s.points[i].y * canvas.height);
      }
      ctx.stroke();
    }
  }, [mode, gs.strokes]);

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    isDrawingRef.current = true;
    const rect = canvas.getBoundingClientRect();
    currentPtsRef.current = [{ x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height }];
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;
    currentPtsRef.current.push({ x: nx, y: ny });

    const ctx = canvas.getContext('2d');
    const pts = currentPtsRef.current;
    if (ctx && pts.length >= 2) {
      ctx.strokeStyle = brushColor;
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(pts[pts.length - 2].x * canvas.width, pts[pts.length - 2].y * canvas.height);
      ctx.lineTo(nx * canvas.width, ny * canvas.height);
      ctx.stroke();
    }
  };

  const handleCanvasPointerUp = () => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    if (currentPtsRef.current.length >= 2) {
      onAction('draw_stroke', { stroke: { points: currentPtsRef.current, color: brushColor } });
      soundFx.playClick();
    }
    currentPtsRef.current = [];
  };

  return (
    <div className="w-full h-full overflow-y-auto bg-[#0B0E14] p-5 md:p-7 flex flex-col gap-5">
      {/* Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <div className="text-xs text-cyan-400 font-semibold">
            {meta?.categoryLabelAr || 'لعبة جماعية'} · {meta?.playersLabel || 'متعددة اللاعبين'}
          </div>
          <h2 className="text-2xl font-extrabold text-white mt-0.5">{meta?.titleAr || room.gameId}</h2>
          <p className="text-xs text-slate-400 mt-1 max-w-2xl">{meta?.descriptionAr}</p>
        </div>
        <div className="text-left">
          <div className="text-xs text-slate-400">الوقت المتبقي</div>
          <div className="text-2xl font-mono font-bold text-amber-400 tabular-nums">
            {Math.ceil(room.matchTimer)}s
          </div>
        </div>
      </div>

      {/* Mode 1: Social Deduction & Roles */}
      {mode === 'roles' && (() => {
        const rolesMap = (gs.rolesMap as Record<string, string>) || {};
        const myRole = rolesMap[playerId] || 'مواطن بريء';
        const votes = (gs.votes as Record<string, string>) || {};
        const myVote = votes[playerId];
        return (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-[#121824] border border-white/10 rounded-xl p-5 flex flex-col gap-3">
              <div className="text-xs text-slate-400">بطاقتك السرية (لا تُظهرها لأحد)</div>
              <div className="text-2xl font-extrabold text-amber-400">{myRole}</div>
              <p className="text-xs text-slate-300 leading-relaxed">
                ناقش اللاعبين عبر المايك والشات لاكتشاف المتسلل الحقيقي أو تضليلهم إذا كنت أنت الدخيل!
              </p>
              <div className="text-xs text-slate-400 pt-2 border-t border-white/10">
                الجولة الحالية: <span className="text-white font-bold tabular-nums">{Number(gs.round || 1)}</span> · أصوات مسجلة:{' '}
                <span className="text-cyan-400 font-bold tabular-nums">{Object.keys(votes).length}</span>
              </div>
              {isHost && (
                <button
                  onClick={() => {
                    soundFx.playScore();
                    onAction('resolve_votes');
                  }}
                  className="mt-2 py-2.5 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm transition cursor-pointer"
                >
                  فرز الأصوات وإقصاء الأعلى اشتباهاً
                </button>
              )}
            </div>

            <div className="bg-[#121824] border border-white/10 rounded-xl p-5 flex flex-col gap-3">
              <div className="text-sm font-bold text-white">صوّت على المشتبه به</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {room.players.map((p) => {
                  const alive = p.extra?.alive !== false;
                  const selected = myVote === p.id;
                  const voteCount = Object.values(votes).filter((v) => v === p.id).length;
                  return (
                    <button
                      key={p.id}
                      disabled={!alive}
                      onClick={() => {
                        soundFx.playClick();
                        onAction('cast_vote', { targetId: p.id });
                      }}
                      className={`p-3 rounded-lg border text-right transition flex items-center justify-between cursor-pointer ${
                        !alive
                          ? 'opacity-40 bg-slate-900 border-white/5 cursor-not-allowed'
                          : selected
                            ? 'bg-red-500/20 border-red-400 text-white'
                            : 'bg-[#182030] border-white/10 hover:border-white/25 text-slate-200'
                      }`}
                    >
                      <span className="font-bold text-sm flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ backgroundColor: p.color }} />
                        {p.name}
                      </span>
                      <span className="text-xs font-mono text-slate-400 tabular-nums">
                        {alive ? `${voteCount} صوت` : 'مُقصى'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Mode 2: Secret Word */}
      {mode === 'secret-word' && (() => {
        const wordMap = (gs.wordMap as Record<string, string>) || {};
        const myCard = wordMap[playerId] || '—';
        const clues = (gs.clues as Array<{ playerId: string; playerName: string; text: string }>) || [];
        const votes = (gs.votes as Record<string, string>) || {};
        return (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-[#121824] border border-white/10 rounded-xl p-5 flex flex-col gap-4">
              <div>
                <div className="text-xs text-slate-400">كلمتك السرية</div>
                <div className="text-2xl font-extrabold text-cyan-400 mt-1">{myCard}</div>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!clueInput.trim()) return;
                  soundFx.playClick();
                  onAction('submit_clue', { text: clueInput.trim() });
                  setClueInput('');
                }}
                className="flex gap-2"
              >
                <input
                  value={clueInput}
                  onChange={(e) => setClueInput(e.target.value)}
                  placeholder="أرسل تلميحاً بكلمة أو جملة قصيرة..."
                  className="flex-1 bg-[#0B0E14] border border-white/15 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-400"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-sm cursor-pointer"
                >
                  إرسال تلميح
                </button>
              </form>
              <div className="flex flex-col gap-2 max-h-56 overflow-y-auto">
                <div className="text-xs font-bold text-slate-400">التلميحات المسجلة</div>
                {clues.length === 0 ? (
                  <div className="text-xs text-slate-500">لم يكتب أي لاعب تلميحاً بعد.</div>
                ) : (
                  clues.map((c, idx) => (
                    <div key={idx} className="bg-[#182030] border border-white/10 rounded-lg px-3 py-2 text-sm flex justify-between">
                      <span className="text-amber-300 font-bold">{c.playerName}</span>
                      <span className="text-white">{c.text}</span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="bg-[#121824] border border-white/10 rounded-xl p-5 flex flex-col gap-3">
              <div className="text-sm font-bold text-white">صوّت لكشف الجاسوس / المتخفي</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {room.players.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => {
                      soundFx.playClick();
                      onAction('cast_vote', { targetId: p.id });
                    }}
                    className={`p-3 rounded-lg border text-right transition flex items-center justify-between cursor-pointer ${
                      votes[playerId] === p.id
                        ? 'bg-amber-500/20 border-amber-400 text-white'
                        : 'bg-[#182030] border-white/10 hover:border-white/25 text-slate-200'
                    }`}
                  >
                    <span className="font-bold text-sm">{p.name}</span>
                    <span className="text-xs text-slate-400">اتهام</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Mode 3: Bulls & Cows */}
      {mode === 'bulls-cows' && (() => {
        const attempts =
          (gs.attempts as Array<{ playerId: string; playerName: string; guess: string; bulls: number; cows: number }>) || [];
        return (
          <div className="max-w-2xl bg-[#121824] border border-white/10 rounded-xl p-5 flex flex-col gap-4">
            <div className="text-sm text-slate-300">
              خمن الشفرة السرية المكوّنة من <span className="text-cyan-400 font-bold">4 أرقام مختلفة</span> (من 1 إلى 9).
              المطابق = رقم صحيح بمكانه الصحيح · القريب = رقم صحيح بمكان آخر.
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!/^\d{4}$/.test(codeInput.trim())) return;
                soundFx.playClick();
                onAction('guess_code', { guess: codeInput.trim() });
                setCodeInput('');
              }}
              className="flex gap-2"
            >
              <input
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="مثال: 4821"
                maxLength={4}
                className="w-40 bg-[#0B0E14] border border-white/15 rounded-lg px-4 py-2.5 text-center font-mono text-lg tracking-widest text-white focus:outline-none focus:border-cyan-400"
              />
              <button
                type="submit"
                className="px-5 py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-sm cursor-pointer"
              >
                تجربة الشفرة
              </button>
            </form>
            <div className="flex flex-col gap-2 max-h-64 overflow-y-auto">
              {attempts.map((a, idx) => (
                <div key={idx} className="bg-[#182030] border border-white/10 rounded-lg px-4 py-2.5 flex items-center justify-between text-sm">
                  <span className="text-slate-300 font-semibold">{a.playerName}</span>
                  <span className="font-mono text-lg font-bold text-white tracking-widest">{a.guess}</span>
                  <span className="text-xs font-mono tabular-nums text-emerald-400">
                    مطابق: {a.bulls} · قريب: {a.cows}
                  </span>
                </div>
              ))}
            </div>
          </div>
        );
      })()}

      {/* Mode 4: Wavelength */}
      {mode === 'wavelength' && (() => {
        const isLeader = gs.leaderId === playerId;
        const leftLabel = String(gs.leftLabel || 'بارد');
        const rightLabel = String(gs.rightLabel || 'ساخن');
        const targetValue = Number(gs.targetValue || 50);
        const clueText = String(gs.clueText || '');
        const revealed = Boolean(gs.revealed);
        const guesses = (gs.guesses as Record<string, number>) || {};
        return (
          <div className="bg-[#121824] border border-white/10 rounded-xl p-6 flex flex-col gap-5 max-w-3xl">
            <div className="flex justify-between text-base font-bold">
              <span className="text-cyan-400">{leftLabel} (0%)</span>
              <span className="text-rose-400">{rightLabel} (100%)</span>
            </div>
            {(isLeader || revealed) && (
              <div className="bg-[#182030] border border-amber-500/40 rounded-lg p-3 text-sm text-amber-300">
                النسبة السرية للهدف: <span className="font-mono font-extrabold text-lg tabular-nums">{targetValue}%</span>
              </div>
            )}
            <div className="relative h-6 bg-[#0B0E14] rounded-lg border border-white/10 overflow-hidden">
              {(isLeader || revealed) && (
                <div
                  className="absolute top-0 bottom-0 w-3 bg-amber-400"
                  style={{ left: `calc(${targetValue}% - 6px)` }}
                />
              )}
              {Object.entries(guesses).map(([pid, val]) => {
                const pl = room.players.find((p) => p.id === pid);
                return (
                  <div
                    key={pid}
                    title={`${pl?.name || 'لاعب'}: ${val}%`}
                    className="absolute top-1 bottom-1 w-2.5 rounded-full border border-white/50"
                    style={{ left: `calc(${val}% - 5px)`, backgroundColor: pl?.color || '#38BDF8' }}
                  />
                );
              })}
            </div>
            {clueText && (
              <div className="text-center text-lg font-extrabold text-white bg-[#182030] py-3 rounded-lg border border-white/10">
                تلميح القائد: «{clueText}»
              </div>
            )}
            {isLeader ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!clueInput.trim()) return;
                  onAction('set_clue', { clue: clueInput.trim() });
                  setClueInput('');
                }}
                className="flex gap-2"
              >
                <input
                  value={clueInput}
                  onChange={(e) => setClueInput(e.target.value)}
                  placeholder="أنت القائد — اكتب تلميحاً يعبّر عن النسبة..."
                  className="flex-1 bg-[#0B0E14] border border-white/15 rounded-lg px-3 py-2 text-sm text-white"
                />
                <button type="submit" className="px-4 py-2 rounded-lg bg-amber-500 text-slate-950 font-bold text-sm cursor-pointer">
                  تثبيت التلميح
                </button>
              </form>
            ) : (
              <div className="flex flex-col gap-3">
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={dialValue}
                  onChange={(e) => setDialValue(Number(e.target.value))}
                  className="w-full accent-cyan-400"
                />
                <button
                  onClick={() => {
                    soundFx.playClick();
                    onAction('guess_dial', { value: dialValue });
                  }}
                  className="py-2.5 px-5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-sm cursor-pointer self-start"
                >
                  تثبيت مؤشري عند {dialValue}%
                </button>
              </div>
            )}
            {isHost && !revealed && (
              <button
                onClick={() => {
                  soundFx.playScore();
                  onAction('reveal_dial');
                }}
                className="py-2.5 px-5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm cursor-pointer self-start"
              >
                كشف النتيجة واحتساب النقاط
              </button>
            )}
          </div>
        );
      })()}

      {/* Mode 5: Black Stories */}
      {mode === 'black-stories' && (() => {
        const questions = (gs.questions as Array<{ id: string; senderName: string; text: string; tag: string }>) || [];
        return (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-[#121824] border border-white/10 rounded-xl p-5 flex flex-col gap-4">
              <h3 className="text-lg font-extrabold text-amber-400">{String(gs.title || 'لغز غامض')}</h3>
              <p className="text-sm text-white leading-relaxed">{String(gs.prompt || '')}</p>
              {(isHost || Boolean(gs.revealed)) && (
                <div className="bg-emerald-500/10 border border-emerald-400/30 rounded-lg p-3 text-sm text-emerald-300">
                  الحل السري: {String(gs.answer || '')}
                </div>
              )}
              {isHost && !gs.revealed && (
                <button
                  onClick={() => onAction('reveal_story')}
                  className="py-2 px-4 rounded-lg bg-amber-500 text-slate-950 font-bold text-sm cursor-pointer self-start"
                >
                  كشف الحل للجميع
                </button>
              )}
            </div>
            <div className="bg-[#121824] border border-white/10 rounded-xl p-5 flex flex-col gap-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!storyQ.trim()) return;
                  onAction('ask_story_q', { text: storyQ.trim() });
                  setStoryQ('');
                }}
                className="flex gap-2"
              >
                <input
                  value={storyQ}
                  onChange={(e) => setStoryQ(e.target.value)}
                  placeholder="اسأل سؤالاً إجابته نعم أو لا..."
                  className="flex-1 bg-[#0B0E14] border border-white/15 rounded-lg px-3 py-2 text-sm text-white"
                />
                <button type="submit" className="px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 font-bold text-sm cursor-pointer">
                  اسأل
                </button>
              </form>
              <div className="flex flex-col gap-2 max-h-64 overflow-y-auto">
                {questions.map((q) => (
                  <div key={q.id} className="bg-[#182030] border border-white/10 rounded-lg p-3 flex flex-col gap-2">
                    <div className="flex justify-between text-xs text-slate-400">
                      <span className="font-bold text-white">{q.senderName}</span>
                      <span className="text-amber-300 font-bold">{q.tag}</span>
                    </div>
                    <div className="text-sm text-slate-200">{q.text}</div>
                    {isHost && (
                      <div className="flex gap-2 text-xs">
                        {['نعم', 'لا', 'غير مهم'].map((tag) => (
                          <button
                            key={tag}
                            onClick={() => onAction('tag_story_q', { qId: q.id, tag })}
                            className="px-2.5 py-1 rounded bg-[#0B0E14] border border-white/10 hover:border-cyan-400 text-slate-200 cursor-pointer"
                          >
                            {tag}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Mode 6: Drawing (Fake Artist / Gartic Phone) */}
      {mode === 'drawing' && (() => {
        const isFake = gs.fakeArtistId === playerId;
        const votes = (gs.votes as Record<string, string>) || {};
        return (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="lg:col-span-2 bg-[#121824] border border-white/10 rounded-xl p-4 flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-bold">
                  {isFake ? (
                    <span className="text-rose-400">أنت الفنان المزيف — تظاهر بمعرفة الرسمة!</span>
                  ) : (
                    <span className="text-cyan-400">الموضوع المطلوب رسمه: {String(gs.topic || '')}</span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {['#06B6D4', '#F59E0B', '#EF4444', '#10B981', '#A855F7', '#FFFFFF'].map((col) => (
                    <button
                      key={col}
                      onClick={() => setBrushColor(col)}
                      className={`w-6 h-6 rounded-full border-2 cursor-pointer ${
                        brushColor === col ? 'border-white scale-110' : 'border-transparent'
                      }`}
                      style={{ backgroundColor: col }}
                    />
                  ))}
                  <button
                    onClick={() => onAction('clear_canvas')}
                    className="px-3 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs text-white cursor-pointer"
                  >
                    مسح اللوحة
                  </button>
                </div>
              </div>
              <canvas
                ref={canvasRef}
                width={720}
                height={380}
                onPointerDown={handleCanvasPointerDown}
                onPointerMove={handleCanvasPointerMove}
                onPointerUp={handleCanvasPointerUp}
                onPointerLeave={handleCanvasPointerUp}
                className="w-full h-[320px] rounded-lg border border-white/10 cursor-crosshair touch-none bg-[#0F1520]"
              />
            </div>

            <div className="bg-[#121824] border border-white/10 rounded-xl p-4 flex flex-col gap-3">
              <div className="text-sm font-bold text-white">صوّت لكشف الفنان المزيف</div>
              {room.players.map((p) => (
                <button
                  key={p.id}
                  onClick={() => onAction('cast_vote', { targetId: p.id })}
                  className={`p-2.5 rounded-lg border text-right flex justify-between items-center cursor-pointer ${
                    votes[playerId] === p.id
                      ? 'bg-rose-500/20 border-rose-400 text-white'
                      : 'bg-[#182030] border-white/10 text-slate-200'
                  }`}
                >
                  <span className="font-bold text-sm">{p.name}</span>
                  <span className="text-xs text-slate-400">تصويت</span>
                </button>
              ))}
            </div>
          </div>
        );
      })()}

      {/* Mode 7: Liar's Dice */}
      {mode === 'liars-dice' && (() => {
        const diceMap = (gs.diceMap as Record<string, number[]>) || {};
        const myDice = diceMap[playerId] || [];
        const currentBid = (gs.currentBid as { count: number; face: number; bidderName: string }) || {
          count: 2,
          face: 3,
          bidderName: 'بداية الجولة',
        };
        const revealedResult = String(gs.revealedResult || '');
        return (
          <div className="max-w-2xl bg-[#121824] border border-white/10 rounded-xl p-5 flex flex-col gap-5">
            <div>
              <div className="text-xs text-slate-400">نردك السري تحت الكوب</div>
              <div className="flex gap-3 mt-2">
                {myDice.map((d, idx) => (
                  <div
                    key={idx}
                    className="w-12 h-12 rounded-xl bg-[#182030] border border-amber-400/50 flex items-center justify-center text-2xl font-extrabold text-amber-300 font-mono"
                  >
                    {d}
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-[#182030] border border-white/10 rounded-lg p-4 flex items-center justify-between">
              <div>
                <div className="text-xs text-slate-400">المزايدة الحالية على الطاولة</div>
                <div className="text-lg font-extrabold text-white mt-0.5">
                  على الأقل <span className="text-cyan-400">{currentBid.count}</span> من الوجه{' '}
                  <span className="text-amber-400">({currentBid.face})</span>
                </div>
                <div className="text-xs text-slate-400 mt-0.5">بواسطة: {currentBid.bidderName}</div>
              </div>
              <button
                onClick={() => {
                  soundFx.playAlarm();
                  onAction('call_liar');
                }}
                className="px-5 py-2.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-white font-bold text-sm cursor-pointer"
              >
                كدّاب! اكشف النرد
              </button>
            </div>

            {revealedResult && (
              <div className="bg-emerald-500/15 border border-emerald-400/40 rounded-lg p-3 text-sm text-emerald-300 font-bold">
                {revealedResult}
              </div>
            )}

            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">العدد</label>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={bidCount}
                  onChange={(e) => setBidCount(Number(e.target.value))}
                  className="w-24 bg-[#0B0E14] border border-white/15 rounded-lg px-3 py-2 text-white font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">وجه النرد (1-6)</label>
                <input
                  type="number"
                  min={1}
                  max={6}
                  value={bidFace}
                  onChange={(e) => setBidFace(Number(e.target.value))}
                  className="w-24 bg-[#0B0E14] border border-white/15 rounded-lg px-3 py-2 text-white font-mono"
                />
              </div>
              <button
                onClick={() => {
                  soundFx.playClick();
                  onAction('place_bid', { count: bidCount, face: bidFace });
                }}
                className="px-5 py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-sm cursor-pointer"
              >
                رفع المزايدة
              </button>
            </div>
          </div>
        );
      })()}

      {/* Mode 8: Fibbage / Truth & Lies */}
      {mode === 'fibbage' && (() => {
        const lies = (gs.lies as Record<string, string>) || {};
        const votes = (gs.votes as Record<string, string>) || {};
        const revealed = Boolean(gs.revealed);
        const truth = String(gs.truth || '');
        const options = [
          { key: 'TRUTH', text: truth, author: 'الحقيقة الرسمية' },
          ...Object.entries(lies).map(([pid, text]) => ({
            key: pid,
            text,
            author: room.players.find((p) => p.id === pid)?.name || 'لاعب',
          })),
        ];
        return (
          <div className="max-w-3xl bg-[#121824] border border-white/10 rounded-xl p-6 flex flex-col gap-5">
            <div className="text-lg font-extrabold text-amber-300">{String(gs.prompt || '')}</div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!lieInput.trim()) return;
                soundFx.playClick();
                onAction('submit_lie', { lie: lieInput.trim() });
                setLieInput('');
              }}
              className="flex gap-2"
            >
              <input
                value={lieInput}
                onChange={(e) => setLieInput(e.target.value)}
                placeholder="ألّف تفسيراً مقنعاً لخداع اللاعبين..."
                className="flex-1 bg-[#0B0E14] border border-white/15 rounded-lg px-3 py-2 text-sm text-white"
              />
              <button type="submit" className="px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 font-bold text-sm cursor-pointer">
                إرسال التأليف
              </button>
            </form>

            <div className="flex flex-col gap-2.5">
              <div className="text-xs font-bold text-slate-400">اختر الإجابة التي تظنها صحيحة:</div>
              {options.map((opt) => (
                <button
                  key={opt.key}
                  onClick={() => {
                    soundFx.playClick();
                    onAction('vote_answer', { choice: opt.key });
                  }}
                  className={`p-3 rounded-lg border text-right flex justify-between items-center cursor-pointer ${
                    votes[playerId] === opt.key
                      ? 'bg-cyan-500/20 border-cyan-400 text-white'
                      : 'bg-[#182030] border-white/10 text-slate-200'
                  }`}
                >
                  <span className="text-sm font-semibold">{opt.text}</span>
                  {revealed && (
                    <span className={`text-xs font-bold ${opt.key === 'TRUTH' ? 'text-emerald-400' : 'text-amber-300'}`}>
                      {opt.author}
                    </span>
                  )}
                </button>
              ))}
            </div>

            {isHost && !revealed && (
              <button
                onClick={() => {
                  soundFx.playScore();
                  onAction('reveal_fibbage');
                }}
                className="py-2.5 px-5 rounded-lg bg-emerald-500 text-slate-950 font-bold text-sm cursor-pointer self-start"
              >
                كشف الحقيقة واحتساب النقاط
              </button>
            )}
          </div>
        );
      })()}
    </div>
  );
};
