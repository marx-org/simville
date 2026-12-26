/**
 * 17 §17.5 portability: v1 baseline is classic WebGL2. WebGPU stays opt-in
 * behind a flag and only when WebGPU is available AND parity tests pass —
 * the optional path is disabled until verified.
 */

export type RendererBackend = 'webgl2' | 'webgpu';

export type RendererFlags = {
  /** ?gpu=1 / setting. */
  webgpu: boolean;
  /** navigator.gpu present. */
  webgpuAvailable: boolean;
  /** Parity tests passed on the named baseline. */
  parityVerified: boolean;
};

export function pickRenderer(flags: RendererFlags): RendererBackend {
  if (flags.webgpu && flags.webgpuAvailable && flags.parityVerified) return 'webgpu';
  return 'webgl2';
}
