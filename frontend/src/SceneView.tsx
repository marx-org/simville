import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { buildVillageScene, updateAgents } from './scene/village-scene.ts';
import { orbitFromPointer, cameraPositionFromOrbit, type OrbitState } from './scene/camera-controls.ts';
import type { LayoutBuild } from '../../shared/src/content/layout.ts';
import type { WsStore } from './state/ws-store.ts';

export type SceneViewProps = { layout: LayoutBuild['layout']; store: WsStore };

/**
 * Primitive WebGL2 village view (17 §17.1–17.5). Renders authoritative WS
 * state; owns no simulation logic.
 */
export function SceneView({ layout, store }: SceneViewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    const village = buildVillageScene(layout);
    const scene = village.scene;
    const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 600);

    const sun = new THREE.DirectionalLight(0xffffff, 1.2);
    sun.position.set(60, 120, 40);
    scene.add(sun);
    scene.add(new THREE.AmbientLight(0xffffff, 0.55));

    let orbit: OrbitState = { theta: 0, phi: 0.9, radius: 120, target: { x: 0, z: 0 } };
    let dragging = false;
    let lastX = 0;
    let lastY = 0;

    const onPointerDown = (ev: PointerEvent) => { dragging = true; lastX = ev.clientX; lastY = ev.clientY; };
    const onPointerMove = (ev: PointerEvent) => {
      if (!dragging) return;
      orbit = orbitFromPointer(orbit, ev.clientX - lastX, ev.clientY - lastY, 0);
      lastX = ev.clientX; lastY = ev.clientY;
    };
    const onPointerUp = () => { dragging = false; };
    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault();
      orbit = orbitFromPointer(orbit, 0, 0, ev.deltaY);
    };
    canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });

    const resize = () => {
      const parent = canvas.parentElement;
      const w = parent?.clientWidth ?? window.innerWidth;
      const h = parent?.clientHeight ?? window.innerHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
    };
    resize();
    window.addEventListener('resize', resize);

    let raf = 0;
    const frame = () => {
      // Agents come from the authoritative store; the client never simulates.
      updateAgents(village.groups.agents, [...store.entities.values()]
        .filter((e) => e.channel === 'agents')
        .map((e) => {
          const d = e.data as { x: number; z: number };
          return { id: e.id, x: d.x, z: d.z };
        }));
      const pos = cameraPositionFromOrbit(orbit);
      camera.position.set(pos.x, pos.y, pos.z);
      camera.lookAt(orbit.target.x, 0, orbit.target.z);
      renderer.render(scene, camera);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('wheel', onWheel);
      window.removeEventListener('resize', resize);
      renderer.dispose();
    };
  }, [layout, store]);

  return <canvas ref={canvasRef} id="village-view" />;
}
