/**
 * 17 §17.7 performance budget and instrumentation: frame-time EMA, draw
 * calls/triangles/textures from renderer.info and the named reference
 * baseline. The 30fps gate is measured on the named profile, never promised
 * universally (17 §17.5).
 */

/** Client frame budget: ≤33ms/frame (≥30fps). */
export const FRAME_BUDGET_MS = 33;

/** Named baseline for the 30fps gate (13 §13.8 T-PERF). */
export const NAMED_BASELINE = {
  device: 'Apple M1 16GB',
  resolution: '1920x1080',
  dpr: 1,
  quality: 'low',
  api: 'webgl2',
  browser: 'pinned-release',
  targetFps: 30,
  villagers: 140,
  visitors: 2,
} as const;

export type RendererInfo = { drawCalls: number; triangles: number; textures: number };

export type InstrumentationSnapshot = RendererInfo & {
  emaMs: number;
  fps: number;
  withinBudget: boolean;
  backend: 'webgl2' | 'webgpu';
};

export type Instrumentation = {
  observeFrame(frameMs: number, nowMs: number): void;
  observeRendererInfo(info: RendererInfo): void;
  emaMs(): number;
  fps(): number;
  withinBudget(): boolean;
  snapshot(): InstrumentationSnapshot;
};

const EMA_FRAMES = 60;

export function createInstrumentation(): Instrumentation {
  const alpha = 2 / (EMA_FRAMES + 1);
  let ema = 16; // start at 60fps assumption
  let info: RendererInfo = { drawCalls: 0, triangles: 0, textures: 0 };

  return {
    observeFrame(frameMs) {
      ema += (frameMs - ema) * alpha;
    },
    observeRendererInfo(next) {
      info = { ...next };
    },
    emaMs: () => ema,
    fps: () => 1000 / ema,
    withinBudget: () => ema <= FRAME_BUDGET_MS,
    snapshot: () => ({
      ...info,
      emaMs: ema,
      fps: 1000 / ema,
      withinBudget: ema <= FRAME_BUDGET_MS,
      backend: 'webgl2',
    }),
  };
}
