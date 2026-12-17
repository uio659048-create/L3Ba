import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { RoomState } from '../../shared/types.ts';
import {
  buildCannonMesh,
  createThreeRig,
  makeFloorGridTexture,
  setupStudioLighting,
  startPacedLoop,
} from '../../three/engineUtils.ts';
import { soundFx } from '../../utils/soundFx.ts';

interface Props {
  room: RoomState;
  playerId: string;
  onMove: (p: { x: number; y: number; z: number; ry: number; extra?: Record<string, unknown> }) => void;
  onAction: (action: string, data?: Record<string, unknown>) => void;
  lastEvent: { action: string; playerId: string; data?: Record<string, unknown>; seq: number } | null;
}

export const TowerClash3D: React.FC<Props> = ({ room, playerId, onAction, lastEvent }) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const roomRef = useRef(room);
  roomRef.current = room;
  const onActionRef = useRef(onAction);
  onActionRef.current = onAction;

  const [selectedMat, setSelectedMat] = useState<'wood' | 'stone' | 'steel'>('stone');
  const selectedMatRef = useRef(selectedMat);
  selectedMatRef.current = selectedMat;

  const [aimZ, setAimZ] = useState(0);
  const [aimDist, setAimDist] = useState(18);
  const [dockOpen, setDockOpen] = useState(true);

  const me = room.players.find((p) => p.id === playerId);
  const myTeam = me?.team || 'A';
  const gs = room.gameState;
  const subPhase = String(gs.subPhase || 'build');
  const subTimer = Math.ceil(Number(gs.subTimer || 0));
  const blocksLeft = Number(me?.extra?.blocksLeft ?? 10);
  const coreA = (gs.coreA as { hp: number; maxHp: number }) || { hp: 100, maxHp: 100 };
  const coreB = (gs.coreB as { hp: number; maxHp: number }) || { hp: 100, maxHp: 100 };

  const pendingShotRef = useRef<{ fromX: number; fromZ: number; tx: number; tz: number } | null>(null);

  useEffect(() => {
    if (!lastEvent) return;
    if (lastEvent.action === 'cannon_fire') {
      soundFx.playCannon();
      const d = lastEvent.data || {};
      pendingShotRef.current = {
        fromX: Number(d.fromX || -12),
        fromZ: Number(d.fromZ || 0),
        tx: Number(d.tx || 18),
        tz: Number(d.tz || 0),
      };
    } else if (lastEvent.action === 'phase_destroy') {
      soundFx.playAlarm();
    }
  }, [lastEvent]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const rig = createThreeRig(container, {
      bgColor: 0x0f172a,
      fogColor: 0x0f172a,
      fogDensity: 0.012,
      cameraPos: [0, 20, 28],
    });
    const { scene, camera, renderer, isSoftwareGl } = rig;
    setupStudioLighting(scene, isSoftwareGl, {
      keyColor: 0xfef3c7,
      keyIntensity: 1.7,
      skyColor: 0x7dd3fc,
      groundColor: 0x1e293b,
      shadowBounds: 30,
    });

    // Floating Islands A (-18) and B (+18)
    const gridTexA = makeFloorGridTexture(renderer, '#1e293b', '#475569', '#f59e0b');
    gridTexA.repeat.set(4, 4);
    const gridTexB = makeFloorGridTexture(renderer, '#1e293b', '#475569', '#06b6d4');
    gridTexB.repeat.set(4, 4);

    const islandA = new THREE.Mesh(
      new THREE.BoxGeometry(16, 2.2, 16),
      new THREE.MeshStandardMaterial({ map: gridTexA, roughness: 0.65 })
    );
    islandA.position.set(-18, -1.1, 0);
    islandA.receiveShadow = true;
    scene.add(islandA);

    const islandB = new THREE.Mesh(
      new THREE.BoxGeometry(16, 2.2, 16),
      new THREE.MeshStandardMaterial({ map: gridTexB, roughness: 0.65 })
    );
    islandB.position.set(18, -1.1, 0);
    islandB.receiveShadow = true;
    scene.add(islandB);

    // Crystal Cores
    const coreGeo = new THREE.OctahedronGeometry(1.15, 0);
    const coreMeshA = new THREE.Mesh(
      coreGeo,
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 1.2, metalness: 0.7, roughness: 0.2 })
    );
    coreMeshA.position.set(-18, 1.6, 0);
    scene.add(coreMeshA);

    const coreMeshB = new THREE.Mesh(
      coreGeo,
      new THREE.MeshStandardMaterial({ color: 0x06b6d4, emissive: 0x06b6d4, emissiveIntensity: 1.2, metalness: 0.7, roughness: 0.2 })
    );
    coreMeshB.position.set(18, 1.6, 0);
    scene.add(coreMeshB);

    // Cannons
    const cannonA = buildCannonMesh('#F59E0B');
    cannonA.position.set(-11.5, 0, 0);
    scene.add(cannonA);

    const cannonB = buildCannonMesh('#06B6D4');
    cannonB.position.set(11.5, 0, 0);
    cannonB.rotation.y = Math.PI;
    scene.add(cannonB);

    // Click handler for Build / Destroy raycasting
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const onPointerDown = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);

      const curRoom = roomRef.current;
      const curMe = curRoom.players.find((p) => p.id === playerId);
      const team = curMe?.team || 'A';
      const curPhase = String(curRoom.gameState.subPhase || 'build');

      if (curPhase === 'build') {
        const targetIsland = team === 'A' ? islandA : islandB;
        const hits = raycaster.intersectObject(targetIsland, false);
        if (hits.length > 0) {
          const pt = hits[0].point;
          const gx = Math.round(pt.x / 1.6) * 1.6;
          const gz = Math.round(pt.z / 1.6) * 1.6;
          soundFx.playGrab();
          onActionRef.current('place_block', { mat: selectedMatRef.current, x: gx, y: 0.75, z: gz });
        }
      } else {
        const enemyIsland = team === 'A' ? islandB : islandA;
        const hits = raycaster.intersectObject(enemyIsland, false);
        if (hits.length > 0) {
          const pt = hits[0].point;
          onActionRef.current('fire_cannon', { tx: pt.x, ty: 1.4, tz: pt.z });
        }
      }
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);

    const blockMeshes = new Map<string, THREE.Mesh>();
    const blockGeo = new THREE.BoxGeometry(1.45, 1.45, 1.45);
    const matWood = new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.85 });
    const matStone = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.75, metalness: 0.15 });
    const matSteel = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.28, metalness: 0.85 });

    const projectiles: Array<{ mesh: THREE.Mesh; start: THREE.Vector3; end: THREE.Vector3; t: number }> = [];
    const ballGeo = new THREE.SphereGeometry(0.42, 12, 12);
    const ballMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xf97316, emissiveIntensity: 1.2 });

    const stopLoop = startPacedLoop(renderer, scene, camera, isSoftwareGl, (dt, elapsed) => {
      const curRoom = roomRef.current;
      const curGs = curRoom.gameState;

      coreMeshA.rotation.y = elapsed * 1.5;
      coreMeshB.rotation.y = -elapsed * 1.5;

      // Sync blocks
      const blocks =
        (curGs.blocks as Array<{ id: string; mat: string; x: number; y: number; z: number }>) || [];
      const seen = new Set<string>();
      for (const b of blocks) {
        seen.add(b.id);
        let m = blockMeshes.get(b.id);
        if (!m) {
          const mat = b.mat === 'steel' ? matSteel : b.mat === 'stone' ? matStone : matWood;
          m = new THREE.Mesh(blockGeo, mat);
          m.castShadow = true;
          m.receiveShadow = true;
          m.position.set(b.x, b.y, b.z);
          scene.add(m);
          blockMeshes.set(b.id, m);
        }
      }
      for (const [id, m] of blockMeshes.entries()) {
        if (!seen.has(id)) {
          scene.remove(m);
          blockMeshes.delete(id);
        }
      }

      // Spawn cannonball arc if event arrived
      if (pendingShotRef.current) {
        const s = pendingShotRef.current;
        pendingShotRef.current = null;
        const ball = new THREE.Mesh(ballGeo, ballMat);
        scene.add(ball);
        projectiles.push({
          mesh: ball,
          start: new THREE.Vector3(s.fromX, 1.8, s.fromZ),
          end: new THREE.Vector3(s.tx, 1.2, s.tz),
          t: 0,
        });
      }

      for (let i = projectiles.length - 1; i >= 0; i--) {
        const pr = projectiles[i];
        pr.t += dt * 1.7;
        const u = Math.min(1, pr.t);
        pr.mesh.position.lerpVectors(pr.start, pr.end, u);
        pr.mesh.position.y += Math.sin(u * Math.PI) * 9.5;
        if (u >= 1) {
          scene.remove(pr.mesh);
          projectiles.splice(i, 1);
        }
      }

      camera.lookAt(0, 1.5, 0);
    });

    return () => {
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      stopLoop();
      rig.dispose();
    };
  }, [playerId]);

  const fireManualCannon = () => {
    const tx = myTeam === 'A' ? aimDist : -aimDist;
    onAction('fire_cannon', { tx, ty: 1.4, tz: aimZ });
  };

  return (
    <div className="relative w-full h-full overflow-hidden rounded-xl border border-slate-800 bg-[#0f172a]">
      <div ref={mountRef} className="w-full h-full" />

      {/* Top Core Health Bars */}
      <div className="pointer-events-none absolute top-3 inset-x-3 flex items-center justify-between gap-4">
        <div className="bg-[#0B0E14]/92 border border-amber-500/40 px-3.5 py-2 rounded-lg text-xs min-w-[165px]">
          <div className="flex justify-between text-amber-300 font-bold mb-1">
            <span>الفريق الذهبي (A)</span>
            <span className="tabular-nums">{coreA.hp}%</span>
          </div>
          <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
            <div className="h-full bg-amber-400 transition-all" style={{ width: `${coreA.hp}%` }} />
          </div>
        </div>

        <div className="bg-[#0B0E14]/92 border border-slate-700 px-4 py-2 rounded-lg text-center">
          <div className="text-xs font-bold text-white">
            {subPhase === 'build' ? 'مرحلة البناء: انقر على جزيرتك لوضع القطع' : 'مرحلة القصف: انقر على جزيرة الخصم أو أطلق المدفع!'}
          </div>
          <div className="text-xs font-mono text-cyan-300 tabular-nums mt-0.5">{subTimer} ث</div>
        </div>

        <div className="bg-[#0B0E14]/92 border border-cyan-500/40 px-3.5 py-2 rounded-lg text-xs min-w-[165px]">
          <div className="flex justify-between text-cyan-300 font-bold mb-1">
            <span>الفريق الأزرق (B)</span>
            <span className="tabular-nums">{coreB.hp}%</span>
          </div>
          <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
            <div className="h-full bg-cyan-400 transition-all" style={{ width: `${coreB.hp}%` }} />
          </div>
        </div>
      </div>

      {/* Collapsible Bottom Control Dock */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5 z-10">
        <button
          type="button"
          onClick={() => setDockOpen((v) => !v)}
          className="px-3 py-1 rounded-md bg-[#0B0E14]/90 border border-slate-700 text-xs text-slate-300 hover:text-white cursor-pointer"
        >
          {dockOpen ? 'إخفاء أدوات البرج ▾' : 'إظهار أدوات البرج ▴'}
        </button>

        {dockOpen && (
          <div className="flex flex-wrap items-center justify-center gap-2.5 bg-[#0B0E14]/92 border border-slate-700/90 px-4 py-2.5 rounded-xl">
            {subPhase === 'build' ? (
              <>
                <span className="text-xs text-slate-300 tabular-nums">القطع المتبقية: {blocksLeft}</span>
                {(['wood', 'stone', 'steel'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setSelectedMat(m)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                      selectedMat === m ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                    }`}
                  >
                    {m === 'wood' ? 'خشب' : m === 'stone' ? 'حجر' : 'فولاذ'}
                  </button>
                ))}
              </>
            ) : (
              <>
                <label className="flex items-center gap-2 text-xs text-slate-300">
                  <span>انحراف</span>
                  <input
                    type="range"
                    min={-6}
                    max={6}
                    step={0.5}
                    value={aimZ}
                    onChange={(e) => setAimZ(Number(e.target.value))}
                    className="w-24 accent-amber-400"
                  />
                </label>
                <label className="flex items-center gap-2 text-xs text-slate-300">
                  <span>مدى</span>
                  <input
                    type="range"
                    min={13}
                    max={23}
                    step={0.5}
                    value={aimDist}
                    onChange={(e) => setAimDist(Number(e.target.value))}
                    className="w-24 accent-cyan-400"
                  />
                </label>
                <button
                  type="button"
                  onClick={fireManualCannon}
                  className="px-4 py-2 rounded-lg bg-red-500 hover:bg-red-400 text-white text-xs font-bold cursor-pointer"
                >
                  إطلاق قذيفة المدفع
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
