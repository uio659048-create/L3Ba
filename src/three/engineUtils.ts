import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export interface ThreeRig {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  isSoftwareGl: boolean;
  dispose: () => void;
}

export function createThreeRig(
  container: HTMLElement,
  options: {
    fov?: number;
    bgColor?: number;
    fogColor?: number;
    fogDensity?: number;
    cameraPos?: [number, number, number];
  } = {}
): ThreeRig {
  const isSoftwareGl = detectSoftwareGl();
  const width = Math.max(320, container.clientWidth || window.innerWidth);
  const height = Math.max(240, container.clientHeight || window.innerHeight);

  const scene = new THREE.Scene();
  const bgColor = options.bgColor ?? 0x0b0e14;
  scene.background = new THREE.Color(bgColor);
  if (options.fogDensity && options.fogDensity > 0) {
    scene.fog = new THREE.FogExp2(options.fogColor ?? bgColor, options.fogDensity);
  }

  const camera = new THREE.PerspectiveCamera(options.fov ?? 60, width / height, 0.1, 220);
  const [cx, cy, cz] = options.cameraPos ?? [0, 10, 16];
  camera.position.set(cx, cy, cz);

  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl,
    powerPreference: 'high-performance',
  });
  renderer.setSize(width, height);
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.shadowMap.enabled = !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  container.innerHTML = '';
  container.appendChild(renderer.domElement);

  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const roomEnv = new RoomEnvironment();
  const envTex = pmremGenerator.fromScene(roomEnv, 0.04).texture;
  scene.environment = envTex;
  roomEnv.dispose();
  pmremGenerator.dispose();

  const handleResize = () => {
    const w = Math.max(320, container.clientWidth || window.innerWidth);
    const h = Math.max(240, container.clientHeight || window.innerHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  };
  window.addEventListener('resize', handleResize);
  const resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(handleResize) : null;
  resizeObserver?.observe(container);

  const dispose = () => {
    window.removeEventListener('resize', handleResize);
    resizeObserver?.disconnect();
    scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry?.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material?.dispose();
        }
      }
    });
    envTex.dispose();
    renderer.dispose();
    if (renderer.domElement.parentNode === container) {
      container.removeChild(renderer.domElement);
    }
  };

  return { scene, camera, renderer, isSoftwareGl, dispose };
}

export function setupStudioLighting(
  scene: THREE.Scene,
  isSoftwareGl: boolean,
  opts: { keyColor?: number; keyIntensity?: number; skyColor?: number; groundColor?: number; shadowBounds?: number } = {}
): THREE.DirectionalLight {
  const hemi = new THREE.HemisphereLight(opts.skyColor ?? 0x93c5fd, opts.groundColor ?? 0x1e293b, 0.7);
  scene.add(hemi);

  const key = new THREE.DirectionalLight(opts.keyColor ?? 0xfff3d6, opts.keyIntensity ?? 1.6);
  key.position.set(16, 26, 14);
  if (!isSoftwareGl) {
    key.castShadow = true;
    const d = opts.shadowBounds ?? 26;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -d;
    key.shadow.camera.right = d;
    key.shadow.camera.top = d;
    key.shadow.camera.bottom = -d;
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 80;
    key.shadow.bias = -0.0005;
    key.shadow.normalBias = 0.02;
  }
  scene.add(key);

  const rim = new THREE.DirectionalLight(0x38bdf8, 0.65);
  rim.position.set(-14, 10, -16);
  scene.add(rim);

  return key;
}

export function startPacedLoop(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  isSoftwareGl: boolean,
  onFrame: (dt: number, elapsed: number) => void
): () => void {
  const clock = new THREE.Clock();
  let frameId = 0;
  let stopped = false;

  if (!isSoftwareGl) {
    try {
      renderer.compile(scene, camera);
    } catch {
      // ignore shader warm errors on constrained devices
    }
  }

  function afterDraw(cb: () => void) {
    if (stopped) return;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (stopped) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        frameId = window.setTimeout(cb, 80);
      }
    };
    frameId = window.setTimeout(poll, 5);
  }

  function tick() {
    if (stopped) return;
    const dt = Math.min(0.08, clock.getDelta());
    const elapsed = clock.getElapsedTime();
    onFrame(dt, elapsed);
    renderer.render(scene, camera);
    if (isSoftwareGl) {
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }
  }

  tick();

  return () => {
    stopped = true;
    cancelAnimationFrame(frameId);
    clearTimeout(frameId);
  };
}

export function makeFloorGridTexture(
  renderer: THREE.WebGLRenderer,
  bgHex: string,
  lineHex: string,
  accentHex?: string
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 512, 512);

  ctx.strokeStyle = lineHex;
  ctx.lineWidth = 2;
  const step = 64;
  for (let i = 0; i <= 512; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }
  if (accentHex) {
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, 508, 508);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return tex;
}

// Composite 3-12 part procedural 3D models (bottom-center grounded)
export function buildAstronautMesh(colorHex: string): THREE.Group {
  const group = new THREE.Group();
  const suitMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.45, metalness: 0.15 });
  const trimMat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.35, metalness: 0.4 });
  const visorMat = new THREE.MeshPhysicalMaterial({ color: 0x0f172a, roughness: 0.08, metalness: 0.9, clearcoat: 1.0 });
  const packMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.5, metalness: 0.6 });

  const bootL = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.25, 0.36), trimMat);
  bootL.position.set(-0.2, 0.125, 0);
  const bootR = bootL.clone();
  bootR.position.x = 0.2;

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.38, 0.55, 6, 12), suitMat);
  torso.position.y = 0.8;
  torso.castShadow = true;

  const chestStripe = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.22, 0.52), trimMat);
  chestStripe.position.set(0, 0.92, 0.06);

  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.36, 18, 16), suitMat);
  helmet.position.y = 1.48;
  helmet.castShadow = true;

  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 14, -Math.PI * 0.35, Math.PI * 0.7, Math.PI * 0.25, Math.PI * 0.45), visorMat);
  visor.position.set(0, 1.48, 0.12);

  const jetpack = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.65, 0.3), packMat);
  jetpack.position.set(0, 0.88, -0.36);

  const thrusterGlow = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.12, 0.18, 10),
    new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x06b6d4, emissiveIntensity: 1.8 })
  );
  thrusterGlow.position.set(-0.14, 0.52, -0.38);
  const thrusterGlowR = thrusterGlow.clone();
  thrusterGlowR.position.x = 0.14;

  group.add(bootL, bootR, torso, chestStripe, helmet, visor, jetpack, thrusterGlow, thrusterGlowR);
  return group;
}

export function buildWorkerMesh(colorHex: string): THREE.Group {
  const group = new THREE.Group();
  const coverallMat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.75, metalness: 0.08 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xf1c27d, roughness: 0.6, metalness: 0.05 });
  const hatMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.25, metalness: 0.2 });
  const beltMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.8, metalness: 0.2 });

  const legL = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.13, 0.6, 10), coverallMat);
  legL.position.set(-0.17, 0.3, 0);
  const legR = legL.clone();
  legR.position.x = 0.17;

  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.35, 0.7, 12), coverallMat);
  torso.position.y = 0.92;
  torso.castShadow = true;

  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.12, 12), beltMat);
  belt.position.y = 0.65;

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.26, 16, 14), skinMat);
  head.position.y = 1.48;

  const hatDome = new THREE.Mesh(new THREE.SphereGeometry(0.29, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.52), hatMat);
  hatDome.position.y = 1.54;
  const hatBrim = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.04, 16), hatMat);
  hatBrim.position.set(0, 1.55, 0.05);

  const torch = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.05, 0.36, 10), beltMat);
  torch.rotation.x = Math.PI / 2;
  torch.position.set(0.38, 0.98, 0.24);

  const torchLens = new THREE.Mesh(
    new THREE.CircleGeometry(0.055, 10),
    new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xfde047, emissiveIntensity: 2.2 })
  );
  torchLens.position.set(0.38, 0.98, 0.43);

  group.add(legL, legR, torso, belt, head, hatDome, hatBrim, torch, torchLens);
  return group;
}

export function buildMonsterMesh(): THREE.Group {
  const group = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.9, metalness: 0.1 });
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 3.0 });

  const body = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.9, 10), bodyMat);
  body.position.y = 0.95;
  body.castShadow = true;

  const head = new THREE.Mesh(new THREE.DodecahedronGeometry(0.38, 0), bodyMat);
  head.position.y = 1.95;

  const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 8), eyeMat);
  eyeL.position.set(-0.13, 2.0, 0.31);
  const eyeR = eyeL.clone();
  eyeR.position.x = 0.13;

  const armL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.0, 0.14), bodyMat);
  armL.position.set(-0.52, 1.25, 0.25);
  armL.rotation.set(-0.6, 0, 0.25);
  const armR = armL.clone();
  armR.position.x = 0.52;
  armR.rotation.z = -0.25;

  const hornL = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.35, 6), bodyMat);
  hornL.position.set(-0.22, 2.35, 0);
  hornL.rotation.z = 0.35;
  const hornR = hornL.clone();
  hornR.position.x = 0.22;
  hornR.rotation.z = -0.35;

  group.add(body, head, eyeL, eyeR, armL, armR, hornL, hornR);
  return group;
}

export function buildPassengerMesh(colorHex: string): THREE.Group {
  const group = new THREE.Group();
  const coatMat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.6, metalness: 0.15 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7, metalness: 0.2 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xe6b89c, roughness: 0.55 });

  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.36, 0.95, 12), coatMat);
  body.position.y = 0.65;
  body.castShadow = true;

  const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.32, 10), darkMat);
  legs.position.y = 0.16;

  const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.06, 8, 16), new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.8 }));
  scarf.rotation.x = Math.PI / 2;
  scarf.position.y = 1.14;

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.25, 16, 14), skinMat);
  head.position.y = 1.38;

  const hatBrim = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.04, 16), darkMat);
  hatBrim.position.y = 1.56;
  const hatTop = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.22, 14), darkMat);
  hatTop.position.y = 1.67;

  group.add(legs, body, scarf, head, hatBrim, hatTop);
  return group;
}

export function buildOfficeChairRacerMesh(colorHex: string): THREE.Group {
  const group = new THREE.Group();
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.2, metalness: 0.9 });
  const cushionMat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.65, metalness: 0.1 });
  const tankMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.28, metalness: 0.65 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xf1c27d, roughness: 0.55 });

  // 5-wheel base
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.06, 0.55), chromeMat);
    arm.position.set(Math.sin(a) * 0.25, 0.12, Math.cos(a) * 0.25);
    arm.rotation.y = a;
    group.add(arm);

    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.06, 10), new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.8 }));
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(Math.sin(a) * 0.48, 0.08, Math.cos(a) * 0.48);
    group.add(wheel);
  }

  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.45, 10), chromeMat);
  pole.position.y = 0.34;

  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.14, 0.72), cushionMat);
  seat.position.y = 0.58;
  seat.castShadow = true;

  const backrest = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.85, 0.14), cushionMat);
  backrest.position.set(0, 1.04, -0.32);
  backrest.rotation.x = -0.1;

  // Rider
  const riderTorso = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.58, 0.32), new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.7 }));
  riderTorso.position.set(0, 0.96, -0.04);
  const riderHead = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 12), skinMat);
  riderHead.position.set(0, 1.44, 0.02);

  // Rear Fire Extinguisher Jet Booster
  const extinguisher = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.56, 12), tankMat);
  extinguisher.rotation.x = Math.PI / 2.2;
  extinguisher.position.set(0, 0.82, -0.56);

  group.add(pole, seat, backrest, riderTorso, riderHead, extinguisher);
  return group;
}

export function buildCannonMesh(teamColorHex: string): THREE.Group {
  const group = new THREE.Group();
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.85, metalness: 0.05 });
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.3, metalness: 0.85 });
  const accentMat = new THREE.MeshStandardMaterial({ color: teamColorHex, roughness: 0.35, metalness: 0.6 });

  const base = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.4, 1.3), woodMat);
  base.position.y = 0.45;
  base.castShadow = true;

  const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.18, 14);
  for (const sx of [-0.55, 0.55]) {
    for (const sz of [-0.72, 0.72]) {
      const w = new THREE.Mesh(wheelGeo, ironMat);
      w.rotation.x = Math.PI / 2;
      w.position.set(sx, 0.42, sz);
      group.add(w);
    }
  }

  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 2.2, 16), ironMat);
  barrel.rotation.z = -Math.PI / 3;
  barrel.position.set(0.35, 1.15, 0);
  barrel.castShadow = true;

  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.06, 8, 16), accentMat);
  ring.rotation.y = Math.PI / 2;
  ring.rotation.x = Math.PI / 6;
  ring.position.set(0.85, 1.45, 0);

  group.add(base, barrel, ring);
  return group;
}

export function buildCelebrityBustMesh(accentHex: string): THREE.Group {
  const group = new THREE.Group();
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.2, metalness: 0.92 });
  const velvetMat = new THREE.MeshStandardMaterial({ color: 0x3b0764, roughness: 0.85, metalness: 0.1 });
  const shadeMat = new THREE.MeshPhysicalMaterial({ color: 0x090d16, roughness: 0.05, metalness: 0.9, clearcoat: 1 });
  const accentMat = new THREE.MeshStandardMaterial({ color: accentHex, emissive: accentHex, emissiveIntensity: 1.2, roughness: 0.3 });

  const plinthBase = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.7, 0.45, 24), velvetMat);
  plinthBase.position.y = 0.225;
  plinthBase.receiveShadow = true;

  const plinthColumn = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.15, 1.4, 24), velvetMat);
  plinthColumn.position.y = 1.15;
  plinthColumn.castShadow = true;

  const goldRing = new THREE.Mesh(new THREE.TorusGeometry(1.02, 0.07, 10, 28), goldMat);
  goldRing.rotation.x = Math.PI / 2;
  goldRing.position.y = 1.85;

  const shoulders = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.82, 0.72, 18), goldMat);
  shoulders.position.y = 2.25;
  shoulders.castShadow = true;

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.48, 20, 18), goldMat);
  head.position.y = 3.05;
  head.castShadow = true;

  const lensL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.08), shadeMat);
  lensL.position.set(-0.16, 3.08, 0.45);
  const lensR = lensL.clone();
  lensR.position.x = 0.16;
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 0.06), goldMat);
  bridge.position.set(0, 3.1, 0.46);

  const halo = new THREE.Mesh(new THREE.TorusGeometry(1.35, 0.04, 8, 36), accentMat);
  halo.position.y = 3.05;
  halo.rotation.x = 0.35;

  group.add(plinthBase, plinthColumn, goldRing, shoulders, head, lensL, lensR, bridge, halo);
  return group;
}
