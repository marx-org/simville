import { describe, expect, test } from 'bun:test';
import {
  SNAP_SPEED, shouldSnapPositions, lerpPosition, shortestAngleDelta, slerpHeading, createTwoClock,
} from '../src/scene/two-clock.ts';
import {
  VILLAGER_PARTS, INSTANCED_MATRIX_BUDGET, createInstancePool, setInstanceMatrix, uploadOncePerFrame,
} from '../src/scene/instancing.ts';
import { LOD_DISTANCES, lodForDistance, type QualityTier } from '../src/scene/lod.ts';
import {
  BUBBLE_CAPS, EMA_FRAMES, STEP_DOWN_MS, STEP_UP_MS, HYSTERESIS_MS,
  createQualityGovernor,
} from '../src/scene/quality-governor.ts';
import {
  AGENT_RADIUS, SEPARATION_CAP_M, HASH_CELL_M, separateCosmetic,
  type StaticCollider,
} from '../src/scene/collision.ts';
import {
  FRAME_BUDGET_MS, NAMED_BASELINE, createInstrumentation,
} from '../src/scene/instrumentation.ts';
import {
  COMMITTED_ASSET_ROOT, isBuildTimeAsset, assertNoRuntimeDownloads,
} from '../src/scene/assets.ts';
import { pickRenderer } from '../src/scene/renderer-pick.ts';

describe('T-PERF two-clock animation (17 §17.2)', () => {
  test('positions lerp between samples; heading uses shortest-angle', () => {
    const prev = { x: 0, z: 0 };
    const next = { x: 10, z: 20 };
    const mid = lerpPosition(prev, next, 0.5);
    expect(mid.x).toBe(5);
    expect(mid.z).toBe(10);
    expect(lerpPosition(prev, next, 0)).toEqual(prev);
    expect(lerpPosition(prev, next, 1)).toEqual(next);

    // Shortest angle: 350° → 10° goes forward 20°, not backward 340°.
    const d = shortestAngleDelta((350 * Math.PI) / 180, (10 * Math.PI) / 180);
    expect(d).toBeCloseTo((20 * Math.PI) / 180, 9);
    const h = slerpHeading((350 * Math.PI) / 180, (10 * Math.PI) / 180, 0.5);
    const hNorm = ((h % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI); // 360° ≡ 0°
    expect(hNorm).toBeCloseTo(0, 6); // midpoint of the short arc = 0°
  });

  test('≥60× snaps positions; ≤10× interpolates smoothly', () => {
    expect(SNAP_SPEED).toBe(60);
    expect(shouldSnapPositions(1)).toBe(false);
    expect(shouldSnapPositions(10)).toBe(false);
    expect(shouldSnapPositions(60)).toBe(true);
    expect(shouldSnapPositions(600)).toBe(true);
  });

  test('two clocks: authoritative sim sampling ≤10Hz drives 60fps render alpha', () => {
    const clock = createTwoClock();
    clock.sampleSim(100, { a: { x: 0, z: 0 } });
    clock.advanceRender(0);
    expect(clock.alpha()).toBe(0);
    clock.sampleSim(101, { a: { x: 2, z: 0 } });
    clock.advanceRender(50); // half of the 100ms sample interval
    expect(clock.alpha()).toBeCloseTo(0.5, 6);
    const pos = lerpPosition(clock.previous('a')!, clock.current('a')!, clock.alpha());
    expect(pos.x).toBeCloseTo(1, 6);
  });
});

describe('T-PERF instancing and LOD (17 §17.3)', () => {
  test('preallocated typed arrays cover 138 agents × 6 parts, dynamic usage', () => {
    expect(VILLAGER_PARTS).toHaveLength(6);
    expect(INSTANCED_MATRIX_BUDGET).toBe(138 * 6);
    const pool = createInstancePool(138, VILLAGER_PARTS);
    expect(pool.matrices.length).toBe(138 * 6 * 16); // Float32Array, no per-frame allocation
    expect(pool.colors.length).toBe(138 * 6 * 3);
    expect(pool.usage).toBe('dynamic');
    // Out-of-range writes reject instead of growing.
    expect(setInstanceMatrix(pool, 'body', 138, new Float32Array(16))).toBe(false);
    expect(setInstanceMatrix(pool, 'body', 137, new Float32Array(16).fill(1))).toBe(true);
  });

  test('instanceMatrix uploads once per frame', () => {
    const pool = createInstancePool(10, VILLAGER_PARTS);
    setInstanceMatrix(pool, 'body', 0, new Float32Array(16));
    expect(uploadOncePerFrame(pool)).toBe(true); // first write flags upload
    uploadOncePerFrame(pool, true); // consumed
    expect(uploadOncePerFrame(pool)).toBe(false); // no new writes → no upload
  });

  test('LOD buckets by distance per quality tier: far dots, mid instanced, near detailed', () => {
    expect(lodForDistance(200, 'low')).toBe('far');
    expect(lodForDistance(5, 'low')).toBe('near');
    // Tier widens/narrows the mid band.
    expect(LOD_DISTANCES.low.far < LOD_DISTANCES.medium.far).toBe(true);
    expect(LOD_DISTANCES.medium.far < LOD_DISTANCES.high.far).toBe(true);
    const mid = (LOD_DISTANCES.medium.far + LOD_DISTANCES.medium.near) / 2;
    expect(lodForDistance(mid, 'medium')).toBe('mid');
    expect(lodForDistance(LOD_DISTANCES.high.near - 1, 'high')).toBe('near');
    expect(lodForDistance(LOD_DISTANCES.high.far + 1, 'high')).toBe('far');
  });
});

describe('T-PERF adaptive quality governor (17 §17.6)', () => {
  test('tier constants: pixel ratio, bubble caps 6/10/12', () => {
    expect(BUBBLE_CAPS.low).toBe(6);
    expect(BUBBLE_CAPS.medium).toBe(10);
    expect(BUBBLE_CAPS.high).toBe(12);
    expect(EMA_FRAMES).toBe(60);
    expect(STEP_DOWN_MS).toBe(26);
    expect(STEP_UP_MS).toBe(16);
    expect(HYSTERESIS_MS).toBe(3000);
  });

  test('auto steps down after sustained slow frames and up after sustained fast frames', () => {
    const gov = createQualityGovernor('auto');
    expect(gov.tier()).toBe('medium'); // capability-probe default start
    let now = 0;
    // Slow frames (30ms) for 3+ seconds → step down to low.
    for (let i = 0; i < 400; i++) {
      now += 16;
      gov.observe(30, now);
    }
    expect(gov.tier()).toBe('low');
    // Fast frames (10ms) past one hysteresis window → exactly one step up.
    for (let i = 0; i < 250; i++) {
      now += 16;
      gov.observe(10, now);
    }
    expect(gov.tier()).toBe('medium'); // single step up, not oscillation
  });

  test('manual override pins the tier; observable exposes EMA and mode', () => {
    const gov = createQualityGovernor('high');
    let now = 0;
    for (let i = 0; i < 400; i++) {
      now += 16;
      gov.observe(50, now); // very slow — but manual high stays
    }
    expect(gov.tier()).toBe('high');
    expect(gov.mode()).toBe('high');
    const snap = gov.observable();
    expect(snap.tier).toBe('high');
    expect(snap.mode).toBe('high');
    expect(typeof snap.emaMs).toBe('number');
    expect(snap.bubbleCap).toBe(12);
  });

  test('hysteresis prevents oscillation around the threshold', () => {
    const gov = createQualityGovernor('auto');
    let now = 0;
    // Alternating 20ms/30ms frames average near the boundary — no flapping.
    const seen = new Set<string>();
    for (let i = 0; i < 600; i++) {
      now += 16;
      gov.observe(i % 2 === 0 ? 20 : 30, now);
      seen.add(gov.tier());
    }
    expect(seen.size).toBeLessThanOrEqual(2); // at most one step change
  });
});

describe('T-PERF cosmetic collision/separation (17 §17.8)', () => {
  const colliders: StaticCollider[] = [
    { kind: 'circle', x: 0, z: 0, r: 1 }, // well
    { kind: 'box', x: 10, z: 0, w: 4, h: 3 }, // house
  ];

  test('push-out capped at 0.5m, never alters authoritative input', () => {
    const agents = [
      { id: 'a1', x: 0.1, z: 0.1 }, // overlapping the well
      { id: 'a2', x: 0.2, z: 0 },
      { id: 'a3', x: 20, z: 20 }, // far away: untouched
    ];
    const frozen = JSON.parse(JSON.stringify(agents));
    const offsets = separateCosmetic(agents, colliders, 1);
    // Input arrays never mutated.
    expect(agents).toEqual(frozen);
    const a3 = offsets.find((o) => o.id === 'a3')!;
    expect(a3.dx).toBe(0);
    expect(a3.dz).toBe(0);
    for (const o of offsets) {
      const dist = Math.hypot(o.dx, o.dz);
      expect(dist).toBeLessThanOrEqual(SEPARATION_CAP_M + 1e-9);
    }
  });

  test('separation never pushes an agent into a wall (re-resolved against statics)', () => {
    const agents = [{ id: 'a1', x: 8.1, z: 0 }]; // just outside the house box (x 8..12)
    const offsets = separateCosmetic(agents, colliders, 1);
    const o = offsets[0]!;
    // After displacement the agent must stay clear of the collider.
    const nx = agents[0]!.x + o.dx;
    const nz = agents[0]!.z + o.dz;
    const insideBox = nx > 8 && nx < 12 && nz > -1.5 && nz < 1.5;
    expect(insideBox).toBe(false);
  });

  test('≥60× skips separation and snaps to authoritative positions', () => {
    const agents = [{ id: 'a1', x: 0.1, z: 0.1 }, { id: 'a2', x: 0.2, z: 0 }];
    const offsets = separateCosmetic(agents, colliders, 600);
    expect(offsets.every((o) => o.dx === 0 && o.dz === 0)).toBe(true);
  });

  test('spatial hash cell size is 4m and bounds queries', () => {
    expect(HASH_CELL_M).toBe(4);
    expect(AGENT_RADIUS).toBe(0.28);
    expect(SEPARATION_CAP_M).toBe(0.5);
  });
});

describe('T-PERF instrumentation and budget (17 §17.7)', () => {
  test('frame budget 33ms; named baseline M1/16GB/1080p/DPR1/low WebGL2 at 140+2', () => {
    expect(FRAME_BUDGET_MS).toBe(33);
    expect(NAMED_BASELINE).toMatchObject({
      device: 'Apple M1 16GB',
      resolution: '1920x1080',
      dpr: 1,
      quality: 'low',
      api: 'webgl2',
      targetFps: 30,
      villagers: 140,
      visitors: 2,
    });
  });

  test('instrumentation tracks EMA, fps and renderer.info; withinBudget flips', () => {
    const inst = createInstrumentation();
    expect(inst.withinBudget()).toBe(true);
    let now = 0;
    for (let i = 0; i < 100; i++) {
      now += 16;
      inst.observeFrame(16, now);
    }
    expect(inst.emaMs()).toBeCloseTo(16, 3);
    expect(inst.fps()).toBeCloseTo(62.5, 0);
    expect(inst.withinBudget()).toBe(true);

    inst.observeRendererInfo({ drawCalls: 120, triangles: 250000, textures: 40 });
    const snap = inst.snapshot();
    expect(snap.drawCalls).toBe(120);
    expect(snap.backend).toBe('webgl2');

    // Sustained slow frames blow the budget.
    for (let i = 0; i < 200; i++) {
      now += 16;
      inst.observeFrame(50, now);
    }
    expect(inst.withinBudget()).toBe(false);
  });
});

describe('T-PERF build-time assets and renderer choice (17 §17.5/17.10)', () => {
  test('assets are committed under frontend/public — no runtime downloads', () => {
    expect(COMMITTED_ASSET_ROOT).toBe('frontend/public/');
    expect(isBuildTimeAsset('frontend/public/textures/atlas.ktx2')).toBe(true);
    expect(isBuildTimeAsset('frontend/public/characters/villager.glb')).toBe(true);
    // CDN URLs and runtime fetches are rejected.
    expect(isBuildTimeAsset('https://cdn.example.com/tex.png')).toBe(false);
    expect(() => assertNoRuntimeDownloads([
      { path: 'frontend/public/textures/a.ktx2', license: 'FLUX-build-time' },
      { path: 'frontend/public/characters/b.glb', license: 'CC0', provenance: 'quaternius.com' },
    ])).not.toThrow();
    expect(() => assertNoRuntimeDownloads([
      { path: 'https://cdn.example.com/c.glb', license: 'CC0' },
    ])).toThrow();
  });

  test('WebGPU stays disabled until flag + availability + parity all hold', () => {
    expect(pickRenderer({ webgpu: false, webgpuAvailable: true, parityVerified: true })).toBe('webgl2');
    expect(pickRenderer({ webgpu: true, webgpuAvailable: false, parityVerified: true })).toBe('webgl2');
    expect(pickRenderer({ webgpu: true, webgpuAvailable: true, parityVerified: false })).toBe('webgl2');
    expect(pickRenderer({ webgpu: true, webgpuAvailable: true, parityVerified: true })).toBe('webgpu');
  });
});
