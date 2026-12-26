import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { buildVillageScene, updateAgents } from './scene/village-scene.ts';
import { orbitFromPointer, cameraPositionFromOrbit, applyCameraKey, DEFAULT_ORBIT, type OrbitState } from './scene/camera-controls.ts';
import { shouldSnapPositions } from './scene/two-clock.ts';
import { createMotionTracker, type SimClock } from './scene/motion.ts';
import { CAMERA_KEY_MAP } from './panels/keyboard.ts';
import { shortcutAllowed } from './panels/keyboard.ts';
import { createContextLossMachine } from './scene/context-loss.ts';
import type { LayoutBuild } from '../../shared/src/content/layout.ts';
import type { WsStore } from './state/ws-store.ts';

export type SceneViewProps = {
  layout: LayoutBuild['layout'];
  store: WsStore;
  onTogglePause?: () => void;
  /** Stable ref to the client sim clock (synced from status polls by App). */
  clockRef: { current: SimClock };
};

/**
 * Primitive WebGL2 village view (17 §17.1–17.5). Renders authoritative WS
 * state; owns no simulation logic. Keyboard shortcuts follow the normative
 * 10 §10.1 mapping and ignore focused inputs; WebGL context loss pauses
 * rendering and rebuilds on restore.
 */
export function SceneView({ layout, store, onTogglePause, clockRef }: SceneViewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // Latest pause toggle without re-initializing the WebGL renderer on every
  // App render (#43): the effect deps stay [layout, store]; App re-renders
  // every status poll and a fresh prop identity used to tear the scene down
  // and reset the orbit camera each second (zoom appeared dead).
  const toggleRef = useRef(onTogglePause);
  useEffect(() => { toggleRef.current = onTogglePause; });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    const village = buildVillageScene(layout);
    const scene = village.scene;
    const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 600);
    const contextLoss = createContextLossMachine();

    const sun = new THREE.DirectionalLight(0xffffff, 1.2);
    sun.position.set(60, 120, 40);
    scene.add(sun);
    scene.add(new THREE.AmbientLight(0xffffff, 0.55));

    let orbit: OrbitState = { ...DEFAULT_ORBIT, target: { ...DEFAULT_ORBIT.target } };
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

    // 10 §10.1: keyboard shortcuts ignore focused inputs (10 §10.7).
    const onKeyDown = (ev: KeyboardEvent) => {
      const target = ev.target;
      const el = target instanceof HTMLElement
        ? { tagName: target.tagName, contentEditable: target.isContentEditable }
        : { tagName: 'BODY' };
      if (!shortcutAllowed(el)) return;
      const key = ev.key === ' ' ? ' ' : ev.key.toLowerCase();
      const action = CAMERA_KEY_MAP[key];
      if (!action) return;
      if (action === 'pause') {
        ev.preventDefault();
        toggleRef.current?.();
        return;
      }
      if (action === 'close-modal' || action === 'collider-debug') return; // handled by modals/scene overlays
      ev.preventDefault();
      orbit = applyCameraKey(orbit, action);
    };

    // 17 §17.6: context loss pauses rendering; restore rebuilds.
    const onContextLost = (ev: Event) => {
      ev.preventDefault();
      contextLoss.onLost();
    };
    const onContextRestored = () => {
      contextLoss.onRestored();
      // Scene graph rebuild happens on the next frame after restore.
      contextLoss.onRebuilt();
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKeyDown);
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);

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
    const tracker = createMotionTracker();
    let lastSeq = -1;
    const frame = () => {
      if (contextLoss.canRender()) {
        // Agents come from the authoritative store; the client never simulates.
        // Sparse per-tick samples are smoothed with a capped dead-reckoning
        // tracker on the render clock (17 §17.2, #46); ≥60× snaps.
        const simTick = clockRef.current.simTick(Date.now());
        const snap = shouldSnapPositions(clockRef.current.speed());
        const entities = [...store.entities.values()].filter((e) => e.channel === 'agents');
        if (store.seq !== lastSeq) {
          lastSeq = store.seq;
          for (const e of entities) {
            const d = e.data as { x?: number; z?: number };
            if (typeof d.x === 'number' && typeof d.z === 'number') {
              // Rebase onto the rendered position so a late/lagging sample
              // never teleports the render; velocity absorbs the correction.
              const rendered = tracker.render(e.id, simTick);
              tracker.sample(e.id, simTick, { x: d.x, z: d.z });
              if (rendered) tracker.rebase(e.id, rendered);
            }
          }
        }
        const markers = entities.map((e) => {
          const d = e.data as { x: number; z: number };
          const p = snap ? { x: d.x, z: d.z } : (tracker.render(e.id, simTick) ?? { x: d.x, z: d.z });
          return { id: e.id, x: p.x, z: p.z };
        });
        // E2E hook: sampled render positions for smoothness assertions (#46).
        (window as unknown as Record<string, unknown>).__renderPositions = markers.slice(0, 20);
        (window as unknown as Record<string, unknown>).__sceneDebug = {
          storeSeq: store.seq, lastSeq, simTick, snap,
          tracker: tracker.debug(),
          clockSpeed: clockRef.current.speed(),
        };
        updateAgents(village.groups.agents, markers);
        const pos = cameraPositionFromOrbit(orbit);
        camera.position.set(pos.x, pos.y, pos.z);
        camera.lookAt(orbit.target.x, 0, orbit.target.z);
        renderer.render(scene, camera);
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      window.removeEventListener('resize', resize);
      renderer.dispose();
    };
  }, [layout, store]);

  return <canvas ref={canvasRef} id="village-view" />;
}
