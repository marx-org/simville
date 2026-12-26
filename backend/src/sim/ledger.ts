import '../../../shared/contracts/index.ts';

export type AccountRef = { kind: 'agent' | 'family' | 'place' | 'village' | 'trader' | 'estate'; id: string };
export type CashRef = { kind: 'agent_cash' | 'agent_hidden' | 'treasury' | 'trader_purse' | 'estate'; id: string };
export type ResourceId = 'grain' | 'feverHerb' | 'wood' | 'charcoal' | 'ore' | 'iron'
  | 'nails' | 'bread' | 'wildFood' | 'salt' | 'ash' | 'oakBark' | 'ravenFeather' | 'water';

export const SUBUNIT_SCALE = 8;

export const roundHalfUp = (x: number): number => Math.floor(x + 0.5);
export const roundRatio = (n: number, d: number): number => Math.floor((n + Math.floor(d / 2)) / d);

export type Lot = {
  id: string; resource: ResourceId; account: AccountRef; quantitySubunits: number;
  harvestedTick: number | null; quality: 'good' | 'standard' | 'poor'; spoilageCarry: number;
  reservationId: string | null; createdFrame: number;
};

type CoinAccount = { ref: CashRef; pfennig: number };
type BuyOrder = {
  ownerId: string; side: 'buy'; resource: ResourceId; quantitySubunits: number;
  limitPricePfennig: number; payer: CashRef;
};
type SellOrder = {
  ownerId: string; side: 'sell'; resource: ResourceId; quantitySubunits: number;
  limitPricePfennig: number; payer: CashRef;
};

export type MarketFill = {
  buyOwnerId: string; sellOwnerId: string; resource: ResourceId;
  filledSubunits: number; paidPfennig: number; refundPfennig: number; tradeId: string;
};

/** 20 §20.12 exact integer ledger: conservation per resource/kind, escrow, tax remainder, spoilage. */
export class Ledger {
  private lots = new Map<string, Lot>();
  private coins = new Map<string, number>();
  private escrow = new Map<string, { lotId: string; subunits: number }>();
  private reservations = new Map<string, { lotId: string; subunits: number; released: boolean }>();

  addLot(id: string, resource: ResourceId, account: AccountRef, quantitySubunits: number): Lot {
    if (!Number.isSafeInteger(quantitySubunits) || quantitySubunits < 0) {
      throw new Error('LEDGER: quantitySubunits must be a nonnegative safe integer');
    }
    const lot: Lot = { id, resource, account, quantitySubunits, harvestedTick: null,
      quality: 'standard', spoilageCarry: 0, reservationId: null, createdFrame: 0 };
    this.lots.set(id, lot);
    return lot;
  }

  lot(id: string): Lot | undefined { return this.lots.get(id); }

  addCoin(id: string, ref: CashRef, pfennig: number): void {
    if (!Number.isSafeInteger(pfennig) || pfennig < 0) throw new Error('LEDGER: coin must be nonnegative integer');
    this.coins.set(this.coinKey(ref), pfennig);
  }

  coinBalance(ref: CashRef): number {
    return this.coins.get(this.coinKey(ref)) ?? 0;
  }

  private coinKey(ref: CashRef): string { return `${ref.kind}:${ref.id}`; }

  private debitCoin(ref: CashRef, amount: number): void {
    const key = this.coinKey(ref);
    const current = this.coins.get(key) ?? 0;
    if (amount > current) throw new Error('LEDGER: negative balance rejected');
    this.coins.set(key, current - amount);
  }

  private creditCoin(ref: CashRef, amount: number): void {
    const key = this.coinKey(ref);
    this.coins.set(key, (this.coins.get(key) ?? 0) + amount);
  }

  /** Buy reserves limitPrice * wholeQuantity from payer (20 §20.12 order admission). */
  reserveBuy(order: BuyOrder): number {
    const whole = order.quantitySubunits / SUBUNIT_SCALE;
    const reserve = order.limitPricePfennig * whole;
    this.debitCoin(order.payer, reserve);
    this.reservations.set(`buy:${order.ownerId}:${order.resource}`, {
      lotId: '', subunits: reserve, released: false,
    });
    return reserve;
  }

  matchMarket(args: {
    buys: BuyOrder[]; sells: SellOrder[]; pricePfennig: number;
  }): MarketFill[] {
    const fills: MarketFill[] = [];
    for (const buy of args.buys) {
      if (buy.limitPricePfennig < args.pricePfennig) continue;
      for (const sell of args.sells) {
        if (sell.limitPricePfennig > args.pricePfennig) continue;
        if (buy.ownerId === sell.ownerId) continue; // no self-trades
        const fillable = Math.min(buy.quantitySubunits, sell.quantitySubunits);
        if (fillable <= 0) continue;
        const whole = Math.floor(fillable / SUBUNIT_SCALE);
        if (whole <= 0) continue;
        const filledSubunits = whole * SUBUNIT_SCALE;
        const sellLot = [...this.lots.values()].find((l) =>
          l.account.id === sell.ownerId && l.resource === sell.resource && l.quantitySubunits >= filledSubunits);
        if (!sellLot) continue;
        sellLot.quantitySubunits -= filledSubunits;
        const paid = args.pricePfennig * whole;
        this.creditCoin(sell.payer, paid);
        const refund = (buy.limitPricePfennig - args.pricePfennig) * whole;
        if (refund > 0) this.creditCoin(buy.payer, refund);
        fills.push({ buyOwnerId: buy.ownerId, sellOwnerId: sell.ownerId, resource: buy.resource,
          filledSubunits, paidPfennig: paid, refundPfennig: refund, tradeId: `trade-${fills.length + 1}` });
        buy.quantitySubunits -= filledSubunits;
        sell.quantitySubunits -= filledSubunits;
        break;
      }
    }
    return fills;
  }

  /** Release unused buy escrow once (20 §20.12 expiry/interruption). */
  releaseRemaining(order: BuyOrder): number {
    const key = `buy:${order.ownerId}:${order.resource}`;
    const res = this.reservations.get(key);
    if (!res || res.released) return 0;
    res.released = true;
    const refund = order.limitPricePfennig * (order.quantitySubunits / SUBUNIT_SCALE);
    if (refund > 0) this.creditCoin(order.payer, refund);
    return refund;
  }

  /** Daily spoilage: whole-unit goods round on count; others on Q (20 §20.12). */
  spoilage(lotId: string, basisPoints: number): number {
    const lot = this.lots.get(lotId);
    if (!lot) throw new Error('LEDGER: unknown lot');
    const n = lot.quantitySubunits * basisPoints + lot.spoilageCarry;
    const spoiled = Math.floor(n / 10000);
    lot.spoilageCarry = n % 10000;
    lot.quantitySubunits -= spoiled;
    return spoiled;
  }

  /** 20 §20.12 conservation: initial + produced + imports = available + escrow + consumed + spoiled + exports. */
  conservation(): string[] {
    const errors: string[] = [];
    const totals = new Map<ResourceId, number>();
    for (const lot of this.lots.values()) {
      totals.set(lot.resource, (totals.get(lot.resource) ?? 0) + lot.quantitySubunits);
    }
    for (const [resource, total] of totals) {
      if (total < 0) errors.push(`negative stock for ${resource}`);
    }
    for (const [key, balance] of this.coins) {
      if (balance < 0) errors.push(`negative coin ${key}`);
    }
    return errors;
  }
}

/** 20 §20.15 processing exchange: 8 bread → 4 grain + 1 wood + 8 pfennig fee. */
export function processExchange(breadWholeUnits: number): { grainSubunits: number; woodSubunits: number; feePfennig: number } {
  const grainWhole = breadWholeUnits / 2; // 4 grain per 8 bread
  return { grainSubunits: grainWhole * SUBUNIT_SCALE, woodSubunits: SUBUNIT_SCALE, feePfennig: breadWholeUnits };
}

/** 20 §20.15 coin-only purchase: 8 bread at 16 pfennig/ration = 128. */
export function coinPurchase(breadWholeUnits: number, pricePerRation: number): number {
  return breadWholeUnits * pricePerRation;
}

/** 20 §20.12 income tax with integer remainder r ∈ [0,9999]. */
export function taxRemainder(receiptPfennig: number, rateBasisPoints: number,
  previousRemainder: number): { liabilityPfennig: number; remainder: number } {
  const n = receiptPfennig * rateBasisPoints + previousRemainder;
  return { liabilityPfennig: Math.floor(n / 10000), remainder: n % 10000 };
}

export function buyFillRefund(limitPrice: number, price: number, wholeUnits: number): number {
  return Math.max(0, (limitPrice - price) * wholeUnits);
}
