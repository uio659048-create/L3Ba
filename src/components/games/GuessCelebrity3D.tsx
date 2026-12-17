import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { RoomState } from '../../shared/types.ts';
import {
  buildCelebrityBustMesh,
  createThreeRig,
  makeFloorGridTexture,
  setupStudioLighting,
  startPacedLoop,
} from '../../three/engineUtils.ts';
import { soundFx } from '../../utils/soundFx.ts';

interface Props {
  room: RoomState;
  playerId: string;
  onAction: (action: string, data?: Record<string, unknown>) => void;
  lastEvent: { action: string; playerId: string; data?: Record<string, unknown>; seq: number } | null;
}

export const GuessCelebrity3D: React.FC<Props> = ({ room, playerId, onAction, lastEvent }) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const roomRef = useRef(room);
  roomRef.current = room;

  const [guessText, setGuessText] = useState('');
  const [feedback, setFeedback] = useState<string>('اقرأ التلميحات وخمّن المشهور قبل منافسيك!');
  const celebrateRef = useRef(0);

  const gs = room.gameState;
  const clues = (gs.clues as string[]) || [];
  const cluesRevealed = Number(gs.cluesRevealed || 1);
  const options = (gs.options as string[]) || [];
  const solvedBy = (gs.solvedBy as string[]) || [];
  const alreadySolved = solvedBy.includes(playerId);
  const roundNumber = Number(gs.roundNumber || 1);
  const totalRounds = Number(gs.totalRounds || 4);
  const roundTimer = Math.ceil(Number(gs.roundTimer || 0));
  const category = String(gs.category || 'مشاهير');
  const nationality = String(gs.nationality || '');
  const accentHex = String(gs.accentHex || '#F59E0B');
  const trait = String(gs.trait || 'crown');
  const celebrityName = String(gs.celebrityName || '');
  const revealAnswer = Boolean(gs.revealAnswer);

  useEffect(() => {
    if (!lastEvent) return;
    if (lastEvent.action === 'celebrity_guessed') {
      soundFx.playScore();
      celebrateRef.current = 2.5;
      setFeedback(`إجابة صحيحة! ${String(lastEvent.data?.name || 'لاعب')} خمّن المشهور بنجاح!`);
    } else if (lastEvent.action === 'celebrity_wrong' && lastEvent.playerId === playerId) {
      soundFx.playWrong();
      setFeedback('تخمين غير صحيح — انتظر التلميح التالي أو جرّب مجدداً!');
    }
  }, [lastEvent, playerId]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const rig = createThreeRig(container, {
      bgColor: 0x0b0816,
      fogColor: 0x0b0816,
      fogDensity: 0.025,
      cameraPos: [0, 4.2, 8.2],
    });
    const { scene, camera, renderer, isSoftwareGl } = rig;
    setupStudioLighting(scene, isSoftwareGl, { keyColor: 0xfef3c7, keyIntensity: 1.6, skyColor: 0x38bdf8, groundColor: 0x1e1b4b });

    // Stage floor
    const stageTex = makeFloorGridTexture(renderer, '#120f24', '#2e1065', '#f59e0b');
    stageTex.repeat.set(6, 6);
    const floor = new THREE.Mesh(
      new THREE.CylinderGeometry(7.5, 8.2, 0.4, 32),
      new THREE.MeshStandardMaterial({ map: stageTex, roughness: 0.35, metalness: 0.4 })
    );
    floor.position.y = -0.2;
    floor.receiveShadow = true;
    scene.add(floor);

    const bustGroup = buildCelebrityBustMesh('#F59E0B');
    scene.add(bustGroup);

    // Sweeping spotlights
    const spotL = new THREE.SpotLight(0x06b6d4, 5, 22, Math.PI / 6, 0.4);
    spotL.position.set(-5, 7, 4);
    scene.add(spotL);
    const spotR = new THREE.SpotLight(0xf59e0b, 5, 22, Math.PI / 6, 0.4);
    spotR.position.set(5, 7, 4);
    scene.add(spotR);

    // Orbiting question blocks
    const qGeo = new THREE.OctahedronGeometry(0.28, 0);
    const qMat = new THREE.MeshStandardMaterial({ color: 0xfde047, emissive: 0xf59e0b, emissiveIntensity: 0.9, metalness: 0.8, roughness: 0.2 });
    const qOrbs: THREE.Mesh[] = [];
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(qGeo, qMat);
      scene.add(m);
      qOrbs.push(m);
    }

    let pointerX = 0;
    const onMove = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerX = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
    };
    renderer.domElement.addEventListener('pointermove', onMove);

    const stopLoop = startPacedLoop(renderer, scene, camera, isSoftwareGl, (dt, elapsed) => {
      const boostSpin = celebrateRef.current > 0 ? 4.5 : 0.7;
      if (celebrateRef.current > 0) celebrateRef.current = Math.max(0, celebrateRef.current - dt);

      bustGroup.rotation.y += dt * boostSpin;
      bustGroup.position.y = Math.sin(elapsed * 2) * 0.08;

      qOrbs.forEach((orb, idx) => {
        const a = elapsed * 1.1 + (idx / qOrbs.length) * Math.PI * 2;
        orb.position.set(Math.cos(a) * 2.6, 2.2 + Math.sin(elapsed * 2 + idx) * 0.6, Math.sin(a) * 2.6);
        orb.rotation.y = elapsed * 2;
      });

      camera.position.x = THREE.MathUtils.damp(camera.position.x, pointerX * 2.2, 4, dt);
      camera.lookAt(0, 2.1, 0);
    });

    return () => {
      renderer.domElement.removeEventListener('pointermove', onMove);
      stopLoop();
      rig.dispose();
    };
  }, []);

  const submitGuess = (value: string) => {
    const trimmed = value.trim();
    if (!trimmed || alreadySolved) return;
    onAction('guess_celebrity', { guess: trimmed });
    setGuessText('');
  };

  return (
    <div className="relative w-full h-full overflow-hidden rounded-xl border border-slate-800 bg-[#0b0816] grid grid-cols-1 lg:grid-cols-12">
      {/* Left/Main 3D Spotlight Stage */}
      <div className="relative lg:col-span-7 min-h-[300px]">
        <div ref={mountRef} className="w-full h-full" />
        <div className="pointer-events-none absolute top-3 inset-x-3 flex items-center justify-between">
          <div className="bg-[#0B0E14]/90 border border-amber-500/40 px-3.5 py-2 rounded-lg text-xs text-amber-300 font-bold tabular-nums">
            الجولة {roundNumber} / {totalRounds} · {roundTimer} ث
          </div>
          <div className="bg-[#0B0E14]/90 border border-slate-700 px-3.5 py-2 rounded-lg text-xs text-slate-200">
            التصنيف: {category} · {nationality}
          </div>
        </div>
        {(revealAnswer || alreadySolved) && (
          <div className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 bg-emerald-950/95 border border-emerald-400/50 px-5 py-2.5 rounded-xl text-center">
            <div className="text-xs text-emerald-300">الشخصية هي</div>
            <div className="text-lg font-extrabold text-white">{celebrityName}</div>
          </div>
        )}
      </div>

      {/* Right Interactive Clues & Guessing Panel */}
      <div className="lg:col-span-5 bg-[#101420] border-t lg:border-t-0 lg:border-r border-slate-800 p-4 flex flex-col justify-between gap-3 overflow-y-auto">
        <div className="space-y-3">
          {/* Stylized Mystery Silhouette Card */}
          <div className="flex items-center gap-3 p-3 rounded-xl bg-[#0B0E14] border border-slate-800">
            <div
              className="w-14 h-14 rounded-xl flex items-center justify-center shrink-0 border border-white/10 text-xl font-extrabold"
              style={{ backgroundColor: `${accentHex}22`, color: accentHex }}
            >
              {alreadySolved || revealAnswer ? '★' : trait === 'ball' ? '⚽' : trait === 'mic' ? '🎤' : trait === 'atom' ? '⚛' : trait === 'rocket' ? '🚀' : '🎬'}
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-white">
                {alreadySolved || revealAnswer ? celebrityName : 'شخصية غامضة تحت الأضواء'}
              </div>
              <div className="text-xs text-slate-400 truncate">{feedback}</div>
            </div>
          </div>

          {/* Progressive Clues */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>التلميحات المكشوفة ({cluesRevealed} / 4)</span>
              {cluesRevealed < 4 && (
                <button
                  type="button"
                  onClick={() => onAction('reveal_clue')}
                  className="text-amber-400 hover:text-amber-300 font-semibold cursor-pointer"
                >
                  كشف تلميح إضافي
                </button>
              )}
            </div>
            {clues.map((c, idx) => {
              const unlocked = idx < cluesRevealed || alreadySolved;
              return (
                <div
                  key={idx}
                  className={`px-3 py-2 rounded-lg border text-xs ${
                    unlocked
                      ? 'bg-slate-900/90 border-slate-700 text-slate-100'
                      : 'bg-slate-950/60 border-slate-800/60 text-slate-600'
                  }`}
                >
                  {unlocked ? `${idx + 1}. ${c}` : `${idx + 1}. تلميح مقفل — سينكشف بعد قليل`}
                </div>
              );
            })}
          </div>

          {/* 4 Quick Choices */}
          <div className="space-y-1.5">
            <div className="text-xs text-slate-400">اختيار سريع:</div>
            <div className="grid grid-cols-2 gap-2">
              {options.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  disabled={alreadySolved}
                  onClick={() => submitGuess(opt)}
                  className="px-3 py-2.5 rounded-lg bg-slate-800 hover:bg-amber-500 hover:text-slate-950 disabled:opacity-50 text-xs font-bold text-slate-100 transition-colors cursor-pointer"
                >
                  {opt}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Manual Input + Host Next */}
        <div className="space-y-2 pt-2 border-t border-slate-800">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitGuess(guessText);
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={guessText}
              disabled={alreadySolved}
              onChange={(e) => setGuessText(e.target.value)}
              placeholder="أو اكتب اسم المشهور هنا..."
              className="flex-1 px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-amber-400"
            />
            <button
              type="submit"
              disabled={alreadySolved || !guessText.trim()}
              className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 text-xs font-bold cursor-pointer"
            >
              تخمين
            </button>
          </form>
          {room.hostId === playerId && (
            <button
              type="button"
              onClick={() => onAction('next_celebrity')}
              className="w-full py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 cursor-pointer"
            >
              الانتقال للمشهور التالي ←
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
