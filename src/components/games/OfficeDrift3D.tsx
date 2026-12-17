import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { RoomState } from '../../shared/types.ts';
import {
  buildOfficeChairRacerMesh,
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

const WAYPOINTS = [
  { x: 0, z: -22 },
  { x: 24, z: -22 },
  { x: 24, z: 22 },
  { x: -24, z: 22 },
  { x: -24, z: -22 },
  { x: 0, z: -22 },
];

export const OfficeDrift3D: React.FC<Props> = ({ room, playerId, onMove, onAction, lastEvent }) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const roomRef = useRef(room);
  roomRef.current = room;
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;
  const onActionRef = useRef(onAction);
  onActionRef.current = onAction;

  const keysRef = useRef<Record<string, boolean>>({});
  const [dockOpen, setDockOpen] = useState(true);
  const [hudStats, setHudStats] = useState({ speed: 0, lap: 1, boost: 100, cp: 0 });

  useEffect(() => {
    if (!lastEvent) return;
    if (lastEvent.action === 'racer_finished') {
      soundFx.playScore();
    } else if (lastEvent.action === 'grapple_pulse') {
      soundFx.playBoost();
    }
  }, [lastEvent]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (document.activeElement?.tagName === 'INPUT') return;
      keysRef.current[e.code] = true;
      if (e.code === 'KeyE') {
        soundFx.playGrab();
        onActionRef.current('use_grapple');
      }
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
      bgColor: 0xdbeafe,
      fogColor: 0xdbeafe,
      fogDensity: 0.008,
      cameraPos: [0, 12, 30],
    });
    const { scene, camera, renderer, isSoftwareGl } = rig;
    setupStudioLighting(scene, isSoftwareGl, {
      keyColor: 0xfffbeb,
      keyIntensity: 1.7,
      skyColor: 0x93c5fd,
      groundColor: 0x78350f,
      shadowBounds: 38,
    });

    // Giant office wood floor
    const woodTex = makeFloorGridTexture(renderer, '#9a6b41', '#7c532f', '#b45309');
    woodTex.repeat.set(16, 16);
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(90, 90),
      new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.35, metalness: 0.05 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    // Track inner island (Giant corporate cubicles & desks!)
    const deskMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5, metalness: 0.3 });
    const topMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.4 });
    const centerDesk = new THREE.Mesh(new THREE.BoxGeometry(28, 3.2, 26), deskMat);
    centerDesk.position.set(0, 1.6, 0);
    centerDesk.castShadow = true;
    centerDesk.receiveShadow = true;
    scene.add(centerDesk);

    // Giant coffee mug on top of center desk
    const mug = new THREE.Mesh(
      new THREE.CylinderGeometry(2.6, 2.4, 4.2, 20),
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.25 })
    );
    mug.position.set(4, 5.2, -3);
    mug.castShadow = true;
    scene.add(mug);

    // Giant stapler
    const stapler = new THREE.Mesh(new THREE.BoxGeometry(6, 1.8, 2.4), new THREE.MeshStandardMaterial({ color: 0xef4444, metalness: 0.4, roughness: 0.3 }));
    stapler.position.set(-6, 4.1, 4);
    scene.add(stapler);

    // Outer perimeter walls
    for (const [wx, wz, ww, wd] of [
      [0, -34, 70, 2],
      [0, 34, 70, 2],
      [-34, 0, 2, 70],
      [34, 0, 2, 70],
    ]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(ww, 3.5, wd), topMat);
      wall.position.set(wx, 1.75, wz);
      scene.add(wall);
    }

    // Finish line banner
    const finishBanner = new THREE.Mesh(
      new THREE.BoxGeometry(10, 0.3, 1.6),
      new THREE.MeshStandardMaterial({ color: 0x10b981, emissive: 0x10b981, emissiveIntensity: 0.5 })
    );
    finishBanner.position.set(0, 0.06, -22);
    scene.add(finishBanner);

    // Boost foam particles
    const foamGeo = new THREE.SphereGeometry(0.24, 8, 8);
    const foamMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.9 });
    const foamParticles: Array<{ mesh: THREE.Mesh; life: number; vx: number; vz: number }> = [];

    const racerMeshes = new Map<string, THREE.Group>();
    const meStart = roomRef.current.players.find((p) => p.id === playerId);
    const pos = new THREE.Vector3(meStart?.x ?? -6, 0, meStart?.z ?? 18);
    const vel = new THREE.Vector3(0, 0, 0);
    let heading = 0;
    let boostFuel = 100;
    let lap = 1;
    let cp = 0;
    let finished = false;
    let lastSend = 0;
    let lastHud = 0;
    const camGoal = new THREE.Vector3();
    const camTarget = new THREE.Vector3();

    const stopLoop = startPacedLoop(renderer, scene, camera, isSoftwareGl, (dt, elapsed) => {
      const curRoom = roomRef.current;
      const keys = keysRef.current;

      const accelInput = (keys['KeyW'] || keys['ArrowUp'] ? 1 : 0) - (keys['KeyS'] || keys['ArrowDown'] ? 1 : 0);
      const steerInput = (keys['KeyA'] || keys['ArrowLeft'] ? 1 : 0) - (keys['KeyD'] || keys['ArrowRight'] ? 1 : 0);
      const boosting = Boolean(keys['Space']) && boostFuel > 4 && !finished;

      if (!finished) {
        const speedMag = vel.length();
        const steerRate = 2.6 * (0.4 + Math.min(1, speedMag / 8));
        heading += steerInput * steerRate * dt;

        const fwdX = Math.sin(heading);
        const fwdZ = Math.cos(heading);
        const thrust = (boosting ? 32 : 18) * (accelInput !== 0 ? accelInput : boosting ? 1 : 0);
        vel.x += fwdX * thrust * dt;
        vel.z += fwdZ * thrust * dt;

        if (boosting) {
          boostFuel = Math.max(0, boostFuel - 35 * dt);
          if (Math.random() < 0.6) {
            soundFx.playBoost();
            const p = new THREE.Mesh(foamGeo, foamMat);
            p.position.set(pos.x - fwdX * 0.8, 0.7, pos.z - fwdZ * 0.8);
            scene.add(p);
            foamParticles.push({ mesh: p, life: 0.6, vx: -fwdX * 4, vz: -fwdZ * 4 });
          }
        } else {
          boostFuel = Math.min(100, boostFuel + 15 * dt);
        }

        // Drift friction: keep some lateral slide for fun office chair drifting!
        vel.multiplyScalar(Math.exp(-1.55 * dt));
        pos.addScaledVector(vel, dt);

        // Bounds & center desk collision
        pos.x = THREE.MathUtils.clamp(pos.x, -31.5, 31.5);
        pos.z = THREE.MathUtils.clamp(pos.z, -31.5, 31.5);
        if (Math.abs(pos.x) < 15.2 && Math.abs(pos.z) < 14.2) {
          if (Math.abs(pos.x) > Math.abs(pos.z)) {
            pos.x = pos.x > 0 ? 15.2 : -15.2;
            vel.x *= -0.4;
          } else {
            pos.z = pos.z > 0 ? 14.2 : -14.2;
            vel.z *= -0.4;
          }
        }

        // Check waypoints
        const wp = WAYPOINTS[cp % WAYPOINTS.length];
        if (Math.hypot(wp.x - pos.x, wp.z - pos.z) < 6.5) {
          cp = (cp + 1) % WAYPOINTS.length;
          if (cp === 0) {
            lap += 1;
            if (lap > 2 && !finished) {
              finished = true;
              onActionRef.current('lap_finish');
            }
          }
        }
      }

      // Update foam particles
      for (let i = foamParticles.length - 1; i >= 0; i--) {
        const fp = foamParticles[i];
        fp.life -= dt;
        fp.mesh.position.x += fp.vx * dt;
        fp.mesh.position.z += fp.vz * dt;
        fp.mesh.scale.setScalar(Math.max(0.05, fp.life * 1.6));
        if (fp.life <= 0) {
          scene.remove(fp.mesh);
          foamParticles.splice(i, 1);
        }
      }

      if (elapsed - lastSend > 0.05) {
        lastSend = elapsed;
        onMoveRef.current({
          x: pos.x,
          y: 0,
          z: pos.z,
          ry: heading,
          extra: { lap: Math.min(2, lap), checkpoint: cp, boost: Math.round(boostFuel) },
        });
      }

      if (elapsed - lastHud > 0.12) {
        lastHud = elapsed;
        setHudStats({ speed: Math.round(vel.length() * 4.5), lap: Math.min(2, lap), boost: Math.round(boostFuel), cp });
      }

      // Sync racers
      const seen = new Set<string>();
      for (const p of curRoom.players) {
        seen.add(p.id);
        let m = racerMeshes.get(p.id);
        if (!m) {
          m = buildOfficeChairRacerMesh(p.color);
          scene.add(m);
          racerMeshes.set(p.id, m);
        }
        if (p.id === playerId) {
          m.position.copy(pos);
          m.rotation.y = heading;
          m.rotation.z = THREE.MathUtils.damp(m.rotation.z, steerInput * 0.15, 8, dt);
        } else {
          m.position.x = THREE.MathUtils.damp(m.position.x, p.x, 10, dt);
          m.position.z = THREE.MathUtils.damp(m.position.z, p.z, 10, dt);
          m.rotation.y = p.ry;
        }
      }
      for (const [id, m] of racerMeshes.entries()) {
        if (!seen.has(id)) {
          scene.remove(m);
          racerMeshes.delete(id);
        }
      }

      // Chase camera
      const backX = pos.x - Math.sin(heading) * 9.5;
      const backZ = pos.z - Math.cos(heading) * 9.5;
      camGoal.set(backX, 5.2, backZ);
      camera.position.lerp(camGoal, 1 - Math.exp(-6.5 * dt));
      camTarget.set(pos.x + Math.sin(heading) * 4, 1.2, pos.z + Math.cos(heading) * 4);
      camera.lookAt(camTarget);
    });

    return () => {
      stopLoop();
      rig.dispose();
    };
  }, [playerId]);

  const setKey = (code: string, v: boolean) => {
    keysRef.current[code] = v;
  };

  return (
    <div className="relative w-full h-full overflow-hidden rounded-xl border border-slate-800 bg-[#0B0E14]">
      <div ref={mountRef} className="w-full h-full" />

      {/* Speedometer & Lap HUD */}
      <div className="pointer-events-none absolute top-3 inset-x-3 flex items-start justify-between gap-2">
        <div className="bg-[#0B0E14]/90 border border-slate-700/80 px-4 py-2 rounded-lg text-xs space-y-1">
          <div className="text-slate-300">
            اللفة <span className="font-mono font-bold text-amber-400 tabular-nums">{hudStats.lap} / 2</span>
          </div>
          <div className="text-slate-400 tabular-nums">نقطة التفتيش: {hudStats.cp + 1} / 6</div>
        </div>
        <div className="bg-[#0B0E14]/90 border border-slate-700/80 px-4 py-2 rounded-lg text-xs space-y-1 min-w-[160px]">
          <div className="flex items-center justify-between text-slate-200">
            <span>السرعة</span>
            <span className="font-arcade font-bold text-cyan-300 tabular-nums">{hudStats.speed} km/h</span>
          </div>
          <div className="flex items-center justify-between text-slate-400">
            <span>طفاية النفاث</span>
            <span className="font-mono tabular-nums">{hudStats.boost}%</span>
          </div>
          <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
            <div className="h-full bg-red-500 transition-all" style={{ width: `${hudStats.boost}%` }} />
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
          {dockOpen ? 'إخفاء أزرار السباق ▾' : 'إظهار أزرار السباق ▴'}
        </button>

        {dockOpen && (
          <div className="flex flex-wrap items-center justify-center gap-2 bg-[#0B0E14]/92 border border-slate-700/90 px-4 py-2.5 rounded-xl">
            <button
              type="button"
              onMouseDown={() => setKey('KeyW', true)}
              onMouseUp={() => setKey('KeyW', false)}
              onMouseLeave={() => setKey('KeyW', false)}
              onTouchStart={() => setKey('KeyW', true)}
              onTouchEnd={() => setKey('KeyW', false)}
              className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white cursor-pointer"
            >
              انطلاق (W)
            </button>
            <button
              type="button"
              onMouseDown={() => setKey('KeyA', true)}
              onMouseUp={() => setKey('KeyA', false)}
              onMouseLeave={() => setKey('KeyA', false)}
              className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white cursor-pointer"
            >
              يسار (A)
            </button>
            <button
              type="button"
              onMouseDown={() => setKey('KeyD', true)}
              onMouseUp={() => setKey('KeyD', false)}
              onMouseLeave={() => setKey('KeyD', false)}
              className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white cursor-pointer"
            >
              يمين (D)
            </button>
            <button
              type="button"
              onMouseDown={() => setKey('Space', true)}
              onMouseUp={() => setKey('Space', false)}
              onMouseLeave={() => setKey('Space', false)}
              onTouchStart={() => setKey('Space', true)}
              onTouchEnd={() => setKey('Space', false)}
              className="px-4 py-2 rounded-lg bg-red-500 hover:bg-red-400 text-white text-xs font-bold cursor-pointer"
            >
              نفاث الطفاية (Space)
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
