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
}

export const ArenaShooter3D: React.FC<Props> = ({ room, playerId, onMove, onAction }) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const roomRef = useRef(room);
  roomRef.current = room;
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;
  const onActionRef = useRef(onAction);
  onActionRef.current = onAction;

  const keysRef = useRef<Record<string, boolean>>({});
  const shootReqRef = useRef(false);
  const reloadReqRef = useRef(false);

  const [hud, setHud] = useState({ hp: 100, ammo: 30, reloading: false, enemiesLeft: 5, hitFlash: false });
  const [dockOpen, setDockOpen] = useState(true);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (document.activeElement?.tagName === 'INPUT') return;
      keysRef.current[e.code] = true;
      if (e.code === 'KeyR') reloadReqRef.current = true;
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
    let mounted = true;

    const rig = createThreeRig(container, {
      fov: 75,
      bgColor: 0x111827,
      fogColor: 0x111827,
      fogDensity: 0.015,
      cameraPos: [0, 1.7, 10],
    });
    const { scene, camera, renderer, isSoftwareGl } = rig;
    setupStudioLighting(scene, isSoftwareGl, {
      keyColor: 0xfef3c7,
      keyIntensity: 1.4,
      skyColor: 0x93c5fd,
      groundColor: 0x1e293b,
      shadowBounds: 32,
    });

    const ARENA_SIZE = 56;
    const half = ARENA_SIZE / 2;
    const floorTex = makeFloorGridTexture(renderer, '#1e293b', '#334155', '#ef4444');
    floorTex.repeat.set(14, 14);
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(ARENA_SIZE, ARENA_SIZE),
      new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.75 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const wallMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.65, metalness: 0.25 });
    const addWall = (w: number, h: number, d: number, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      scene.add(m);
    };
    addWall(ARENA_SIZE, 5, 1, 0, 2.5, -half);
    addWall(ARENA_SIZE, 5, 1, 0, 2.5, half);
    addWall(1, 5, ARENA_SIZE, -half, 2.5, 0);
    addWall(1, 5, ARENA_SIZE, half, 2.5, 0);

    // Tactical cover obstacles
    const coverCoords: Array<[number, number, number, number, number]> = [
      [0, -10, 6, 2.4, 1.5],
      [0, 10, 6, 2.4, 1.5],
      [-11, 0, 1.5, 2.8, 7],
      [11, 0, 1.5, 2.8, 7],
      [-14, -14, 4, 2.2, 4],
      [14, -14, 4, 2.2, 4],
      [-14, 14, 4, 2.2, 4],
      [14, 14, 4, 2.2, 4],
    ];
    coverCoords.forEach(([x, z, w, h, d]) => addWall(w, h, d, x, h / 2, z));

    // Gun viewmodel attached to camera
    const gunGroup = new THREE.Group();
    const gunBody = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.16, 0.55),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.75, roughness: 0.3 })
    );
    const gunBarrel = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.08, 0.35),
      new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.85, roughness: 0.2 })
    );
    gunBarrel.position.set(0, 0.04, -0.35);
    const muzzleFlash = new THREE.PointLight(0xffaa00, 0, 6);
    muzzleFlash.position.set(0, 0.05, -0.6);
    gunGroup.add(gunBody, gunBarrel, muzzleFlash);
    gunGroup.position.set(0.28, -0.25, -0.45);
    camera.add(gunGroup);
    scene.add(camera);

    // Enemies
    const enemies: THREE.Group[] = [];
    const bullets: Array<{ mesh: THREE.Mesh; vel: THREE.Vector3; life: number }> = [];
    const bulletGeo = new THREE.SphereGeometry(0.14, 8, 8);
    const bulletMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });

    function spawnEnemies(count: number) {
      for (let i = 0; i < count; i++) {
        const enemy = new THREE.Group();
        const body = new THREE.Mesh(
          new THREE.CapsuleGeometry(0.45, 0.9, 4, 8),
          new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.4, metalness: 0.2 })
        );
        body.position.y = 0.9;
        body.castShadow = true;
        const visor = new THREE.Mesh(
          new THREE.BoxGeometry(0.5, 0.2, 0.25),
          new THREE.MeshStandardMaterial({ color: 0x090d16, emissive: 0xef4444, emissiveIntensity: 0.7 })
        );
        visor.position.set(0, 1.35, 0.35);
        enemy.add(body, visor);

        let x = 0;
        let z = 0;
        do {
          x = (Math.random() - 0.5) * (ARENA_SIZE - 8);
          z = (Math.random() - 0.5) * (ARENA_SIZE - 8);
        } while (Math.hypot(x - camera.position.x, z - camera.position.z) < 12);

        enemy.position.set(x, 0, z);
        enemy.userData = { hp: 3, shootTimer: 1.2 + Math.random() * 2 };
        scene.add(enemy);
        enemies.push(enemy);
      }
    }
    spawnEnemies(5);

    const remotePlayers = new Map<string, THREE.Group>();
    const raycaster = new THREE.Raycaster();
    const centerVec = new THREE.Vector2(0, 0);
    const forwardVec = new THREE.Vector3();
    const rightVec = new THREE.Vector3();
    const moveVec = new THREE.Vector3();

    let health = 100;
    let ammo = 30;
    let isReloading = false;
    let gunRecoil = 0;
    let yaw = 0;
    let pitch = 0;
    let velY = 0;
    let grounded = true;
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    let lastSend = 0;
    let lastHudSync = 0;

    const onPointerDown = (e: PointerEvent) => {
      if (e.button === 0) {
        dragging = true;
        lastX = e.clientX;
        lastY = e.clientY;
        shootReqRef.current = true;
      }
    };
    const onPointerMove = (e: PointerEvent) => {
      if (document.pointerLockElement === renderer.domElement) {
        yaw -= e.movementX * 0.0024;
        pitch = THREE.MathUtils.clamp(pitch - e.movementY * 0.0024, -Math.PI / 2.3, Math.PI / 2.3);
      } else if (dragging) {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        yaw -= dx * 0.0045;
        pitch = THREE.MathUtils.clamp(pitch - dy * 0.0045, -Math.PI / 2.3, Math.PI / 2.3);
      }
    };
    const onPointerUp = () => {
      dragging = false;
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    function triggerReload() {
      if (isReloading || ammo >= 30) return;
      isReloading = true;
      soundFx.playClick();
      setTimeout(() => {
        if (!mounted) return;
        ammo = 30;
        isReloading = false;
      }, 1000);
    }

    const stopLoop = startPacedLoop(renderer, scene, camera, isSoftwareGl, (dt, elapsed) => {
      camera.rotation.order = 'YXZ';
      camera.rotation.y = yaw;
      camera.rotation.x = pitch;

      if (reloadReqRef.current) {
        reloadReqRef.current = false;
        triggerReload();
      }

      if (shootReqRef.current) {
        shootReqRef.current = false;
        if (!isReloading && ammo > 0) {
          ammo -= 1;
          gunRecoil = 0.13;
          muzzleFlash.intensity = 4.5;
          soundFx.playCannon();

          raycaster.setFromCamera(centerVec, camera);
          const enemyMeshes = enemies.map((e) => e.children[0]);
          const hits = raycaster.intersectObjects(enemyMeshes, false);
          if (hits.length > 0) {
            const hitEnemy = hits[0].object.parent as THREE.Group;
            hitEnemy.userData.hp -= 1;
            const mat = (hits[0].object as THREE.Mesh).material as THREE.MeshStandardMaterial;
            mat.color.setHex(0xffffff);
            setTimeout(() => {
              if (hitEnemy.parent) mat.color.setHex(0xef4444);
            }, 80);

            if (hitEnemy.userData.hp <= 0) {
              scene.remove(hitEnemy);
              const idx = enemies.indexOf(hitEnemy);
              if (idx > -1) enemies.splice(idx, 1);
              soundFx.playScore();
              onActionRef.current('score_kill', { pts: 100 });
              if (enemies.length === 0) spawnEnemies(6);
            }
          }
          if (ammo === 0) triggerReload();
        }
      }

      // Movement
      const keys = keysRef.current;
      forwardVec.set(-Math.sin(yaw), 0, -Math.cos(yaw));
      rightVec.set(Math.cos(yaw), 0, -Math.sin(yaw));
      moveVec.set(0, 0, 0);
      if (keys['KeyW'] || keys['ArrowUp']) moveVec.add(forwardVec);
      if (keys['KeyS'] || keys['ArrowDown']) moveVec.sub(forwardVec);
      if (keys['KeyD'] || keys['ArrowRight']) moveVec.add(rightVec);
      if (keys['KeyA'] || keys['ArrowLeft']) moveVec.sub(rightVec);

      if (moveVec.lengthSq() > 0) {
        moveVec.normalize().multiplyScalar(9 * dt);
        camera.position.x = THREE.MathUtils.clamp(camera.position.x + moveVec.x, -half + 1.5, half - 1.5);
        camera.position.z = THREE.MathUtils.clamp(camera.position.z + moveVec.z, -half + 1.5, half - 1.5);
      }

      if (keys['Space'] && grounded) {
        velY = 7.5;
        grounded = false;
      }
      velY -= 20 * dt;
      camera.position.y += velY * dt;
      if (camera.position.y <= 1.7) {
        camera.position.y = 1.7;
        velY = 0;
        grounded = true;
      }

      gunRecoil = Math.max(0, gunRecoil - dt * 0.85);
      gunGroup.position.z = -0.45 + gunRecoil;
      muzzleFlash.intensity = Math.max(0, muzzleFlash.intensity - dt * 40);

      // Update enemies
      for (const enemy of enemies) {
        enemy.lookAt(camera.position.x, 0, camera.position.z);
        const dx = camera.position.x - enemy.position.x;
        const dz = camera.position.z - enemy.position.z;
        const d = Math.hypot(dx, dz);
        if (d > 6.5) {
          enemy.position.x += (dx / d) * 3.1 * dt;
          enemy.position.z += (dz / d) * 3.1 * dt;
        }
        enemy.userData.shootTimer -= dt;
        if (enemy.userData.shootTimer <= 0) {
          enemy.userData.shootTimer = 2.0 + Math.random() * 1.6;
          const b = new THREE.Mesh(bulletGeo, bulletMat);
          b.position.set(enemy.position.x, 1.3, enemy.position.z);
          const vel = new THREE.Vector3().subVectors(camera.position, b.position).normalize().multiplyScalar(17);
          scene.add(b);
          bullets.push({ mesh: b, vel, life: 3 });
        }
      }

      // Enemy bullets
      for (let i = bullets.length - 1; i >= 0; i--) {
        const b = bullets[i];
        b.mesh.position.addScaledVector(b.vel, dt);
        b.life -= dt;
        if (b.mesh.position.distanceTo(camera.position) < 0.95) {
          health -= 12;
          soundFx.playWrong();
          scene.remove(b.mesh);
          bullets.splice(i, 1);
          if (health <= 0) {
            health = 100;
            camera.position.set(0, 1.7, 14);
            onActionRef.current('player_respawn');
          }
          if (mounted) {
            setHud((h) => ({ ...h, hp: health, hitFlash: true }));
            setTimeout(() => {
              if (mounted) setHud((h) => ({ ...h, hitFlash: false }));
            }, 130);
          }
          continue;
        }
        if (b.life <= 0) {
          scene.remove(b.mesh);
          bullets.splice(i, 1);
        }
      }

      // Sync remote human/bot players
      for (const p of roomRef.current.players) {
        if (p.id === playerId) continue;
        let m = remotePlayers.get(p.id);
        if (!m) {
          m = buildAstronautMesh(p.color);
          scene.add(m);
          remotePlayers.set(p.id, m);
        }
        m.position.x = THREE.MathUtils.damp(m.position.x, p.x, 10, dt);
        m.position.z = THREE.MathUtils.damp(m.position.z, p.z, 10, dt);
        m.rotation.y = p.ry;
      }

      if (elapsed - lastSend > 0.06) {
        lastSend = elapsed;
        onMoveRef.current({ x: camera.position.x, y: camera.position.y, z: camera.position.z, ry: yaw });
      }
      if (elapsed - lastHudSync > 0.1) {
        lastHudSync = elapsed;
        setHud((prev) => ({ ...prev, hp: health, ammo, reloading: isReloading, enemiesLeft: enemies.length }));
      }
    });

    return () => {
      mounted = false;
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      stopLoop();
      rig.dispose();
    };
  }, [playerId]);

  const requestLock = () => {
    try {
      const canvas = mountRef.current?.querySelector('canvas');
      const maybePromise = canvas?.requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {});
      }
    } catch {
      // fallback to drag-to-aim if pointer lock is blocked
    }
  };

  return (
    <div className="relative w-full h-full overflow-hidden rounded-xl border border-slate-800 bg-[#111827]">
      <div ref={mountRef} className="w-full h-full cursor-crosshair" />

      {hud.hitFlash && <div className="pointer-events-none absolute inset-0 bg-red-600/30" />}

      {/* Crosshair */}
      <div className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-5 h-5">
        <div className="absolute top-1/2 left-0 w-full h-0.5 -translate-y-1/2 bg-emerald-400" />
        <div className="absolute left-1/2 top-0 h-full w-0.5 -translate-x-1/2 bg-emerald-400" />
      </div>

      {/* Top HUD */}
      <div className="pointer-events-none absolute top-3 inset-x-3 flex items-center justify-between gap-2">
        <div className="bg-[#0B0E14]/90 border border-slate-700 px-3.5 py-2 rounded-lg text-xs flex items-center gap-4">
          <span className="text-emerald-400 font-bold tabular-nums">الصحة: {hud.hp}</span>
          <span className="text-amber-400 font-bold tabular-nums">
            الذخيرة: {hud.reloading ? 'جاري التلقيم...' : `${hud.ammo} / 30`}
          </span>
        </div>
        <div className="bg-[#0B0E14]/90 border border-slate-700 px-3.5 py-2 rounded-lg text-xs text-red-400 font-bold tabular-nums">
          الأعداء المتبقون: {hud.enemiesLeft}
        </div>
      </div>

      {/* Collapsible Bottom Control Dock */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5 z-10">
        <button
          type="button"
          onClick={() => setDockOpen((v) => !v)}
          className="px-3 py-1 rounded-md bg-[#0B0E14]/90 border border-slate-700 text-xs text-slate-300 hover:text-white cursor-pointer"
        >
          {dockOpen ? 'إخفاء أزرار القتال ▾' : 'إظهار أزرار القتال ▴'}
        </button>

        {dockOpen && (
          <div className="flex flex-wrap items-center justify-center gap-2 bg-[#0B0E14]/92 border border-slate-700/90 px-4 py-2.5 rounded-xl">
            <button
              type="button"
              onClick={requestLock}
              className="px-3.5 py-2 rounded-lg bg-red-500 hover:bg-red-400 text-white text-xs font-bold cursor-pointer"
            >
              قفل الماوس للتصويب الحر
            </button>
            <button
              type="button"
              onClick={() => {
                shootReqRef.current = true;
              }}
              className="px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer"
            >
              إطلاق نار
            </button>
            <button
              type="button"
              onClick={() => {
                reloadReqRef.current = true;
              }}
              className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
            >
              تلقيم (R)
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
