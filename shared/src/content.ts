import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { canonicalJson } from './determinism/hash.ts';
import { assertValidContract, validateContract } from './validate.ts';

export const DEFAULT_CONTENT_DIR = resolve(import.meta.dir, '../content');

export type ContentErrorCode = 'CONTENT_MISSING' | 'CONTENT_MISMATCH' | 'CONTENT_EXTRA' | 'CONTENT_INVALID';

export class ContentError extends Error {
  readonly code: ContentErrorCode;
  constructor(code: ContentErrorCode, message: string) {
    super(`${code}: ${message}`);
    this.name = 'ContentError';
    this.code = code;
  }
}

export type ContentManifest = { version: 1; contentVersion: string; digests: Record<string, string> };
export type ContentBundle = {
  contentVersion: string;
  digests: Record<string, string>;
  files: Record<string, unknown>;
};

/** 03 §3.14 / 18 §18.5: verify every pinned file digest and the sorted filename→digest manifest hash. */
export function loadContentBundle(dir: string = DEFAULT_CONTENT_DIR): ContentBundle {
  const manifestPath = join(dir, 'manifest.json');
  let manifest: ContentManifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as ContentManifest;
  } catch (err) {
    throw new ContentError('CONTENT_MISSING', `cannot read manifest.json (${String(err)})`);
  }
  if (manifest.version !== 1 || typeof manifest.contentVersion !== 'string' || !manifest.digests) {
    throw new ContentError('CONTENT_INVALID', 'invalid manifest shape');
  }
  const expected = Object.keys(manifest.digests).sort();
  const actual = readdirSync(dir).filter((f) => f !== 'manifest.json' && f.endsWith('.json')).sort();
  for (const file of expected) {
    if (!actual.includes(file)) throw new ContentError('CONTENT_MISSING', file);
  }
  for (const file of actual) {
    if (!manifest.digests[file]) throw new ContentError('CONTENT_EXTRA', file);
  }
  const computedDigests: Record<string, string> = {};
  const files: Record<string, unknown> = {};
  for (const file of expected) {
    const text = readFileSync(join(dir, file), 'utf8');
    const digest = createHash('sha256').update(text, 'utf8').digest('hex');
    if (digest !== manifest.digests[file]) throw new ContentError('CONTENT_MISMATCH', file);
    computedDigests[file] = digest;
    files[file] = JSON.parse(text) as unknown;
  }
  const version = createHash('sha256').update(canonicalJson(computedDigests), 'utf8').digest('hex');
  if (version !== manifest.contentVersion) throw new ContentError('CONTENT_MISMATCH', 'manifest contentVersion');
  return { contentVersion: version, digests: computedDigests, files };
}

/** Stamps contentVersion and releaseDigest onto a CoreState snapshot (18 §18.5 watermarks). */
export function stampCoreContent<T extends { contentVersion: string; effectiveRules: { releaseDigest: string } }>(
  core: T, contentVersion: string,
): T {
  return {
    ...core,
    contentVersion,
    effectiveRules: { ...core.effectiveRules, releaseDigest: contentVersion },
  };
}

export function assertCoreState(core: unknown): void {
  assertValidContract('CoreState', core);
}

/** Semantic checks against owning docs; returns errors (empty = exact). */
export function verifyContentSemantics(bundle: ContentBundle): string[] {
  const errors: string[] = [];
  const f = bundle.files;
  const check = (cond: unknown, message: string) => { if (!cond) errors.push(message); };

  const genesis = f['genesis-pack.json'] as Record<string, any>;
  const c = genesis.counts;
  check(c?.agents === 140 && c?.families === 50 && c?.homes === 60 && c?.plots === 48, 'genesis counts');
  check(c?.workers === 94 && c?.elders === 18 && c?.children === 28 && c?.adults === 112, 'genesis bands');
  check(c?.males === 70 && c?.females === 70, 'genesis gender split');
  check(genesis.coin?.totalPfennig === 2800000 && genesis.coin?.treasuryPfennig === 560000 &&
    genesis.coin?.personalPfennig === 2240000, 'genesis coin');
  const stocks = genesis.stockWholeUnits;
  check(stocks?.grain === 27540 && stocks?.bread === 840 && stocks?.wood === 16320 &&
    stocks?.charcoal === 120 && stocks?.ore === 240 && stocks?.iron === 40 && stocks?.nails === 200, 'genesis stock');
  check(genesis.names?.male?.length === 20 && genesis.names?.female?.length === 20 &&
    genesis.names?.surnames?.length === 20, 'genesis name pools');

  const layout = f['layout.json'] as Record<string, any>;
  check(validateContract('LayoutDef', layout).ok, 'layout contract');
  check(layout.places?.filter((p: any) => p.kind === 'house').length === 60, 'layout homes');
  check(layout.places?.filter((p: any) => p.kind === 'field').length === 48, 'layout plots');
  check(layout.places?.length === 124, 'layout total places');
  check(Object.keys(layout.stableDoorAnchors ?? {}).length === 12, 'layout stable door anchors');
  check(layout.gridMetres === 2 && layout.agentRadius === 0.28 && layout.clearance === 0.5 &&
    layout.river?.halfWidth === 3.6, 'layout geometry constants');

  const laws = f['hidden_laws.json'] as any[];
  check(Array.isArray(laws) && laws.length === 25, 'hidden laws count');
  check(laws?.map((l) => l.id).join(',') === Array.from({ length: 25 }, (_, i) => `L${String(i + 1).padStart(3, '0')}`).join(','), 'hidden law IDs');
  for (const law of laws ?? []) {
    check(validateContract('FactPredicate', law.when).ok, `law ${law.id} conditions`);
    check(validateContract('Outcome', law.effect.outcome).ok, `law ${law.id} outcome`);
  }
  check(laws?.some((l) => l.id === 'L001') && ['L004', 'L005', 'L012'].every((id) => laws.some((l) => l.id === id)), 'winter law rows');

  const vocab = f['vocabulary.json'] as Record<string, any>;
  check(Object.keys(vocab.factKinds ?? {}).length === 13, 'fact vocabulary kinds');
  check(Object.keys(vocab.outcomeKinds ?? {}).length === 12, 'outcome vocabulary kinds');

  const traditions = f['traditions.json'] as Record<string, any>;
  check(traditions.canonicalCount === 13 && traditions.ids?.length === 13 && traditions.sourceClaims?.length === 9,
    'traditions and source claims');

  const registry = f['model-registry.json'];
  check(validateContract('ModelRegistry', registry).ok, 'model registry contract');
  check(Object.keys((registry as any).slots).length === 4, 'model registry slots');

  const actions = f['action-catalog.json'] as Record<string, any>;
  const god = f['god-action-catalog.json'] as Record<string, any>;
  check(validateContract('ActionParamsMap', Object.fromEntries(Object.entries(actions.entries ?? {}).map(([k, v]: any) => [k, v.defaultParams]))).ok, 'action defaults');
  check(Object.keys(god).length === 34 && Object.values(god).filter((v: any) => !v.extension).length === 28 &&
    Object.values(god).filter((v: any) => v.extension).length === 6, 'God action split 28+6');

  const en = f['templates.en.json'] as Record<string, string>;
  const pl = f['templates.pl.json'] as Record<string, string>;
  check(JSON.stringify(Object.keys(en).sort()) === JSON.stringify(Object.keys(pl).sort()), 'en/pl template keys');

  const assets = f['asset-manifest.json'] as Record<string, any>;
  check(assets.entries?.length === 21, 'asset manifest required entries');

  const roles = f['roles.json'] as Record<string, any>;
  check(roles.roles?.length === 12, 'twelve-role map');
  let next = 1;
  for (const r of roles.roles ?? []) {
    check(r.workerRange?.[0] === next, `role ${r.id} range start`);
    next = (r.workerRange?.[1] ?? 0) + 1;
  }
  check(next === 95, 'role ranges cover a001..a094');

  return errors;
}

export const CONTENT_VERSION = loadContentBundle().contentVersion;
