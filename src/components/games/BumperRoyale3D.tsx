import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { RoomState } from '../../shared/types.ts';
import {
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

function buildBumperPod(colorHex: string): THREE.Group {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.25, metalness: 0.65 });
  const rubberMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.85, metalness: 0.1 });

  const bumperRing = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.24, 12, 24), rubberMat);
  bumperRing.rotation.x = Math.PI / 2;
  bumperRing.position.y = 0.26;
  bumperRing.castShadow = true;

  const hull = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.72, 0.52, 16), bodyMat);
  hull.position.y = 0.42;
  hull.castShadow = true;

  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.32, 14, 12), new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.2 }));
  dome.position.set(0, 0.8, 0.06);

  const booster = new THREE.Mesh(
    new THREE.ConeGeometry(0.18, 0.4, 10),
    new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 1.5 })
  );
  booster.rotation.x = -Math.PI / 2;
  booster.position.set(0, 0.42, -0.78);

  g.add(bumperRing, hull, dome, booster);
  return g;
}

export const BumperRoyale3D: React.FC<Props> = ({ room, playerId, onMove, onAction, lastEvent }) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const roomRef = useRef(room);
  roomRef.current = room;
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;
  const onActionRef = useRef(onAction);
  onActionRef.current = onAction;

  const keysRef = useRef<Record<string, boolean>>({});
  const dashReqRef = useRef(false);
  const [dockOpen, setDockOpen] = useState(true);
  const [statusText, setStatusText] = useState('ادفع خصومك خارج الحلبة السداسية! (Space للاندفاع التوربيني)');

  useEffect(() => {
    if (!lastEvent) return;
    if (lastEvent.action === 'bumper_fall') {
      soundFx.playWrong();
      setStatusText(`سقط ${String(lastEvent.data?.name || 'متسابق')} خارج الحلبة!`);
    } else if (lastEvent.action === 'bumper_dash') {
      soundFx.playBoost();
    }
  }, [lastEvent]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (document.activeElement?.tagName === 'INPUT') return;
      keysRef.current[e.code] = true;
      if (e.code === 'Space') dashReqRef.current = true;
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current[e.code] = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const rig = createThreeRig(container, {
      bgColor: 0x091022,
      fogColor: 0x091022,
      fogDensity: 0.015,
      cameraPos: [0, 16, 20],
    });
    const { scene, camera, renderer, isSoftwareGl } = rig;
    setupStudioLighting(scene, isSoftwareGl, { keyColor: 0xfef3c7, keyIntensity: 1.7, skyColor: 0x38bdf8, groundColor: 0x1e293b });

    const floorTex = makeFloorGridTexture(renderer, '#111827', '#1e293b', '#06b6d4');
    floorTex.repeat.set(6, 6);
    const platform = new THREE.Mesh(
      new THREE.CylinderGeometry(13.5, 12.2, 1.4, 6),
      new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.35, metalness: 0.45 })
    );
    platform.position.y = -0.7;
    platform.receiveShadow = true;
    scene.add(platform);

    const ringBorder = new THREE.Mesh(
      new THREE.TorusGeometry(13.5, 0.22, 10, 6),
      new THREE.MeshStandardMaterial({ color: 0x06b6d4, emissive: 0x06b6d4, emissiveIntensity: 1.4 })
    );
    ringBorder.rotation.x = Math.PI / 2;
    ringBorder.position.y = 0.05;
    scene.add(ringBorder);

    const podMeshes = new Map<string, THREE.Group>();
    const meStart = roomRef.current.players.find((p) => p.id === playerId);
    const pos = new THREE.Vector3(meStart?.x ?? 0, 0, meStart?.z ?? 7);
    const vel = new THREE.Vector3(0, 0, 0);
    let ry = 0;
    let dashCd = 0;
    let fallen = false;
    let lastSend = 0;

    const stopLoop = startPacedLoop(renderer, scene, camera, isSoftwareGl, (dt, elapsed) => {
      const curRoom = roomRef.current;
      const radius = Number(curRoom.gameState.arenaRadius || 13.5);
      const scaleRatio = radius / 13.5;
      platform.scale.set(scaleRatio, 1, scaleRatio);
      ringBorder.scale.set(scaleRatio, scaleRatio, 1);

      dashCd = Math.max(0, dashCd - dt);
      if (!fallen) {
        const keys = keysRef.current;
        let mx = 0;
        let mz = 0;
        if (keys['KeyW'] || keys['ArrowUp']) mz -= 1;
        if (keys['KeyS'] || keys['ArrowDown']) mz += 1;
        if (keys['KeyA'] || keys['ArrowLeft']) mx -= 1;
        if (keys['KeyD'] || keys['ArrowRight']) mx += 1;

        if (mx !== 0 || mz !== 0) {
          const l = Math.hypot(mx, mz);
          vel.x += (mx / l) * 24 * dt;
          vel.z += (mz / l) * 24 * dt;
          ry = Math.atan2(mx, mz);
        }
        if (dashReqRef.current && dashCd <= 0) {
          dashReqRef.current = false;
          dashCd = 1.6;
          vel.x += Math.sin(ry) * 16;
          vel.z += Math.cos(ry) * 16;
          onActionRef.current('bumper_dash');
        } else {
          dashReqRef.current = false;
        }

        // Check bumper collisions with other pods
        for (const other of curRoom.players) {
          if (other.id === playerId || !other.extra?.alive) continue;
          const dx = pos.x - other.x;
          const dz = pos.z - other.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 1.8 && dist > 0.01) {
            const push = (1.8 - dist) * 14;
            vel.x += (dx / dist) * push;
            vel.z += (dz / dist) * push;
            soundFx.playGrab();
          }
        }

        vel.multiplyScalar(Math.exp(-3.2 * dt));
        pos.addScaledVector(vel, dt);

        if (Math.hypot(pos.x, pos.z) > radius + 0.5) {
          fallen = true;
          onActionRef.current('bumper_fall');
        }
      } else {
        pos.y -= 18 * dt;
      }

      if (elapsed - lastSend > 0.05) {
        lastSend = elapsed;
        onMoveRef.current({ x: pos.x, y: pos.y, z: pos.z, ry });
      }

      const seen = new Set<string>();
      for (const p of curRoom.players) {
        seen.add(p.id);
        let m = podMeshes.get(p.id);
        if (!m) {
          m = buildBumperPod(p.color);
          scene.add(m);
          podMeshes.set(p.id, m);
        }
        m.visible = p.extra?.alive !== false || p.id === playerId;
        if (p.id === playerId) {
          m.position.copy(pos);
          m.rotation.y = ry;
        } else {
          m.position.x = THREE.MathUtils.damp(m.position.x, p.x, 12, dt);
          m.position.y = THREE.MathUtils.damp(m.position.y, p.y, 12, dt);
          m.position.z = THREE.MathUtils.damp(m.position.z, p.z, 12, dt);
          m.rotation.y = p.ry;
        }
      }
      for (const [id, m] of podMeshes.entries()) {
        if (!seen.has(id)) {
          scene.remove(m);
          podMeshes.delete(id);
        }
      }

      camera.lookAt(0, 0, 0);
    });

    return () => {
      stopLoop();
      rig.dispose();
    };
  }, [playerId]);

  const aliveCount = room.players.filter((p) => p.extra?.alive !== false).length;

  return (
    <div className="relative w-full h-full overflow-hidden rounded-xl border border-slate-800 bg-[#091022]">
      <div ref={mountRef} className="w-full h-full" />

      <div className="pointer-events-none absolute top-3 inset-x-3 flex items-center justify-between gap-2">
        <div className="bg-[#0B0E14]/90 border border-slate-700 px-4 py-2 rounded-lg text-xs text-slate-200">
          {statusText}
        </div>
        <div className="bg-[#0B0E14]/90 border border-slate-700 px-3.5 py-2 rounded-lg text-xs text-cyan-300 font-bold tabular-nums">
          المتبقون: {aliveCount} / {room.players.length}
        </div>
      </div>

      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5 z-10">
        <button
          type="button"
          onClick={() => setDockOpen((v) => !v)}
          className="px-3 py-1 rounded-md bg-[#0B0E14]/90 border border-slate-700 text-xs text-slate-300 hover:text-white cursor-pointer"
        >
          {dockOpen ? 'إخفاء أزرار الحلبة ▾' : 'إظهار أزرار الحلبة ▴'}
        </button>

        {dockOpen && (
          <div className="flex items-center gap-2 bg-[#0B0E14]/92 border border-slate-700/90 px-4 py-2.5 rounded-xl">
            <button
              type="button"
              onClick={() => {
                dashReqRef.current = true;
              }}
              className="px-5 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold cursor-pointer"
            >
              اندفاع توربيني (Space)
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
