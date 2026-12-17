import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import {
  buildAstronautMesh,
  buildCelebrityBustMesh,
  buildOfficeChairRacerMesh,
  createThreeRig,
  setupStudioLighting,
  startPacedLoop,
} from '../three/engineUtils.ts';

interface Props {
  activeAccentHex?: string;
}

export const HeroStage3D: React.FC<Props> = ({ activeAccentHex = '#F59E0B' }) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const accentRef = useRef(activeAccentHex);
  accentRef.current = activeAccentHex;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const rig = createThreeRig(container, {
      fov: 48,
      bgColor: 0x0b0e14,
      fogColor: 0x0b0e14,
      fogDensity: 0.03,
      cameraPos: [0, 3.2, 8.2],
    });
    const { scene, camera, renderer, isSoftwareGl } = rig;
    setupStudioLighting(scene, isSoftwareGl, { keyColor: 0xfef3c7, keyIntensity: 1.5, skyColor: 0x38bdf8, groundColor: 0x0f172a });

    // Central floating pedestal
    const stageRing = new THREE.Mesh(
      new THREE.CylinderGeometry(3.4, 3.8, 0.35, 32),
      new THREE.MeshStandardMaterial({ color: 0x161d2d, roughness: 0.3, metalness: 0.75 })
    );
    stageRing.position.y = -0.2;
    stageRing.receiveShadow = true;
    scene.add(stageRing);

    const accentRing = new THREE.Mesh(
      new THREE.TorusGeometry(3.45, 0.05, 8, 48),
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 1.4 })
    );
    accentRing.rotation.x = Math.PI / 2;
    accentRing.position.y = 0.02;
    scene.add(accentRing);

    // Centerpiece: Celebrity Golden Bust + Orbiting Astronaut + Office Chair Racer + Crystal Cube
    const bust = buildCelebrityBustMesh('#F59E0B');
    bust.scale.setScalar(0.68);
    bust.position.set(0, 0, 0);
    scene.add(bust);

    const astro = buildAstronautMesh('#06B6D4');
    astro.scale.setScalar(0.75);
    scene.add(astro);

    const racer = buildOfficeChairRacerMesh('#EF4444');
    racer.scale.setScalar(0.72);
    scene.add(racer);

    const dice = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.55, 0),
      new THREE.MeshStandardMaterial({ color: 0xa855f7, emissive: 0x7e22ce, emissiveIntensity: 0.6, metalness: 0.7, roughness: 0.2 })
    );
    scene.add(dice);

    let pointerX = 0;
    let pointerY = 0;
    const onMove = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerX = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
      pointerY = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    };
    renderer.domElement.addEventListener('pointermove', onMove);

    const stopLoop = startPacedLoop(renderer, scene, camera, isSoftwareGl, (dt, elapsed) => {
      const mat = accentRing.material as THREE.MeshStandardMaterial;
      mat.color.set(accentRef.current);
      mat.emissive.set(accentRef.current);

      bust.rotation.y = elapsed * 0.6;
      bust.position.y = Math.sin(elapsed * 1.6) * 0.08;

      astro.position.set(Math.cos(elapsed * 0.9) * 2.5, 0.5 + Math.sin(elapsed * 2) * 0.35, Math.sin(elapsed * 0.9) * 2.5);
      astro.rotation.y = -elapsed * 0.9;

      racer.position.set(Math.cos(elapsed * 0.9 + 2.1) * 2.5, 0.1, Math.sin(elapsed * 0.9 + 2.1) * 2.5);
      racer.rotation.y = -elapsed * 0.9;

      dice.position.set(Math.cos(elapsed * 0.9 + 4.2) * 2.5, 0.9 + Math.cos(elapsed * 2.2) * 0.3, Math.sin(elapsed * 0.9 + 4.2) * 2.5);
      dice.rotation.x = elapsed * 1.2;
      dice.rotation.y = elapsed * 1.4;

      camera.position.x = THREE.MathUtils.damp(camera.position.x, pointerX * 2.4, 4, dt);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, 3.0 - pointerY * 0.8, 4, dt);
      camera.lookAt(0, 1.1, 0);
    });

    return () => {
      renderer.domElement.removeEventListener('pointermove', onMove);
      stopLoop();
      rig.dispose();
    };
  }, []);

  return <div ref={mountRef} className="w-full h-full min-h-[300px]" />;
};
