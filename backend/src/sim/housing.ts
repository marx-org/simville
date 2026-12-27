import '../../../shared/contracts/index.ts';

/** 06 §6.2 housing rules; backend-authoritative, rules-only fallback. */
export type HouseLevel = 1 | 2 | 3;
export type HouseTier = 1 | 2 | 3 | 4;
export type Paint = 'timber' | 'ochre' | 'lime' | 'red';

/** Stored House omits capacity: derive 4 + 2 * (level − 1). */
export function capacityForLevel(level: HouseLevel): number {
  return 4 + 2 * (level - 1);
}

/** Wealth tier thresholds: 0 / 1000 / 5000 / 20000 pfennig. */
export function tierForWealth(wealthPfennig: number): HouseTier {
  if (!Number.isFinite(wealthPfennig) || wealthPfennig < 0) {
    throw new Error('HOUSING: wealth must be finite and non-negative');
  }
  if (wealthPfennig >= 20000) return 4;
  if (wealthPfennig >= 5000) return 3;
  if (wealthPfennig >= 1000) return 2;
  return 1;
}

type RepairResult =
  | { ok: true; nails: number; wood: number; decay: number }
  | { ok: false; code: string };

/** Basic repair: 2 nails + 2 wood; decay −.15; adult resident required. */
export function repairHouse(input: {
  nails: number; wood: number; decay: number; adultResident: boolean;
}): RepairResult {
  if (!input.adultResident) return { ok: false, code: 'ADULT_RESIDENT_REQUIRED' };
  if (input.nails < 2 || input.wood < 2) return { ok: false, code: 'INSUFFICIENT_STOCK' };
  return {
    ok: true,
    nails: input.nails - 2,
    wood: input.wood - 2,
    decay: Math.max(0, input.decay - 0.15),
  };
}

type RepaintResult =
  | { ok: true; nails: number; wood: number; coinPfennig: number; paint: Paint }
  | { ok: false; code: string };

/** Repaint: 2 nails + 1 wood + 200 pfennig paid to a consenting contractor. */
export function repaintHouse(input: {
  nails: number; wood: number; coinPfennig: number;
  contractorConsent: boolean; paint: Paint;
}): RepaintResult {
  if (!input.contractorConsent) return { ok: false, code: 'CONTRACTOR_CONSENT_REQUIRED' };
  if (input.nails < 2 || input.wood < 1 || input.coinPfennig < 200) {
    return { ok: false, code: 'INSUFFICIENT_STOCK_OR_COIN' };
  }
  return {
    ok: true,
    nails: input.nails - 2,
    wood: input.wood - 1,
    coinPfennig: input.coinPfennig - 200,
    paint: input.paint,
  };
}

type ExtendResult =
  | { ok: true; nails: number; wood: number; coinPfennig: number; level: HouseLevel; capacity: number }
  | { ok: false; code: string };

/** Extension: 20 nails + 40 wood + 1000 pfennig; level + 1 up to 3; geometry must stay valid. */
export function extendHouse(input: {
  nails: number; wood: number; coinPfennig: number;
  level: HouseLevel; geometryValid: boolean;
}): ExtendResult {
  if (!input.geometryValid) return { ok: false, code: 'GEOMETRY_INVALID' };
  if (input.level >= 3) return { ok: false, code: 'LEVEL_CAP' };
  if (input.nails < 20 || input.wood < 40 || input.coinPfennig < 1000) {
    return { ok: false, code: 'INSUFFICIENT_STOCK_OR_COIN' };
  }
  const level = (input.level + 1) as HouseLevel;
  return {
    ok: true,
    nails: input.nails - 20,
    wood: input.wood - 40,
    coinPfennig: input.coinPfennig - 1000,
    level,
    capacity: capacityForLevel(level),
  };
}
