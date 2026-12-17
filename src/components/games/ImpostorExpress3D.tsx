import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { RoomState } from '../../shared/types.ts';
import {
  buildPassengerMesh,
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

export const ImpostorExpress3D: React.FC<Props> = ({ room, playerId, onMove, onAction, lastEvent }) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const roomRef = useRef(room);
  roomRef.current = room;
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;
  const onActionRef = useRef(onAction);
  onActionRef.current = onAction;

  const keysRef = useRef<Record<string, boolean>>({});
  const [dockOpen, setDockOpen] = useState(true);
  const [statusMsg, setStatusMsg] = useState('تنقل بين عربات القطار وأتمم المهام أو اكشف المتسلل!');

  const gs = room.gameState;
  const isImpostor = gs.impostorId === playerId;
  const meetingActive = Boolean(gs.meetingActive);
  const myVotes = (gs.votes as Record<string, string>) || {};

  useEffect(() => {
    if (!lastEvent) return;
    if (lastEvent.action === 'task_done') {
      soundFx.playScore();
      setStatusMsg(`تم إنجاز مهمة: ${String(lastEvent.data?.label || '')}`);
    } else if (lastEvent.action === 'player_eliminated') {
      soundFx.playAlarm();
      setStatusMsg(`تم العثور على راكب مغمى عليه: ${String(lastEvent.data?.name || '')}`);
    }
  }, [lastEvent]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (document.activeElement?.tagName === 'INPUT') return;
      keysRef.current[e.code] = true;
      const curGs = roomRef.current.gameState;
      const imp = curGs.impostorId === playerId;
      if (e.code === 'KeyE') {
        soundFx.playGrab();
        onActionRef.current(imp ? 'eliminate' : 'do_task');
      } else if (e.code === 'KeyF' && imp) {
        soundFx.playAlarm();
        onActionRef.current('sabotage_lights');
      } else if (e.code === 'KeyM') {
        soundFx.playAlarm();
        onActionRef.current('call_meeting');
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
  }, [playerId]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const rig = createThreeRig(container, {
      bgColor: 0x070b19,
      fogColor: 0x070b19,
      fogDensity: 0.016,
      cameraPos: [0, 12, 16],
    });
    const { scene, camera, renderer, isSoftwareGl } = rig;
    const keyLight = setupStudioLighting(scene, isSoftwareGl, {
      keyColor: 0xfde68a,
      keyIntensity: 1.4,
      skyColor: 0x1e3a8a,
      groundColor: 0x0f172a,
    });

    // 3 Connected Train Cars
    const floorTex = makeFloorGridTexture(renderer, '#3b1f16', '#5c3424', '#d97706');
    floorTex.repeat.set(14, 2);

    const carPositions = [-18, 0, 18];
    const carMat = new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.55, metalness: 0.1 });
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.45 });

    for (const cx of carPositions) {
      const carFloor = new THREE.Mesh(new THREE.BoxGeometry(15.5, 0.4, 7.2), carMat);
      carFloor.position.set(cx, -0.2, 0);
      carFloor.receiveShadow = true;
      scene.add(carFloor);

      const backWall = new THREE.Mesh(new THREE.BoxGeometry(15.5, 2.4, 0.3), wallMat);
      backWall.position.set(cx, 1.2, -3.6);
      scene.add(backWall);

      // Connectors
      if (cx < 18) {
        const bridge = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.3, 3.2), wallMat);
        bridge.position.set(cx + 9, -0.15, 0);
        scene.add(bridge);
      }
    }

    // Dining tables in middle car
    const tableMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3 });
    for (const tx of [-4, 4]) {
      const table = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.1, 14), tableMat);
      table.position.set(tx, 0.8, -2.0);
      scene.add(table);
    }

    // Moving desert canyon rocks outside train to sell speed!
    const rockGeo = new THREE.DodecahedronGeometry(2.2, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.9 });
    const rockCount = 24;
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
    const rockData = Array.from({ length: rockCount }, (_, i) => ({
      x: -60 + i * 5,
      z: (i % 2 === 0 ? -1 : 1) * (10 + (i % 4) * 5),
      scale: 0.8 + (i % 3) * 0.7,
    }));
    scene.add(rocks);

    const playerMeshes = new Map<string, THREE.Group>();
    const taskBeacons = new Map<string, THREE.Mesh>();
    const dummy = new THREE.Object3D();

    const meStart = roomRef.current.players.find((p) => p.id === playerId);
    const localPos = new THREE.Vector3(meStart?.x ?? 0, 0, meStart?.z ?? 0);
    let localRy = 0;
    let lastSend = 0;
    const camGoal = new THREE.Vector3();
    const camTarget = new THREE.Vector3();

    const stopLoop = startPacedLoop(renderer, scene, camera, isSoftwareGl, (dt, elapsed) => {
      const curRoom = roomRef.current;
      const curGs = curRoom.gameState;
      const me = curRoom.players.find((p) => p.id === playerId);
      const alive = me?.extra?.alive !== false;
      const lightsOut = Boolean(curGs.lightsOut);

      keyLight.intensity = THREE.MathUtils.damp(keyLight.intensity, lightsOut ? 0.18 : 1.45, 5, dt);

      // Scroll canyon rocks past the train!
      for (let i = 0; i < rockCount; i++) {
        rockData[i].x -= 32 * dt;
        if (rockData[i].x < -60) rockData[i].x = 60;
        dummy.position.set(rockData[i].x, -0.8, rockData[i].z);
        dummy.scale.setScalar(rockData[i].scale);
        dummy.updateMatrix();
        rocks.setMatrixAt(i, dummy.matrix);
      }
      rocks.instanceMatrix.needsUpdate = true;
      rocks.computeBoundingSphere();

      // Movement
      const keys = keysRef.current;
      let mx = 0;
      let mz = 0;
      if (alive && !curGs.meetingActive) {
        if (keys['KeyW'] || keys['ArrowUp']) mz -= 1;
        if (keys['KeyS'] || keys['ArrowDown']) mz += 1;
        if (keys['KeyA'] || keys['ArrowLeft']) mx -= 1;
        if (keys['KeyD'] || keys['ArrowRight']) mx += 1;
      }
      if (mx !== 0 || mz !== 0) {
        const len = Math.hypot(mx, mz);
        localPos.x = THREE.MathUtils.clamp(localPos.x + (mx / len) * 6.5 * dt, -24.5, 24.5);
        localPos.z = THREE.MathUtils.clamp(localPos.z + (mz / len) * 6.5 * dt, -2.8, 2.8);
        localRy = Math.atan2(mx, mz);
      }

      if (elapsed - lastSend > 0.05) {
        lastSend = elapsed;
        onMoveRef.current({ x: localPos.x, y: 0, z: localPos.z, ry: localRy });
      }

      // Tasks beacons
      const tasks = (curGs.tasks as Array<{ id: string; x: number; z: number; doneBy: string[] }>) || [];
      for (const t of tasks) {
        let b = taskBeacons.get(t.id);
        if (!b) {
          b = new THREE.Mesh(
            new THREE.OctahedronGeometry(0.4, 0),
            new THREE.MeshStandardMaterial({ color: 0x06b6d4, emissive: 0x06b6d4, emissiveIntensity: 1.5 })
          );
          b.position.set(t.x, 1.4, t.z);
          scene.add(b);
          taskBeacons.set(t.id, b);
        }
        const done = t.doneBy.includes(playerId);
        (b.material as THREE.MeshStandardMaterial).color.setHex(done ? 0x10b981 : 0x06b6d4);
        (b.material as THREE.MeshStandardMaterial).emissive.setHex(done ? 0x10b981 : 0x06b6d4);
        b.rotation.y = elapsed * 2;
      }

      // Players
      const seen = new Set<string>();
      for (const p of curRoom.players) {
        seen.add(p.id);
        let m = playerMeshes.get(p.id);
        if (!m) {
          m = buildPassengerMesh(p.color);
          scene.add(m);
          playerMeshes.set(p.id, m);
        }
        m.visible = p.extra?.alive !== false;
        if (p.id === playerId) {
          m.position.copy(localPos);
          m.rotation.y = localRy;
        } else {
          m.position.x = THREE.MathUtils.damp(m.position.x, p.x, 10, dt);
          m.position.z = THREE.MathUtils.damp(m.position.z, p.z, 10, dt);
          m.rotation.y = p.ry;
        }
      }
      for (const [id, m] of playerMeshes.entries()) {
        if (!seen.has(id)) {
          scene.remove(m);
          playerMeshes.delete(id);
        }
      }

      camGoal.set(localPos.x, 9.2, localPos.z + 11.5);
      camera.position.lerp(camGoal, 1 - Math.exp(-6 * dt));
      camTarget.set(localPos.x, 0.8, localPos.z);
      camera.lookAt(camTarget);
    });

    return () => {
      stopLoop();
      rig.dispose();
    };
  }, [playerId]);

  const tasksCompleted = Number(gs.tasksCompleted || 0);
  const tasksTotal = Number(gs.tasksTotal || 6);

  return (
    <div className="relative w-full h-full overflow-hidden rounded-xl border border-slate-800 bg-[#070b19]">
      <div ref={mountRef} className="w-full h-full" />

      {/* Top HUD */}
      <div className="pointer-events-none absolute top-3 inset-x-3 flex items-start justify-between gap-2">
        <div className="bg-[#0B0E14]/92 border border-slate-700/80 px-4 py-2 rounded-lg text-xs">
          <div className="font-bold text-amber-400">
            دورك: {isImpostor ? 'المتسلل السري (Impostor)' : 'راكب القطار'}
          </div>
          <div className="text-slate-300 mt-0.5">{statusMsg}</div>
        </div>
        <div className="bg-[#0B0E14]/92 border border-slate-700/80 px-4 py-2 rounded-lg text-xs text-slate-200 tabular-nums">
          المهام المنجزة: {tasksCompleted} / {tasksTotal}
        </div>
      </div>

      {/* Emergency Meeting Voting Modal */}
      {meetingActive && (
        <div className="absolute inset-0 z-20 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#111622] border border-amber-500/40 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-amber-400">اجتماع طارئ — صوّت لطرد المشتبه به</h3>
              <span className="text-xs font-mono tabular-nums text-slate-300">
                {Math.ceil(Number(gs.meetingTimer || 0))} ث
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {room.players
                .filter((p) => p.extra?.alive !== false)
                .map((p) => {
                  const chosen = myVotes[playerId] === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => onAction('cast_vote', { targetId: p.id })}
                      className={`flex items-center gap-2 px-3 py-2.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                        chosen
                          ? 'bg-amber-500 text-slate-950 border-amber-400'
                          : 'bg-slate-800/90 hover:bg-slate-700 text-slate-100 border-slate-700'
                      }`}
                    >
                      <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: p.color }} />
                      <span className="truncate">{p.name}</span>
                    </button>
                  );
                })}
            </div>
            <button
              type="button"
              onClick={() => onAction('cast_vote', { targetId: 'skip' })}
              className="w-full py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 cursor-pointer"
            >
              تخطي التصويت
            </button>
          </div>
        </div>
      )}

      {/* Collapsible Bottom Control Dock */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5 z-10">
        <button
          type="button"
          onClick={() => setDockOpen((v) => !v)}
          className="px-3 py-1 rounded-md bg-[#0B0E14]/90 border border-slate-700 text-xs text-slate-300 hover:text-white cursor-pointer"
        >
          {dockOpen ? 'إخفاء أزرار القطار ▾' : 'إظهار أزرار القطار ▴'}
        </button>

        {dockOpen && (
          <div className="flex flex-wrap items-center justify-center gap-2 bg-[#0B0E14]/92 border border-slate-700/90 px-4 py-2.5 rounded-xl">
            <button
              type="button"
              onClick={() => {
                soundFx.playGrab();
                onAction(isImpostor ? 'eliminate' : 'do_task');
              }}
              className={`px-4 py-2 rounded-lg text-xs font-bold cursor-pointer ${
                isImpostor
                  ? 'bg-red-500 hover:bg-red-400 text-white'
                  : 'bg-cyan-500 hover:bg-cyan-400 text-slate-950'
              }`}
            >
              {isImpostor ? 'إقصاء راكب قريب (E)' : 'تنفيذ المهمة (E)'}
            </button>
            {isImpostor && (
              <button
                type="button"
                onClick={() => {
                  soundFx.playAlarm();
                  onAction('sabotage_lights');
                }}
                className="px-3 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer"
              >
                إطفاء الأنوار (F)
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                soundFx.playAlarm();
                onAction('call_meeting');
              }}
              className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold cursor-pointer"
            >
              اجتماع طارئ (M)
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
