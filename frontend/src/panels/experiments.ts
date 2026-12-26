/**
 * 14 §14.1 P6 experimentation UI: side-by-side run comparison and pack
 * cards. Pure view model; the backend ops/experiments.ts owns replay.
 */

export type RunResultLike = {
  seed: string;
  ticksCompleted: number;
  finalPopulation: number;
  digest: string;
  errors: number;
  invariantViolations: number;
  pack: string | null;
};

export type ComparisonRow = { field: string; a: string; b: string; diverged: boolean };

export type ComparisonView = {
  rows: ComparisonRow[];
  sameSeed: boolean;
  identical: boolean;
  divergences: string[];
};

const FIELDS: { field: string; get: (r: RunResultLike) => string | number }[] = [
  { field: 'seed', get: (r) => r.seed },
  { field: 'pack', get: (r) => r.pack ?? '—' },
  { field: 'ticksCompleted', get: (r) => r.ticksCompleted },
  { field: 'finalPopulation', get: (r) => r.finalPopulation },
  { field: 'digest', get: (r) => r.digest },
  { field: 'errors', get: (r) => r.errors },
  { field: 'invariantViolations', get: (r) => r.invariantViolations },
];

/** Side-by-side rows with divergence flags (operators compare two arms). */
export function buildComparisonView(a: RunResultLike, b: RunResultLike): ComparisonView {
  const rows: ComparisonRow[] = FIELDS.map(({ field, get }) => {
    const av = String(get(a));
    const bv = String(get(b));
    return { field, a: av, b: bv, diverged: av !== bv };
  });
  const divergences = rows.filter((r) => r.diverged).map((r) => r.field);
  return {
    rows,
    sameSeed: a.seed === b.seed,
    identical: divergences.length === 0,
    divergences,
  };
}

export type PackCard = {
  id: string;
  tension: string;
  levers: string[];
  defaults: Record<string, number>;
};

/** Pack cards for the experiment launcher (14 §14.4 tensions). */
export function buildPackCards(packs: readonly PackCard[]): PackCard[] {
  return packs.map((p) => ({ ...p, levers: [...p.levers] }));
}
