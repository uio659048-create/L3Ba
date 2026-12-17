import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { RoomState } from '../../shared/types.ts';
import {
  buildAstronautMesh,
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

export const ZeroGHeist3D: React.FC<Props> = ({ room, playerId, onMove, onAction, lastEvent }) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const roomRef = useRef(room);
  roomRef.current = room;
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;
  const onActionRef = useRef(onAction);
  onActionRef.current = onAction;

  const keysRef = useRef<Record<string, boolean>>({});
  const [dockOpen, setDockOpen] = useState(true);
  const [bannerMsg, setBannerMsg] = useState<string>('اقترب من التحفة واضغط E لحملها إلى بوابة الخروج!');

  useEffect(() => {
    if (!lastEvent) return;
    if (lastEvent.action === 'artifact_extracted') {
      soundFx.playScore();
      setBannerMsg(`تم تهريب ${String(lastEvent.data?.name || 'التحفة')} (+${String(lastEvent.data?.value || 200)})`);
    } else if (lastEvent.action === 'laser_alarm') {
      soundFx.playAlarm();
      setBannerMsg('إنذار ليزر! طارت التحفة في الهواء!');
    } else if (lastEvent.action === 'artifact_grabbed') {
      soundFx.playGrab();
    }
  }, [lastEvent]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (document.activeElement?.tagName === 'INPUT') return;
      keysRef.current[e.code] = true;
      if (e.code === 'KeyE') {
        onActionRef.current('grab_or_drop');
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
      bgColor: 0x050914,
      fogColor: 0x050914,
      fogDensity: 0.018,
      cameraPos: [0, 8, 18],
    });
    const { scene, camera, renderer, isSoftwareGl } = rig;
    setupStudioLighting(scene, isSoftwareGl, { keyColor: 0xe0f2fe, skyColor: 0x38bdf8, groundColor: 0x0f172a });

    // Museum floor & walls
    const floorTex = makeFloorGridTexture(renderer, '#0b1326', '#1e293b', '#06b6d4');
    floorTex.repeat.set(8, 8);
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(28, 30),
      new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.35, metalness: 0.5 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    // Extraction Airlock Portal at z = 13.5
    const portalGroup = new THREE.Group();
    portalGroup.position.set(0, 3.2, 13.5);
    const portalRing = new THREE.Mesh(
      new THREE.TorusGeometry(3.4, 0.25, 14, 36),
      new THREE.MeshStandardMaterial({ color: 0x10b981, emissive: 0x10b981, emissiveIntensity: 1.5, metalness: 0.8, roughness: 0.2 })
    );
    const portalPad = new THREE.Mesh(
      new THREE.CylinderGeometry(3.6, 3.8, 0.2, 24),
      new THREE.MeshStandardMaterial({ color: 0x064e3b, emissive: 0x059669, emissiveIntensity: 0.4 })
    );
    portalPad.position.y = -3.1;
    portalGroup.add(portalRing, portalPad);
    scene.add(portalGroup);

    // Starfield outside museum
    const starCount = 120;
    const starGeo = new THREE.SphereGeometry(0.12, 6, 6);
    const starMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0 });
    const stars = new THREE.InstancedMesh(starGeo, starMat, starCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < starCount; i++) {
      dummy.position.set((Math.random() - 0.5) * 80, 6 + Math.random() * 25, (Math.random() - 0.5) * 80);
      dummy.scale.setScalar(0.5 + Math.random() * 1.3);
      dummy.updateMatrix();
      stars.setMatrixAt(i, dummy.matrix);
    }
    stars.computeBoundingSphere();
    scene.add(stars);

    // Laser tripwires
    const laserMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
    const lasers: Array<{ mesh: THREE.Mesh; baseY: number; z: number }> = [];
    for (const z of [-6, 0, 6.5]) {
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 22, 8), laserMat);
      beam.rotation.z = Math.PI / 2;
      beam.position.set(0, 2.8, z);
      scene.add(beam);
      lasers.push({ mesh: beam, baseY: 2.8, z });
    }

    // Player & Artifact meshes
    const playerMeshes = new Map<string, THREE.Group>();
    const artifactMeshes = new Map<string, THREE.Group>();

    const meStart = roomRef.current.players.find((p) => p.id === playerId);
    const localPos = new THREE.Vector3(meStart?.x ?? 0, meStart?.y ?? 2.5, meStart?.z ?? 8);
    const localVel = new THREE.Vector3(0, 0, 0);
    let localRy = meStart?.ry ?? Math.PI;
    let lastSend = 0;
    let lastAlarmSent = 0;

    const camTarget = new THREE.Vector3();
    const camGoal = new THREE.Vector3();

    const stopLoop = startPacedLoop(renderer, scene, camera, isSoftwareGl, (dt, elapsed) => {
      const curRoom = roomRef.current;
      const gs = curRoom.gameState;

      // Move lasers gently
      lasers.forEach((l, idx) => {
        l.mesh.position.y = l.baseY + Math.sin(elapsed * 1.8 + idx * 1.7) * 1.4;
      });
      portalRing.rotation.z = elapsed * 0.6;

      // Alarm tint
      const alarmOn = Number(gs.alarmTimer || 0) > 0;
      (scene.background as THREE.Color).setHex(alarmOn && Math.sin(elapsed * 14) > 0 ? 0x2a0808 : 0x050914);

      // Local player zero-G thrust
      const keys = keysRef.current;
      const me = curRoom.players.find((p) => p.id === playerId);
      const holdingId = me?.extra?.holdingId as string | null;
      const artifacts =
        (gs.artifacts as Array<{ id: string; x: number; y: number; z: number; weight: number; extracted: boolean; color: string }>) || [];
      const heldArt = holdingId ? artifacts.find((a) => a.id === holdingId) : null;
      const dragFactor = heldArt ? 1 / heldArt.weight : 1;

      const accel = 13 * dragFactor;
      if (keys['KeyW'] || keys['ArrowUp']) localVel.z -= accel * dt;
      if (keys['KeyS'] || keys['ArrowDown']) localVel.z += accel * dt;
      if (keys['KeyA'] || keys['ArrowLeft']) localVel.x -= accel * dt;
      if (keys['KeyD'] || keys['ArrowRight']) localVel.x += accel * dt;
      if (keys['Space']) localVel.y += accel * 0.85 * dt;
      if (keys['ShiftLeft'] || keys['ShiftRight']) localVel.y -= accel * 0.85 * dt;

      // Zero-G smooth damping
      localVel.multiplyScalar(Math.exp(-1.8 * dt));
      localPos.addScaledVector(localVel, dt);

      // Keep inside vault
      localPos.x = THREE.MathUtils.clamp(localPos.x, -12.5, 12.5);
      localPos.y = THREE.MathUtils.clamp(localPos.y, 0.4, 7.5);
      localPos.z = THREE.MathUtils.clamp(localPos.z, -13.5, 14.0);

      if (Math.hypot(localVel.x, localVel.z) > 0.2) {
        localRy = Math.atan2(localVel.x, localVel.z);
      }

      // Check laser collision
      if (elapsed - lastAlarmSent > 2.5) {
        for (const l of lasers) {
          if (Math.abs(localPos.z - l.z) < 0.45 && Math.abs(localPos.y + 0.8 - l.mesh.position.y) < 0.65) {
            lastAlarmSent = elapsed;
            localVel.z += 5;
            onActionRef.current('laser_trip');
            break;
          }
        }
      }

      if (elapsed - lastSend > 0.05) {
        lastSend = elapsed;
        onMoveRef.current({ x: localPos.x, y: localPos.y, z: localPos.z, ry: localRy });
      }

      // Sync player meshes
      const seenPlayers = new Set<string>();
      for (const p of curRoom.players) {
        seenPlayers.add(p.id);
        let mesh = playerMeshes.get(p.id);
        if (!mesh) {
          mesh = buildAstronautMesh(p.color);
          scene.add(mesh);
          playerMeshes.set(p.id, mesh);
        }
        if (p.id === playerId) {
          mesh.position.copy(localPos);
          mesh.rotation.y = localRy;
          mesh.rotation.z = THREE.MathUtils.damp(mesh.rotation.z, -localVel.x * 0.05, 6, dt);
        } else {
          mesh.position.x = THREE.MathUtils.damp(mesh.position.x, p.x, 10, dt);
          mesh.position.y = THREE.MathUtils.damp(mesh.position.y, p.y, 10, dt);
          mesh.position.z = THREE.MathUtils.damp(mesh.position.z, p.z, 10, dt);
          mesh.rotation.y = p.ry;
        }
      }
      for (const [id, m] of playerMeshes.entries()) {
        if (!seenPlayers.has(id)) {
          scene.remove(m);
          playerMeshes.delete(id);
        }
      }

      // Sync artifact meshes
      for (const art of artifacts) {
        let group = artifactMeshes.get(art.id);
        if (!group) {
          group = new THREE.Group();
          const core = new THREE.Mesh(
            new THREE.OctahedronGeometry(0.65, 0),
            new THREE.MeshStandardMaterial({ color: art.color, emissive: art.color, emissiveIntensity: 0.55, metalness: 0.85, roughness: 0.15 })
          );
          const ring = new THREE.Mesh(
            new THREE.TorusGeometry(0.9, 0.06, 8, 24),
            new THREE.MeshStandardMaterial({ color: 0xf8fafc, metalness: 0.9, roughness: 0.2 })
          );
          group.add(core, ring);
          scene.add(group);
          artifactMeshes.set(art.id, group);
        }
        group.visible = !art.extracted;
        group.position.x = THREE.MathUtils.damp(group.position.x, art.x, 12, dt);
        group.position.y = THREE.MathUtils.damp(group.position.y, art.y, 12, dt);
        group.position.z = THREE.MathUtils.damp(group.position.z, art.z, 12, dt);
        group.rotation.y = elapsed * 1.4;
        group.rotation.x = Math.sin(elapsed) * 0.25;
      }

      // Smooth chase camera
      camGoal.set(localPos.x * 0.7, localPos.y + 4.5, localPos.z + 9.5);
      camera.position.lerp(camGoal, 1 - Math.exp(-5 * dt));
      camTarget.set(localPos.x, localPos.y + 0.8, localPos.z - 2);
      camera.lookAt(camTarget);
    });

    return () => {
      stopLoop();
      rig.dispose();
    };
  }, [playerId]);

  const setKey = (code: string, val: boolean) => {
    keysRef.current[code] = val;
  };

  return (
    <div className="relative w-full h-full overflow-hidden rounded-xl border border-slate-800 bg-[#050914]">
      <div ref={mountRef} className="w-full h-full" />

      {/* Top Status Banner */}
      <div className="pointer-events-none absolute top-3 inset-x-3 flex items-center justify-between gap-4">
        <div className="bg-[#0B0E14]/90 border border-slate-700/80 px-4 py-2 rounded-lg text-xs text-slate-200">
          {bannerMsg}
        </div>
        <div className="bg-[#0B0E14]/90 border border-slate-700/80 px-3 py-2 rounded-lg text-xs text-cyan-300 tabular-nums">
          البوابة الخضراء في الأمام (Z+)
        </div>
      </div>

      {/* Collapsible Bottom Control Dock */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5 z-10">
        <button
          type="button"
          onClick={() => setDockOpen((v) => !v)}
          className="px-3 py-1 rounded-md bg-[#0B0E14]/90 border border-slate-700 text-xs text-slate-300 hover:text-white cursor-pointer"
        >
          {dockOpen ? 'إخفاء أزرار التحكم ▾' : 'إظهار أزرار التحكم ▴'}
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
              أمام (W)
            </button>
            <button
              type="button"
              onMouseDown={() => setKey('KeyS', true)}
              onMouseUp={() => setKey('KeyS', false)}
              onMouseLeave={() => setKey('KeyS', false)}
              onTouchStart={() => setKey('KeyS', true)}
              onTouchEnd={() => setKey('KeyS', false)}
              className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white cursor-pointer"
            >
              خلف (S)
            </button>
            <button
              type="button"
              onMouseDown={() => setKey('KeyA', true)}
              onMouseUp={() => setKey('KeyA', false)}
              onMouseLeave={() => setKey('KeyA', false)}
              onTouchStart={() => setKey('KeyA', true)}
              onTouchEnd={() => setKey('KeyA', false)}
              className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white cursor-pointer"
            >
              يسار (A)
            </button>
            <button
              type="button"
              onMouseDown={() => setKey('KeyD', true)}
              onMouseUp={() => setKey('KeyD', false)}
              onMouseLeave={() => setKey('KeyD', false)}
              onTouchStart={() => setKey('KeyD', true)}
              onTouchEnd={() => setKey('KeyD', false)}
              className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white cursor-pointer"
            >
              يمين (D)
            </button>
            <button
              type="button"
              onMouseDown={() => setKey('Space', true)}
              onMouseUp={() => setKey('Space', false)}
              onMouseLeave={() => setKey('Space', false)}
              className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-cyan-300 cursor-pointer"
            >
              صعود (Space)
            </button>
            <button
              type="button"
              onClick={() => onAction('grab_or_drop')}
              className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer"
            >
              التقاط / رمي التحفة (E)
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
