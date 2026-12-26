/**
 * 17 §17.4/17.10 asset pipeline: FLUX-generated tileable textures and Draco/
 * KTX2-compressed models are build-time artifacts committed under
 * frontend/public/. The runtime never downloads from a CDN — no egress,
 * no runtime FLUX, pinned local files only.
 */

export const COMMITTED_ASSET_ROOT = 'frontend/public/';

export type AssetEntry = {
  path: string;
  license: string;
  provenance?: string; // e.g. quaternius.com for CC0 packs
};

/** Build-time assets live under the committed root; URLs never do. */
export function isBuildTimeAsset(path: string): boolean {
  if (path.includes('://')) return false;
  return path.startsWith(COMMITTED_ASSET_ROOT);
}

/** Rejects any manifest entry that would fetch at runtime. */
export function assertNoRuntimeDownloads(entries: readonly AssetEntry[]): void {
  for (const entry of entries) {
    if (!isBuildTimeAsset(entry.path)) {
      throw new Error(`RUNTIME_DOWNLOAD_FORBIDDEN: ${entry.path}`);
    }
  }
}

/** Texture pipeline stages — all offline (17 §17.4 rule 4). */
export const TEXTURE_PIPELINE = {
  flux: 'build-time only, never during simulation',
  ktx2: 'build-time compression (toktx/basisu), runtime transcode only',
  draco: 'build-time geometry compression',
} as const;
