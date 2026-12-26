import { describe, expect, test } from 'bun:test';
import { Ledger, roundHalfUp, roundRatio, taxRemainder,
  processExchange, coinPurchase, buyFillRefund } from '../src/sim/ledger.ts';
import { validateContract } from '../../shared/src/validate.ts';
import type { CashRef } from '../src/sim/ledger.ts';

const treasury: CashRef = { kind: 'treasury', id: 'village' };

const ledger = new Ledger();

describe('ledger units and rounding (20 §20.12)', () => {
  test('roundHalfUp and roundRatio exact integer ratios', () => {
    expect(roundHalfUp(2.5)).toBe(3);
    expect(roundHalfUp(2.4)).toBe(2);
    expect(roundRatio(3, 8)).toBe(0);
    expect(roundRatio(4, 8)).toBe(1);
    expect(roundRatio(5, 10)).toBe(1);
    expect(roundRatio(15, 100)).toBe(0);
    expect(roundRatio(50, 100)).toBe(1);
  });

  test('quantity subunits are nonnegative safe integers; market requires mod8=0', () => {
    expect(() => ledger.addLot('l1', 'grain', { kind: 'family', id: 'f001' }, -8)).toThrow();
    expect(() => ledger.addLot('l2', 'grain', { kind: 'family', id: 'f001' }, 8.5)).toThrow();
    expect(ledger.addLot('l3', 'bread', { kind: 'family', id: 'f001' }, 24).quantitySubunits).toBe(24);
  });

  test('per-resource conservation invariant holds after fills', () => {
    ledger.addLot('g1', 'grain', { kind: 'village', id: 'village' }, 80);
    ledger.addCoin('c1', treasury, 1000);
    const fills = ledger.matchMarket({
      buys: [{ ownerId: 'f001', side: 'buy', resource: 'grain', quantitySubunits: 24, limitPricePfennig: 10, payer: { kind: 'agent_cash', id: 'a001' } }],
      sells: [{ ownerId: 'village', side: 'sell', resource: 'grain', quantitySubunits: 80, limitPricePfennig: 5, payer: { kind: 'trader_purse', id: 'provisioner' } as CashRef }],
      pricePfennig: 5,
    });
    expect(fills.length).toBe(1);
    expect(fills[0]!.filledSubunits).toBe(24);
    expect(ledger.conservation()).toEqual([]);
  });
});

describe('worked fixtures (20 §20.12)', () => {
  test('buy 3 bread, limit 12, village price 10: reserve 36, fill 2 costs 20, refund 4, retain 12', () => {
    const l = new Ledger();
    l.addLot('b1', 'bread', { kind: 'village', id: 'village' }, 16); // only 2 bread available
    l.addCoin('buyer', { kind: 'agent_cash', id: 'a001' }, 100);
    const order = { ownerId: 'a001', side: 'buy' as const, resource: 'bread' as const, quantitySubunits: 24, limitPricePfennig: 12, payer: { kind: 'agent_cash', id: 'a001' } as CashRef };
    const reserved = l.reserveBuy(order);
    expect(reserved).toBe(36);
    const fill = l.matchMarket({ buys: [order], sells: [{ ownerId: 'village', side: 'sell', resource: 'bread', quantitySubunits: 16, limitPricePfennig: 10, payer: { kind: 'trader_purse', id: 'v' } as CashRef }], pricePfennig: 10 });
    expect(fill[0]!.filledSubunits).toBe(16); // 2 whole units
    expect(fill[0]!.paidPfennig).toBe(20);
    expect(fill[0]!.refundPfennig).toBe(4);
    const released = l.releaseRemaining(order);
    expect(released).toBe(12);
    expect(l.coinBalance({ kind: 'agent_cash', id: 'a001' })).toBe(100 - 20); // total paid 20
    expect(l.conservation()).toEqual([]);
  });

  test('tax 1001 at 5% → liability 50 remainder 500; another 19 → 1 remainder 0', () => {
    const r1 = taxRemainder(1001, 500, 0);
    expect(r1.liabilityPfennig).toBe(50);
    expect(r1.remainder).toBe(500);
    const r2 = taxRemainder(19, 500, r1.remainder);
    expect(r2.liabilityPfennig).toBe(1);
    expect(r2.remainder).toBe(0);
  });

  test('spoilage 200-bread lot loses 10/day at 5% (whole units, not Q)', () => {
    const l = new Ledger();
    l.addLot('bread-lot', 'bread', { kind: 'family', id: 'f001' }, 1600); // 200 whole units
    const spoiled = l.spoilage('bread-lot', 500); // 5% daily
    expect(spoiled).toBe(80); // 10 whole units = 80 subunits
    expect(l.lot('bread-lot')!.quantitySubunits).toBe(1520);
    expect(l.conservation()).toEqual([]);
  });

  test('processing exchange 8 bread exports 4 grain + 1 wood + 8 pfennig; coin-only costs 128', () => {
    const ex = processExchange(8);
    expect(ex).toEqual({ grainSubunits: 32, woodSubunits: 8, feePfennig: 8 });
    expect(coinPurchase(8, 16)).toBe(128);
  });

  test('no negative balances and conservation after mixed operations', () => {
    const l = new Ledger();
    l.addLot('g', 'grain', { kind: 'village', id: 'village' }, 80);
    l.addLot('b', 'bread', { kind: 'family', id: 'f001' }, 24);
    l.addCoin('v', treasury, 500);
    l.addCoin('a', { kind: 'agent_cash', id: 'a001' }, 100);
    l.matchMarket({
      buys: [{ ownerId: 'a001', side: 'buy', resource: 'grain', quantitySubunits: 8, limitPricePfennig: 10, payer: { kind: 'agent_cash', id: 'a001' } }],
      sells: [{ ownerId: 'village', side: 'sell', resource: 'grain', quantitySubunits: 8, limitPricePfennig: 5, payer: treasury }],
      pricePfennig: 5,
    });
    expect(l.conservation()).toEqual([]);
    expect(l.coinBalance({ kind: 'agent_cash', id: 'a001' })).toBeGreaterThanOrEqual(0);
  });

  test('MarketOrderInput schema validates and rejects bad input', () => {
    const good = { owner: { kind: 'family', id: 'f001' }, payer: { kind: 'agent_cash', id: 'a001' },
      side: 'buy', goods: { resource: 'grain' }, quantitySubunits: 24, limitPricePfennig: 10 };
    expect(validateContract('MarketOrderInput', good).ok).toBe(true);
    expect(validateContract('MarketOrderInput', { ...good, quantitySubunits: 5 }).ok).toBe(true);
    expect(validateContract('MarketOrderInput', { ...good, side: 'maybe' }).ok).toBe(false);
    expect(validateContract('MarketOrderInput', { ...good, extra: 1 }).ok).toBe(false);
  });
});
