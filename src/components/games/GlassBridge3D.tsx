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

export const GlassBridge3D: React.FC<Props> = ({ room, playerId, onMove, onAction, lastEvent }) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const roomRef = useRef(room);
  roomRef.current = room;
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;
  const onActionRef = useRef(onAction);
  onActionRef.current = onAction;

  const keysRef = useRef<Record<string, boolean>>({});
  const [dockOpen, setDockOpen] = useState(true);
  const [msg, setMsg] = useState('اختر اللوح الزجاجي المقوى واقفز حتى نهاية الجسر!');

  useEffect(() => {
    if (!lastEvent) return;
    if (lastEvent.action === 'glass_shatter') {
      soundFx.playWrong();
      setMsg('تحطّم اللوح الزجاجي! عُد للبداية وتذكّر المسار الآمن!');
    }
  }, [lastEvent]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (document.activeElement?.tagName === 'INPUT') return;
      keysRef.current[e.code] = true;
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
      bgColor: 0x1e1b4b,
      fogColor: 0x1e1b4b,
      fogDensity: 0.015,
      cameraPos: [0, 8, 24],
    });
    const { scene, camera, renderer, isSoftwareGl } = rig;
    setupStudioLighting(scene, isSoftwareGl, { keyColor: 0xfde68a, keyIntensity: 1.6, skyColor: 0xf472b6, groundColor: 0x1e1b4b });

    const platTex = makeFloorGridTexture(renderer, '#1e293b', '#334155', '#a855f7');
    platTex.repeat.set(4, 2);
    const startPlat = new THREE.Mesh(
      new THREE.BoxGeometry(10, 1, 6),
      new THREE.MeshStandardMaterial({ map: platTex, roughness: 0.5 })
    );
    startPlat.position.set(0, -0.5, 16.5);
    scene.add(startPlat);

    const endPlat = new THREE.Mesh(
      new THREE.BoxGeometry(10, 1, 6),
      new THREE.MeshStandardMaterial({ color: 0x10b981, emissive: 0x059669, emissiveIntensity: 0.4, roughness: 0.3 })
    );
    endPlat.position.set(0, -0.5, -17.5);
    scene.add(endPlat);

    // Steel side rails
    const railMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.85, roughness: 0.2 });
    for (const rx of [-3.6, 3.6]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.25, 34), railMat);
      rail.position.set(rx, 0, 0);
      scene.add(rail);
    }

    const tileMeshes = new Map<string, { left: THREE.Mesh; right: THREE.Mesh }>();
    const glassGeo = new THREE.BoxGeometry(2.6, 0.22, 2.6);

    const playerMeshes = new Map<string, THREE.Group>();
    const pos = new THREE.Vector3(0, 0, 16);
    let velY = 0;
    let grounded = true;
    let ry = Math.PI;
    let falling = false;
    let lastSend = 0;
    let lastSteppedRow = -1;

    const camGoal = new THREE.Vector3();
    const camTarget = new THREE.Vector3();

    const stopLoop = startPacedLoop(renderer, scene, camera, isSoftwareGl, (dt, elapsed) => {
      const curRoom = roomRef.current;
      const rows =
        (curRoom.gameState.rows as Array<{
          row: number;
          z: number;
          safeSide: number;
          brokenLeft: boolean;
          brokenRight: boolean;
          revealedSafe: boolean;
        }>) || [];

      // Sync tiles
      for (const r of rows) {
        let pair = tileMeshes.get(String(r.row));
        if (!pair) {
          const matL = new THREE.MeshPhysicalMaterial({
            color: 0x67e8f9,
            roughness: 0.1,
            metalness: 0.1,
            transparent: true,
            opacity: 0.65,
          });
          const matR = matL.clone();
          const left = new THREE.Mesh(glassGeo, matL);
          left.position.set(-1.8, -0.11, r.z);
          const right = new THREE.Mesh(glassGeo, matR);
          right.position.set(1.8, -0.11, r.z);
          scene.add(left, right);
          pair = { left, right };
          tileMeshes.set(String(r.row), pair);
        }
        pair.left.visible = !r.brokenLeft;
        pair.right.visible = !r.brokenRight;
        if (r.revealedSafe) {
          const safeMesh = r.safeSide === 0 ? pair.left : pair.right;
          (safeMesh.material as THREE.MeshPhysicalMaterial).color.setHex(0x10b981);
        }
      }

      if (!falling) {
        const keys = keysRef.current;
        let mx = 0;
        let mz = 0;
        if (keys['KeyW'] || keys['ArrowUp']) mz -= 1;
        if (keys['KeyS'] || keys['ArrowDown']) mz += 1;
        if (keys['KeyA'] || keys['ArrowLeft']) mx -= 1;
        if (keys['KeyD'] || keys['ArrowRight']) mx += 1;

        if (mx !== 0 || mz !== 0) {
          const l = Math.hypot(mx, mz);
          pos.x = THREE.MathUtils.clamp(pos.x + (mx / l) * 6.2 * dt, -3.4, 3.4);
          pos.z = THREE.MathUtils.clamp(pos.z + (mz / l) * 6.2 * dt, -18.5, 18.5);
          ry = Math.atan2(mx, mz);
        }

        if (keys['Space'] && grounded) {
          velY = 7.2;
          grounded = false;
          soundFx.playClick();
        }
        velY -= 20 * dt;
        pos.y += velY * dt;

        // Ground check
        if (pos.y <= 0) {
          const onPlatform = pos.z >= 13.5 || pos.z <= -14.5;
          let onSafeTile = false;
          if (!onPlatform) {
            for (const r of rows) {
              if (Math.abs(pos.z - r.z) < 1.35) {
                const side = pos.x < 0 ? 0 : 1;
                if (Math.abs(pos.x - (side === 0 ? -1.8 : 1.8)) < 1.35) {
                  if (lastSteppedRow !== r.row) {
                    lastSteppedRow = r.row;
                    onActionRef.current('step_glass', { row: r.row, side });
                  }
                  if (side === r.safeSide) {
                    onSafeTile = true;
                  } else {
                    falling = true;
                  }
                }
              }
            }
          }
          if (onPlatform || onSafeTile) {
            pos.y = 0;
            velY = 0;
            grounded = true;
            if (pos.z <= -15.5) {
              onActionRef.current('bridge_finish');
            }
          } else if (pos.y < -0.5) {
            falling = true;
          }
        }
      } else {
        pos.y -= 18 * dt;
        if (pos.y < -12) {
          // Respawn at start
          falling = false;
          pos.set(0, 0, 16);
          velY = 0;
          grounded = true;
          lastSteppedRow = -1;
        }
      }

      if (elapsed - lastSend > 0.05) {
        lastSend = elapsed;
        onMoveRef.current({ x: pos.x, y: pos.y, z: pos.z, ry });
      }

      for (const p of curRoom.players) {
        let m = playerMeshes.get(p.id);
        if (!m) {
          m = buildAstronautMesh(p.color);
          scene.add(m);
          playerMeshes.set(p.id, m);
        }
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

      camGoal.set(pos.x * 0.5, pos.y + 5.5, pos.z + 8.5);
      camera.position.lerp(camGoal, 1 - Math.exp(-6 * dt));
      camTarget.set(pos.x * 0.4, pos.y + 0.8, pos.z - 4);
      camera.lookAt(camTarget);
    });

    return () => {
      stopLoop();
      rig.dispose();
    };
  }, [playerId]);

  const setKey = (c: string, v: boolean) => {
    keysRef.current[c] = v;
  };

  return (
    <div className="relative w-full h-full overflow-hidden rounded-xl border border-slate-800 bg-[#1e1b4b]">
      <div ref={mountRef} className="w-full h-full" />

      <div className="pointer-events-none absolute top-3 inset-x-3 flex items-center justify-between gap-2">
        <div className="bg-[#0B0E14]/90 border border-slate-700 px-4 py-2 rounded-lg text-xs text-slate-200">{msg}</div>
        <div className="bg-[#0B0E14]/90 border border-slate-700 px-3.5 py-2 rounded-lg text-xs text-purple-300 font-bold">
          8 صفوف زجاجية
        </div>
      </div>

      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5 z-10">
        <button
          type="button"
          onClick={() => setDockOpen((v) => !v)}
          className="px-3 py-1 rounded-md bg-[#0B0E14]/90 border border-slate-700 text-xs text-slate-300 hover:text-white cursor-pointer"
        >
          {dockOpen ? 'إخفاء أزرار الجسر ▾' : 'إظهار أزرار الجسر ▴'}
        </button>
        {dockOpen && (
          <div className="flex items-center gap-2 bg-[#0B0E14]/92 border border-slate-700/90 px-4 py-2.5 rounded-xl">
            <button
              type="button"
              onMouseDown={() => setKey('KeyW', true)}
              onMouseUp={() => setKey('KeyW', false)}
              onMouseLeave={() => setKey('KeyW', false)}
              className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white cursor-pointer"
            >
              تقدّم (W)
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
              className="px-4 py-2 rounded-lg bg-purple-500 hover:bg-purple-400 text-white text-xs font-bold cursor-pointer"
            >
              قفز (Space)
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
