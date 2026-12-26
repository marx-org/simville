import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { BuildingsRenderer } from './scene/buildings.ts';
import { VillagerRenderer } from './scene/villagers.ts';
import { Atmosphere } from './scene/atmosphere.ts';
import { placeDefsFromLayout, agentVisuals as visualsForIds, anchorsFromLayout } from './scene/visuals-adapter.ts';
import type { AgentVisual, InterpAgent, QualityPreset } from './scene/scene-types.ts';
import { orbitFromPointer, cameraPositionFromOrbit, applyCameraKey, DEFAULT_ORBIT, type OrbitState } from './scene/camera-controls.ts';
import { shouldSnapPositions } from './scene/two-clock.ts';
import { createMotionTracker, type SimClock } from './scene/motion.ts';
import { CAMERA_KEY_MAP } from './panels/keyboard.ts';
import { shortcutAllowed } from './panels/keyboard.ts';
import { createContextLossMachine } from './scene/context-loss.ts';
import { projectLabel, LANDMARK_KINDS } from './scene/label-project.ts';
import { placeName } from '../../shared/src/content/place-names.ts';
import type { LayoutBuild } from '../../shared/src/content/layout.ts';
import type { WsStore } from './state/ws-store.ts';

export type SceneViewProps = {
  layout: LayoutBuild['layout'];
  store: WsStore;
  onTogglePause?: () => void;
  /** Stable ref to the client sim clock (synced from status polls by App). */
  clockRef: { current: SimClock };
  /** Stable ref to the currently selected agent id (selection ring). */
  selectedRef: { current: string | null };
  /** Perf HUD feed (#47): fps EMA + draw calls + camera pose, throttled ~2 Hz. */
  onPerf?: (perf: { fps: number; draws: number; camX: number; camZ: number; radius: number }) => void;
};

const HIGH_PRESET: QualityPreset = { tier: 'high', shadows: true, shadowMapSize: 1024, foliageScale: 1 };
const DETAIL_DISTANCE = 70;

/**
 * Primitive WebGL2 village view (17 §17.1–17.5). Renders authoritative WS
 * state; owns no simulation logic. Keyboard shortcuts follow the normative
 * 10 §10.1 mapping and ignore focused inputs; WebGL context loss pauses
 * rendering and rebuilds on restore.
 */
export function SceneView({ layout, store, onTogglePause, clockRef, selectedRef, onPerf }: SceneViewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // Latest pause toggle without re-initializing the WebGL renderer on every
  // App render (#43): the effect deps stay [layout, store]; App re-renders
  // every status poll and a fresh prop identity used to tear the scene down
  // and reset the orbit camera each second (zoom appeared dead).
  const toggleRef = useRef(onTogglePause);
  useEffect(() => { toggleRef.current = onTogglePause; });
  const perfRef = useRef(onPerf);
  useEffect(() => { perfRef.current = onPerf; });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.shadowMap.enabled = true;
    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0xd7e3c8, 140, 340);
    const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 600);
    const contextLoss = createContextLossMachine();

    // Landmark label layer (#47): DOM tags projected 3D→screen each frame,
    // prototype overlay.ts style. Pointer-transparent, built once per layout.
    const labelLayer = document.createElement('div');
    labelLayer.className = 'label-layer';
    canvas.parentElement?.appendChild(labelLayer);
    const labelNodes: { node: HTMLDivElement; x: number; z: number }[] = [];
    for (const p of layout.places) {
      if (!LANDMARK_KINDS.has(p.kind)) continue;
      const node = document.createElement('div');
      node.className = 'label';
      node.textContent = placeName(p.kind, p.id);
      labelLayer.appendChild(node);
      labelNodes.push({ node, x: p.position.x, z: p.position.z });
    }

    // Prototype-parity renderer set (#47): kit-of-parts village, instanced
    // crowd, day/night atmosphere — driven by the shared layout and the
    // authoritative WS state; no simulation logic here.
    const anchors = anchorsFromLayout(layout);
    const buildings = new BuildingsRenderer(placeDefsFromLayout(layout), anchors);
    scene.add(buildings.group, buildings.ground);
    const atmosphere = new Atmosphere(scene, 240, anchors);
    atmosphere.applyShadowPreset(HIGH_PRESET);
    let villagers: VillagerRenderer | null = null;
    let visuals: AgentVisual[] = [];
    let visualKey = '';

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
    let prevMs = performance.now();
    let fpsEma = 60;
    let lastPerfMs = 0;
    const frame = () => {
      const nowMs = performance.now();
      const dt = (nowMs - prevMs) / 1000;
      prevMs = nowMs;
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
        const markers: { id: string; x: number; z: number }[] = [];
        const interp: InterpAgent[] = [];
        for (const e of entities) {
          const d = e.data as { x: number; z: number; alive?: boolean };
          if (d.alive === false) continue;
          const p = snap ? { x: d.x, z: d.z } : (tracker.render(e.id, simTick) ?? { x: d.x, z: d.z });
          markers.push({ id: e.id, x: p.x, z: p.z });
          const v = tracker.velocity(e.id);
          const vx = v?.x ?? 0;
          const vz = v?.z ?? 0;
          interp.push({ x: p.x, z: p.z, heading: Math.atan2(vx, vz), speed: Math.hypot(vx, vz) });
        }
        const key = markers.map((m) => m.id).join(',');
        if (key !== visualKey) {
          visualKey = key;
          visuals = visualsForIds(markers.map((m) => m.id));
          if (!villagers) {
            villagers = new VillagerRenderer(Math.max(markers.length, 160));
            scene.add(villagers.group);
          }
        }
        const timeSec = Date.now() / 1000;
        buildings.update(timeSec, false, DETAIL_DISTANCE, camera);
        villagers?.update(visuals, interp, timeSec, camera, DETAIL_DISTANCE, selectedRef.current);
        atmosphere.update(simTick % 24, timeSec, HIGH_PRESET, false);
        // E2E hook: sampled render positions for smoothness assertions (#46).
        (window as unknown as Record<string, unknown>).__renderPositions = markers.slice(0, 20);
        (window as unknown as Record<string, unknown>).__sceneDebug = {
          storeSeq: store.seq, lastSeq, simTick, snap,
          tracker: tracker.debug(),
          clockSpeed: clockRef.current.speed(),
          labels: labelNodes.slice(0, 3).map((n) => (n.node as HTMLDivElement & { __last?: unknown }).__last),
        };
        const pos = cameraPositionFromOrbit(orbit);
        camera.position.set(pos.x, pos.y, pos.z);
        camera.lookAt(orbit.target.x, 0, orbit.target.z);
        renderer.render(scene, camera);

        // Landmark labels + perf HUD (#47): project tags, report fps/draws.
        const vw = renderer.domElement.clientWidth || window.innerWidth;
        const vh = renderer.domElement.clientHeight || window.innerHeight;
        for (const l of labelNodes) {
          const p = projectLabel(l.x, 4.6, l.z, camera, vw, vh);
          (l.node as HTMLDivElement & { __last?: unknown }).__last = { x: l.x, z: l.z, vis: p.visible, px: Math.round(p.x), py: Math.round(p.y) };
          l.node.style.display = p.visible ? '' : 'none';
          if (p.visible) {
            l.node.style.left = `${p.x}px`;
            l.node.style.top = `${p.y}px`;
          }
        }
        fpsEma = fpsEma * 0.92 + (1 / Math.max(dt, 0.001)) * 0.08;
        if (nowMs - lastPerfMs > 500) {
          lastPerfMs = nowMs;
          perfRef.current?.({
            fps: fpsEma, draws: renderer.info.render.calls,
            camX: pos.x, camZ: pos.z, radius: orbit.radius,
          });
        }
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
      labelLayer.remove();
      renderer.dispose();
    };
  }, [layout, store]);

  return <canvas ref={canvasRef} id="village-view" />;
}
