import React, { useState } from 'react';
import type { RoomState } from '../shared/types.ts';
import { getClassicGameById } from '../shared/classicGamesCatalog.ts';
import { soundFx } from '../utils/soundFx.ts';

interface Props {
  room: RoomState;
  playerId: string;
  onAction: (action: string, data?: Record<string, unknown>) => void;
}

export const ClassicGameArena: React.FC<Props> = ({ room, playerId, onAction }) => {
  const meta = getClassicGameById(room.gameId);
  const gs = room.gameState;
  const cMode = String(gs.classicMode || meta?.classicMode || 'xo');

  const [abName, setAbName] = useState('');
  const [abAnimal, setAbAnimal] = useState('');
  const [abPlant, setAbPlant] = useState('');
  const [abObject, setAbObject] = useState('');
  const [abCountry, setAbCountry] = useState('');

  const myIndex = room.players.findIndex((p) => p.id === playerId);

  return (
    <div className="w-full h-full overflow-y-auto bg-[#0B0E14] p-5 md:p-7 flex flex-col gap-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <div className="text-xs text-amber-400 font-semibold">
            ألعاب تقليدية · {meta?.playersLabel || 'متعددة اللاعبين'}
          </div>
          <h2 className="text-2xl font-extrabold text-white mt-0.5">{meta?.titleAr || room.gameId}</h2>
          <p className="text-xs text-slate-400 mt-1">{meta?.descriptionAr}</p>
        </div>
        <div className="text-left">
          <div className="text-xs text-slate-400">الوقت المتبقي</div>
          <div className="text-2xl font-mono font-bold text-cyan-400 tabular-nums">
            {Math.ceil(room.matchTimer)}s
          </div>
        </div>
      </div>

      {/* 1. XO / Tic-Tac-Toe */}
      {cMode === 'xo' && (() => {
        const board = (gs.board as string[]) || Array(9).fill('');
        const winLine = (gs.winLine as number[]) || [];
        const roundWinner = String(gs.roundWinner || '');
        const maxActive = Math.min(2, room.players.length);
        const turnIdx = Number(gs.turnIdx || 0) % Math.max(1, maxActive);
        const activePlayer = room.players[turnIdx];
        const isMyTurn = maxActive < 2 || myIndex === turnIdx;
        return (
          <div className="max-w-lg mx-auto w-full bg-[#121824] border border-white/10 rounded-2xl p-6 flex flex-col items-center gap-5">
            <div className="text-sm font-bold text-center">
              {roundWinner ? (
                <span className="text-emerald-400 text-base">{roundWinner}</span>
              ) : (
                <span className="text-slate-200">
                  دور: <span className="text-cyan-400 font-extrabold">{activePlayer?.name || 'اللاعب'}</span> (
                  {turnIdx === 0 ? 'X' : 'O'}){isMyTurn ? ' — دورك الآن!' : ''}
                </span>
              )}
            </div>

            <div className="grid grid-cols-3 gap-3 w-72 h-72">
              {board.map((cell, idx) => {
                const isWin = winLine.includes(idx);
                return (
                  <button
                    key={idx}
                    disabled={Boolean(roundWinner) || cell !== '' || !isMyTurn}
                    onClick={() => {
                      soundFx.playClick();
                      onAction('xo_move', { index: idx });
                    }}
                    className={`rounded-xl border text-4xl font-extrabold font-mono flex items-center justify-center transition cursor-pointer ${
                      isWin
                        ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                        : cell === 'X'
                          ? 'bg-[#182030] border-cyan-500/40 text-cyan-400'
                          : cell === 'O'
                            ? 'bg-[#182030] border-amber-500/40 text-amber-400'
                            : 'bg-[#0B0E14] border-white/10 hover:border-white/30 text-white'
                    }`}
                  >
                    {cell}
                  </button>
                );
              })}
            </div>

            {roundWinner && (
              <button
                onClick={() => {
                  soundFx.playScore();
                  onAction('classic_next_round');
                }}
                className="px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-sm cursor-pointer"
              >
                جولة جديدة (XO)
              </button>
            )}
          </div>
        );
      })()}

      {/* 2. Connect 4 */}
      {cMode === 'connect4' && (() => {
        const grid = (gs.grid as number[]) || Array(42).fill(-1);
        const roundWinner = String(gs.roundWinner || '');
        const maxActive = Math.min(2, room.players.length);
        const turnIdx = Number(gs.turnIdx || 0) % Math.max(1, maxActive);
        const activePlayer = room.players[turnIdx];
        const isMyTurn = maxActive < 2 || myIndex === turnIdx;
        return (
          <div className="max-w-xl mx-auto w-full bg-[#121824] border border-white/10 rounded-2xl p-5 flex flex-col items-center gap-4">
            <div className="text-sm font-bold text-center">
              {roundWinner ? (
                <span className="text-emerald-400 text-base">{roundWinner}</span>
              ) : (
                <span className="text-slate-200">
                  دور: <span className={turnIdx === 0 ? 'text-amber-400' : 'text-rose-400'}>{activePlayer?.name}</span>
                  {isMyTurn ? ' — اختر عموداً لإسقاط القرص' : ' — انتظر دور الخصم'}
                </span>
              )}
            </div>

            {/* Column drop buttons */}
            <div className="grid grid-cols-7 gap-2 w-full max-w-md">
              {[0, 1, 2, 3, 4, 5, 6].map((col) => (
                <button
                  key={col}
                  disabled={Boolean(roundWinner) || !isMyTurn || grid[col] !== -1}
                  onClick={() => {
                    soundFx.playGrab();
                    onAction('c4_drop', { col });
                  }}
                  className="py-1.5 rounded-lg bg-[#182030] hover:bg-cyan-500 hover:text-slate-950 disabled:opacity-40 text-xs font-bold text-cyan-300 border border-white/10 cursor-pointer"
                >
                  ↓
                </button>
              ))}
            </div>

            {/* 6x7 Grid */}
            <div className="grid grid-cols-7 gap-2 w-full max-w-md bg-[#0B0E14] p-3 rounded-2xl border border-white/15">
              {grid.map((val, i) => (
                <button
                  key={i}
                  disabled={Boolean(roundWinner) || !isMyTurn}
                  onClick={() => {
                    soundFx.playGrab();
                    onAction('c4_drop', { col: i % 7 });
                  }}
                  className={`aspect-square rounded-full border transition cursor-pointer ${
                    val === 0
                      ? 'bg-amber-400 border-amber-200'
                      : val === 1
                        ? 'bg-rose-500 border-rose-300'
                        : 'bg-[#151D2B] border-white/10 hover:border-white/25'
                  }`}
                />
              ))}
            </div>

            {roundWinner && (
              <button
                onClick={() => {
                  soundFx.playScore();
                  onAction('classic_next_round');
                }}
                className="px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-sm cursor-pointer"
              >
                جولة جديدة
              </button>
            )}
          </div>
        );
      })()}

      {/* 3. Rock Paper Scissors */}
      {cMode === 'rps' && (() => {
        const picks = (gs.picks as Record<string, string>) || {};
        const revealed = Boolean(gs.revealed);
        const myPick = picks[playerId];
        const labels: Record<string, string> = {
          rock: 'حجر ✊',
          paper: 'ورقة ✋',
          scissors: 'مقص ✌️',
        };
        return (
          <div className="max-w-2xl mx-auto w-full bg-[#121824] border border-white/10 rounded-2xl p-6 flex flex-col gap-5">
            <div className="text-sm text-slate-300 font-bold">
              الجولة {Number(gs.round || 1)} · اختر حركتك الآن
            </div>

            <div className="grid grid-cols-3 gap-3">
              {(['rock', 'paper', 'scissors'] as const).map((choice) => (
                <button
                  key={choice}
                  disabled={revealed}
                  onClick={() => {
                    soundFx.playClick();
                    onAction('rps_pick', { pick: choice });
                  }}
                  className={`py-5 px-4 rounded-2xl border text-lg font-extrabold transition cursor-pointer ${
                    myPick === choice
                      ? 'bg-cyan-500/20 border-cyan-400 text-white'
                      : 'bg-[#182030] border-white/10 hover:border-white/30 text-slate-200'
                  }`}
                >
                  {labels[choice]}
                </button>
              ))}
            </div>

            {revealed && (
              <div className="flex flex-col gap-3">
                <div className="text-base font-extrabold text-emerald-400">{String(gs.roundSummary || '')}</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {room.players.map((p) => (
                    <div key={p.id} className="bg-[#182030] border border-white/10 rounded-xl px-4 py-2.5 flex justify-between text-sm">
                      <span className="font-bold text-white">{p.name}</span>
                      <span className="text-amber-300 font-bold">{labels[picks[p.id]] || '—'}</span>
                    </div>
                  ))}
                </div>
                <button
                  onClick={() => {
                    soundFx.playScore();
                    onAction('classic_next_round');
                  }}
                  className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-sm self-start cursor-pointer"
                >
                  جولة جديدة ←
                </button>
              </div>
            )}
          </div>
        );
      })()}

      {/* 4. Autobees Complete (اسم حيوان نبات جماد بلد) */}
      {cMode === 'autobees' && (() => {
        const letter = String(gs.letter || 'أ');
        const subs =
          (gs.submissions as Record<string, { name: string; animal: string; plant: string; object: string; country: string }>) || {};
        const revealed = Boolean(gs.revealed);
        const alreadySubmitted = Boolean(subs[playerId]);
        return (
          <div className="max-w-3xl mx-auto w-full bg-[#121824] border border-white/10 rounded-2xl p-6 flex flex-col gap-5">
            <div className="flex items-center justify-between">
              <div className="text-sm text-slate-300 font-bold">الجولة {Number(gs.round || 1)}</div>
              <div className="px-5 py-2 rounded-xl bg-amber-500/20 border border-amber-400 text-2xl font-extrabold text-amber-300">
                الحرف: {letter}
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                soundFx.playScore();
                onAction('autobees_submit', {
                  name: abName,
                  animal: abAnimal,
                  plant: abPlant,
                  object: abObject,
                  country: abCountry,
                });
              }}
              className="grid grid-cols-1 sm:grid-cols-5 gap-3"
            >
              <input
                value={abName}
                onChange={(e) => setAbName(e.target.value)}
                disabled={alreadySubmitted}
                placeholder={`اسم (${letter})`}
                className="bg-[#0B0E14] border border-white/15 rounded-xl px-3 py-2.5 text-sm text-white"
              />
              <input
                value={abAnimal}
                onChange={(e) => setAbAnimal(e.target.value)}
                disabled={alreadySubmitted}
                placeholder={`حيوان (${letter})`}
                className="bg-[#0B0E14] border border-white/15 rounded-xl px-3 py-2.5 text-sm text-white"
              />
              <input
                value={abPlant}
                onChange={(e) => setAbPlant(e.target.value)}
                disabled={alreadySubmitted}
                placeholder={`نبات (${letter})`}
                className="bg-[#0B0E14] border border-white/15 rounded-xl px-3 py-2.5 text-sm text-white"
              />
              <input
                value={abObject}
                onChange={(e) => setAbObject(e.target.value)}
                disabled={alreadySubmitted}
                placeholder={`جماد (${letter})`}
                className="bg-[#0B0E14] border border-white/15 rounded-xl px-3 py-2.5 text-sm text-white"
              />
              <input
                value={abCountry}
                onChange={(e) => setAbCountry(e.target.value)}
                disabled={alreadySubmitted}
                placeholder={`بلد (${letter})`}
                className="bg-[#0B0E14] border border-white/15 rounded-xl px-3 py-2.5 text-sm text-white"
              />
              <button
                type="submit"
                disabled={alreadySubmitted}
                className="sm:col-span-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-extrabold text-sm cursor-pointer"
              >
                {alreadySubmitted ? 'تم تثبيت إجاباتك!' : 'أتوبيس كومبليت! (تثبيت الإجابات)'}
              </button>
            </form>

            {revealed && (
              <div className="flex flex-col gap-3 border-t border-white/10 pt-4">
                <div className="text-xs font-bold text-cyan-400">إجابات اللاعبين</div>
                {Object.entries(subs).map(([pid, s]) => {
                  const p = room.players.find((pl) => pl.id === pid);
                  return (
                    <div key={pid} className="bg-[#182030] border border-white/10 rounded-xl p-3 text-xs flex flex-wrap gap-3 justify-between">
                      <span className="font-bold text-amber-300">{p?.name || 'لاعب'}:</span>
                      <span>{s.name || '—'} · {s.animal || '—'} · {s.plant || '—'} · {s.object || '—'} · {s.country || '—'}</span>
                    </div>
                  );
                })}
                <button
                  onClick={() => {
                    setAbName('');
                    setAbAnimal('');
                    setAbPlant('');
                    setAbObject('');
                    setAbCountry('');
                    onAction('classic_next_round');
                  }}
                  className="px-5 py-2 rounded-xl bg-amber-500 text-slate-950 font-bold text-xs self-start cursor-pointer"
                >
                  حرف جديد ←
                </button>
              </div>
            )}
          </div>
        );
      })()}

      {/* 5. Memory Match */}
      {cMode === 'memory' && (() => {
        const deck = (gs.deck as Array<{ idx: number; sym: string; matched: boolean }>) || [];
        const flipped = (gs.flipped as number[]) || [];
        const turnIdx = Number(gs.turnIdx || 0) % Math.max(1, room.players.length);
        const activePlayer = room.players[turnIdx];
        const isMyTurn = myIndex === turnIdx;
        return (
          <div className="max-w-lg mx-auto w-full bg-[#121824] border border-white/10 rounded-2xl p-6 flex flex-col items-center gap-4">
            <div className="text-sm font-bold text-slate-200">
              دور: <span className="text-cyan-400">{activePlayer?.name}</span> {isMyTurn ? '(دورك!)' : ''}
            </div>
            <div className="grid grid-cols-4 gap-3 w-80">
              {deck.map((card) => {
                const open = card.matched || flipped.includes(card.idx);
                return (
                  <button
                    key={card.idx}
                    disabled={open || !isMyTurn}
                    onClick={() => {
                      soundFx.playClick();
                      onAction('memory_flip', { idx: card.idx });
                    }}
                    className={`aspect-square rounded-xl border text-2xl font-bold flex items-center justify-center transition cursor-pointer ${
                      card.matched
                        ? 'bg-emerald-500/20 border-emerald-400'
                        : open
                          ? 'bg-cyan-500/20 border-cyan-400'
                          : 'bg-[#182030] border-white/10 hover:border-white/30 text-slate-500'
                    }`}
                  >
                    {open ? card.sym : '؟'}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* 6. Quick Math Duel */}
      {cMode === 'math' && (() => {
        const options = (gs.options as number[]) || [];
        const lastSolver = String(gs.lastSolver || '');
        return (
          <div className="max-w-lg mx-auto w-full bg-[#121824] border border-white/10 rounded-2xl p-6 flex flex-col items-center gap-5">
            <div className="text-xs text-slate-400">السؤال رقم {Number(gs.qIndex || 1)}</div>
            <div className="text-4xl font-extrabold font-mono text-amber-300 bg-[#0B0E14] px-8 py-5 rounded-2xl border border-white/10">
              {String(gs.question || '—')}
            </div>
            {lastSolver && <div className="text-xs font-bold text-emerald-400">{lastSolver}</div>}
            <div className="grid grid-cols-2 gap-3 w-full">
              {options.map((opt) => (
                <button
                  key={opt}
                  onClick={() => {
                    soundFx.playClick();
                    onAction('math_answer', { choice: opt });
                  }}
                  className="py-4 rounded-xl bg-[#182030] hover:bg-cyan-500 hover:text-slate-950 border border-white/15 font-mono text-2xl font-extrabold text-white transition cursor-pointer"
                >
                  {opt}
                </button>
              ))}
            </div>
          </div>
        );
      })()}
    </div>
  );
};
