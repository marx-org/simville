import { isAbsolute, relative, resolve } from 'node:path';

/** #53 tools must operate on copied data only, never live world state. */
export const LIVE_DATA_ROOTS: readonly string[] = ['/data', '/data/thecity', resolve(process.cwd(), 'data')];

function isWithin(path: string, root: string): boolean {
  const rel = relative(resolve(root), resolve(path));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

/** Reject live data roots and anything inside them. */
export function assertToolCopyRoot(root: string): string {
  const resolved = resolve(root);
  for (const live of LIVE_DATA_ROOTS) {
    if (isWithin(resolved, live)) throw new Error(`TOOL_LIVE_DATA_REJECTED: ${resolved}`);
  }
  return resolved;
}

/** Resolve a candidate path only when it stays inside an approved copy root. */
export function assertInsideCopyRoot(candidate: string, root: string): string {
  const resolvedRoot = assertToolCopyRoot(root);
  const resolvedCandidate = resolve(candidate);
  const rel = relative(resolvedRoot, resolvedCandidate);
  if (rel.startsWith('..') || isAbsolute(rel)) {
    throw new Error(`TOOL_PATH_ESCAPE: ${resolvedCandidate}`);
  }
  return resolvedCandidate;
}
