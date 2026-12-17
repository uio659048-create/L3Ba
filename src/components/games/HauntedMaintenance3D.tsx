import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { RoomState } from '../../shared/types.ts';
import {
  buildMonsterMesh,
  buildWorkerMesh,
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

export const HauntedMaintenance3D: React.FC<Props> = ({ room, playerId, onMove, onAction, lastEvent }) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const roomRef = useRef(room);
  roomRef.current = room;
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;
  const onActionRef = useRef(onAction);
  onActionRef.current = onAction;

  const keysRef = useRef<Record<string, boolean>>({});
  const [dockOpen, setDockOpen] = useState(true);
  const [micActive, setMicActive] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [alertText, setAlertText] = useState('أصلح المحطات الأربع بصمت — الركض والضوضاء يجذبان الوحش!');

  useEffect(() => {
    if (!lastEvent) return;
    if (lastEvent.action === 'station_fixed') {
      soundFx.playScore();
      setAlertText(`تم إصلاح: ${String(lastEvent.data?.label || 'محطة صيانة')}!`);
    } else if (lastEvent.action === 'player_caught') {
      soundFx.playAlarm();
      setAlertText(`أمسك وحش الظل بـ ${String(lastEvent.data?.name || 'عامل')}!`);
    } else if (lastEvent.action === 'noise_ripple') {
      soundFx.playWrong();
    }
  }, [lastEvent]);

  // Optional real Web Audio microphone loudness detector
  useEffect(() => {
    if (!micActive) {
      setMicLevel(0);
      return;
    }
    let stream: MediaStream | null = null;
    let audioCtx: AudioContext | null = null;
    let timer = 0;

    navigator.mediaDevices
      ?.getUserMedia({ audio: true })
      .then((s) => {
        stream = s;
        audioCtx = new AudioContext();
        const src = audioCtx.createMediaStreamSource(s);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        const buf = new Uint8Array(analyser.frequencyBinCount);

        timer = window.setInterval(() => {
          analyser.getByteTimeDomainData(buf);
          let peak = 0;
          for (let i = 0; i < buf.length; i++) {
            const v = Math.abs(buf[i] - 128) / 128;
            if (v > peak) peak = v;
          }
          const pct = Math.min(100, Math.round(peak * 220));
          setMicLevel(pct);
          if (pct > 38) {
            onActionRef.current('emit_noise', { level: pct });
          }
        }, 250);
      })
      .catch(() => {
        setMicActive(false);
        setAlertText('لم يتم السماح بالمايك — يمكنك استخدام زر الصرخة (Q) للتجربة!');
      });

    return () => {
      clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
      audioCtx?.close().catch(() => {});
    };
  }, [micActive]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (document.activeElement?.tagName === 'INPUT') return;
      keysRef.current[e.code] = true;
      if (e.code === 'KeyE') {
        soundFx.playGrab();
        onActionRef.current('repair_tick');
      } else if (e.code === 'KeyQ') {
        soundFx.playAlarm();
        onActionRef.current('emit_noise', { level: 95 });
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
      bgColor: 0x05080d,
      fogColor: 0x05080d,
      fogDensity: 0.045,
      cameraPos: [0, 12, 16],
    });
    const { scene, camera, renderer, isSoftwareGl } = rig;
    setupStudioLighting(scene, isSoftwareGl, { keyColor: 0x64748b, keyIntensity: 0.55, skyColor: 0x1e293b, groundColor: 0x020617 });

    // Abandoned school floor
    const floorTex = makeFloorGridTexture(renderer, '#111827', '#1f2937');
    floorTex.repeat.set(10, 10);
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(36, 30),
      new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.75, metalness: 0.1 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    // Hallway pillars & lockers
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85 });
    for (const [wx, wz] of [
      [-4, 0],
      [4, 0],
      [0, -5],
      [0, 5],
    ]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(1.6, 4.2, 1.6), wallMat);
      pillar.position.set(wx, 2.1, wz);
      pillar.castShadow = true;
      scene.add(pillar);
    }

    // Flashlight Spotlight attached to local player
    const flashlight = new THREE.SpotLight(0xfef08a, 4.5, 20, Math.PI / 5, 0.4, 1.5);
    scene.add(flashlight);
    scene.add(flashlight.target);

    // Monster mesh
    const monsterMesh = buildMonsterMesh();
    scene.add(monsterMesh);

    const playerMeshes = new Map<string, THREE.Group>();
    const stationMeshes = new Map<string, { group: THREE.Group; beacon: THREE.Mesh }>();

    const meStart = roomRef.current.players.find((p) => p.id === playerId);
    const localPos = new THREE.Vector3(meStart?.x ?? -10, 0, meStart?.z ?? 0);
    let localRy = 0;
    let lastSend = 0;

    const camGoal = new THREE.Vector3();
    const camTarget = new THREE.Vector3();

    const stopLoop = startPacedLoop(renderer, scene, camera, isSoftwareGl, (dt, elapsed) => {
      const curRoom = roomRef.current;
      const gs = curRoom.gameState;
      const me = curRoom.players.find((p) => p.id === playerId);
      const isCaught = Boolean(me?.extra?.caught);

      // Movement
      const keys = keysRef.current;
      let mx = 0;
      let mz = 0;
      if (!isCaught) {
        if (keys['KeyW'] || keys['ArrowUp']) mz -= 1;
        if (keys['KeyS'] || keys['ArrowDown']) mz += 1;
        if (keys['KeyA'] || keys['ArrowLeft']) mx -= 1;
        if (keys['KeyD'] || keys['ArrowRight']) mx += 1;
      }

      const sprinting = Boolean(keys['ShiftLeft'] || keys['ShiftRight']);
      if (mx !== 0 || mz !== 0) {
        const len = Math.hypot(mx, mz);
        const speed = sprinting ? 6.6 : 4.2;
        localPos.x = THREE.MathUtils.clamp(localPos.x + (mx / len) * speed * dt, -16, 16);
        localPos.z = THREE.MathUtils.clamp(localPos.z + (mz / len) * speed * dt, -13, 13);
        localRy = Math.atan2(mx, mz);
        if (sprinting && elapsed - lastSend > 0.25) {
          onActionRef.current('emit_noise', { level: 65 });
        }
      }

      // Flashlight aim
      flashlight.position.set(localPos.x, 1.35, localPos.z);
      flashlight.target.position.set(localPos.x + Math.sin(localRy) * 6, 0.4, localPos.z + Math.cos(localRy) * 6);

      if (elapsed - lastSend > 0.05) {
        lastSend = elapsed;
        onMoveRef.current({ x: localPos.x, y: 0, z: localPos.z, ry: localRy });
      }

      // Sync stations
      const stations = (gs.stations as Array<{ id: string; x: number; z: number; progress: number; fixed: boolean }>) || [];
      for (const st of stations) {
        let entry = stationMeshes.get(st.id);
        if (!entry) {
          const g = new THREE.Group();
          g.position.set(st.x, 0, st.z);
          const cabinet = new THREE.Mesh(
            new THREE.BoxGeometry(1.4, 2.1, 0.9),
            new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.6, roughness: 0.4 })
          );
          cabinet.position.y = 1.05;
          const beacon = new THREE.Mesh(
            new THREE.SphereGeometry(0.24, 12, 12),
            new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 2 })
          );
          beacon.position.y = 2.4;
          g.add(cabinet, beacon);
          scene.add(g);
          entry = { group: g, beacon };
          stationMeshes.set(st.id, entry);
        }
        const mat = entry.beacon.material as THREE.MeshStandardMaterial;
        if (st.fixed) {
          mat.color.setHex(0x10b981);
          mat.emissive.setHex(0x10b981);
        } else {
          mat.color.setHex(0xf59e0b);
          mat.emissive.setHex(0xf59e0b);
        }
      }

      // Sync monster
      const mon = gs.monster as { x: number; z: number; ry: number } | undefined;
      if (mon) {
        monsterMesh.position.x = THREE.MathUtils.damp(monsterMesh.position.x, mon.x, 10, dt);
        monsterMesh.position.z = THREE.MathUtils.damp(monsterMesh.position.z, mon.z, 10, dt);
        monsterMesh.rotation.y = mon.ry;
        monsterMesh.position.y = Math.abs(Math.sin(elapsed * 6)) * 0.15;
      }

      // Sync workers
      const seen = new Set<string>();
      for (const p of curRoom.players) {
        seen.add(p.id);
        let mesh = playerMeshes.get(p.id);
        if (!mesh) {
          mesh = buildWorkerMesh(p.color);
          scene.add(mesh);
          playerMeshes.set(p.id, mesh);
        }
        mesh.visible = !p.extra?.caught;
        if (p.id === playerId) {
          mesh.position.copy(localPos);
          mesh.rotation.y = localRy;
        } else {
          mesh.position.x = THREE.MathUtils.damp(mesh.position.x, p.x, 10, dt);
          mesh.position.z = THREE.MathUtils.damp(mesh.position.z, p.z, 10, dt);
          mesh.rotation.y = p.ry;
        }
      }
      for (const [id, m] of playerMeshes.entries()) {
        if (!seen.has(id)) {
          scene.remove(m);
          playerMeshes.delete(id);
        }
      }

      camGoal.set(localPos.x * 0.75, 10.5, localPos.z + 10.5);
      camera.position.lerp(camGoal, 1 - Math.exp(-5 * dt));
      camTarget.set(localPos.x, 0.8, localPos.z - 1);
      camera.lookAt(camTarget);
    });

    return () => {
      stopLoop();
      rig.dispose();
    };
  }, [playerId]);

  const stations = (room.gameState.stations as Array<{ id: string; label: string; progress: number; fixed: boolean; code: string }>) || [];
  const me = room.players.find((p) => p.id === playerId);
  const myNoise = Number(me?.extra?.noise || 0);

  return (
    <div className="relative w-full h-full overflow-hidden rounded-xl border border-slate-800 bg-[#05080d]">
      <div ref={mountRef} className="w-full h-full" />

      {/* Top HUD */}
      <div className="pointer-events-none absolute top-3 inset-x-3 flex flex-wrap items-start justify-between gap-2">
        <div className="bg-[#0B0E14]/90 border border-slate-700/80 px-3.5 py-2 rounded-lg text-xs text-slate-200 max-w-md">
          {me?.extra?.caught ? 'لقد أمسك بك وحش الظل! شاهد زملاءك.' : alertText}
        </div>
        <div className="bg-[#0B0E14]/90 border border-slate-700/80 px-3.5 py-2 rounded-lg text-xs space-y-1 min-w-[200px]">
          <div className="flex items-center justify-between text-slate-300">
            <span>مستوى الضوضاء</span>
            <span className="tabular-nums font-mono">{Math.round(Math.max(myNoise, micLevel))}%</span>
          </div>
          <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-emerald-400 transition-all"
              style={{ width: `${Math.min(100, Math.max(myNoise, micLevel))}%`, backgroundColor: myNoise > 60 ? '#EF4444' : '#10B981' }}
            />
          </div>
          <div className="text-[11px] text-slate-400 tabular-nums">
            المحطات المصلحة: {stations.filter((s) => s.fixed).length} / {stations.length}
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
          {dockOpen ? 'إخفاء أزرار الصيانة ▾' : 'إظهار أزرار الصيانة ▴'}
        </button>

        {dockOpen && (
          <div className="flex flex-wrap items-center justify-center gap-2 bg-[#0B0E14]/92 border border-slate-700/90 px-4 py-2.5 rounded-xl">
            <button
              type="button"
              onClick={() => {
                soundFx.playGrab();
                onAction('repair_tick');
              }}
              className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold cursor-pointer"
            >
              إصلاح المحطة (E)
            </button>
            <button
              type="button"
              onClick={() => {
                soundFx.playAlarm();
                onAction('emit_noise', { level: 95 });
              }}
              className="px-3 py-2 rounded-lg bg-red-600/90 hover:bg-red-500 text-white text-xs font-semibold cursor-pointer"
            >
              صرخة تشتيت (Q)
            </button>
            <button
              type="button"
              onClick={() => setMicActive((m) => !m)}
              className={`px-3 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                micActive ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
              }`}
            >
              {micActive ? 'إيقاف رادار المايك' : 'تشغيل رادار المايك'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
