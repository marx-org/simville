import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * 11 §11.1 deployment profiles: hardware-dependent overlays on the
 * hardware-neutral models.json, selected with PROFILE=<name>. The same code
 * and registry format run on mac-dev, gpu-box and k8s; only the profile
 * changes. Profiles live in config/profiles/<name>.json.
 */

export const PROFILES = ['mac-dev', 'gpu-box', 'k8s'] as const;
export type ProfileName = (typeof PROFILES)[number];

export type DeploymentProfile = {
  name: ProfileName;
  dataDir: string;
  maxSpeed: number;
  db: { backend: 'sqlite' | 'postgres'; url?: string };
  /** Opt-in parity target (mac-dev: Compose PostgreSQL for schema/DB parity tests). */
  parity?: { db: { backend: 'postgres'; url?: string } };
  modelsConfig: string;
  limitsOverride?: Record<string, { maxConcurrency?: number }>;
  endpointAllowlist: string[];
  /** macOS Docker has no Metal passthrough: LLM servers run remotely/native, never in Compose. */
  llmContainers: boolean;
};

const PROFILES_DIR = resolve(import.meta.dir, '../../../config/profiles');

export function validateProfile(profile: unknown): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  const p = profile as Partial<DeploymentProfile> | null;
  if (!p || typeof p !== 'object') return { ok: false, errors: ['PROFILE_NOT_OBJECT'] };
  if (!PROFILES.includes(p.name as ProfileName)) errors.push('PROFILE_NAME_UNKNOWN');
  if (typeof p.dataDir !== 'string' || p.dataDir.length === 0) errors.push('DATA_DIR_REQUIRED');
  if (typeof p.maxSpeed !== 'number' || p.maxSpeed < 1 || p.maxSpeed > 600) errors.push('MAX_SPEED_OUT_OF_RANGE');
  if (p.db?.backend !== 'sqlite' && p.db?.backend !== 'postgres') errors.push('DB_BACKEND_INVALID');
  if (typeof p.modelsConfig !== 'string' || p.modelsConfig.length === 0) errors.push('MODELS_CONFIG_REQUIRED');
  if (!Array.isArray(p.endpointAllowlist)) errors.push('ALLOWLIST_REQUIRED');
  return { ok: errors.length === 0, errors };
}

export function loadProfile(name: string): DeploymentProfile {
  if (!PROFILES.includes(name as ProfileName)) {
    throw new Error(`PROFILE_UNKNOWN: ${name}`);
  }
  const path = resolve(PROFILES_DIR, `${name}.json`);
  if (!existsSync(path)) throw new Error(`PROFILE_MISSING: ${path}`);
  const parsed = JSON.parse(readFileSync(path, 'utf8')) as DeploymentProfile;
  const validation = validateProfile(parsed);
  if (!validation.ok) {
    throw new Error(`PROFILE_INVALID: ${validation.errors.join(', ')}`);
  }
  return parsed;
}
