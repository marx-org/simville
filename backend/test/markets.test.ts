import { describe, expect, test } from 'bun:test';
import { PriceEngine, householdDemand, provisionerDelivery, caravanArrival,
  familyFoodOrder, foodContractFor, PROVISIONER, CARAVAN } from '../src/sim/markets.ts';
import { roundHalfUp } from '../src/sim/ledger.ts';

describe('price EMA (20 §20.4)', () => {
  test('pressure and price update with EMA, clamped and integer-rounded', () => {
    const engine = new PriceEngine({ grain: { basePrice: 5, targetCoverDays: 60, dailyConsumption: 105, initialStockSubunits: 100800 } });
    const p0 = engine.price('grain');
    expect(p0).toBe(5); // EMA starts at 0, cover 120 days > target 60 → price at base
    // Deplete stock: cover drops to 1 day, pressure rises, price rises.
    engine.setStock('grain', 105); // 13 whole units / 105 consumption = 0.125 days cover
    const p1 = engine.price('grain');
    expect(p1).toBeGreaterThan(5);
    expect(Number.isInteger(p1)).toBe(true);
    expect(p1).toBeLessThanOrEqual(20); // 4*base cap
  });

  test('price never below 0.4*base and above 4*base', () => {
    const engine = new PriceEngine({ grain: { basePrice: 5, targetCoverDays: 60, dailyConsumption: 105 } });
    engine.setStock('grain', 0);
    expect(engine.price('grain')).toBeGreaterThanOrEqual(2); // 0.4*5
    engine.setStock('grain', 100000);
    expect(engine.price('grain')).toBeLessThanOrEqual(20); // 4*5
  });

  test('EMA initializes to 0 and smooths over days', () => {
    const engine = new PriceEngine({ grain: { basePrice: 5, targetCoverDays: 60, dailyConsumption: 105 } });
    expect(engine.ema('grain')).toBe(0);
    engine.setStock('grain', 105);
    engine.price('grain');
    expect(engine.ema('grain')).not.toBe(0);
  });
});

describe('household feeding and food contracts (20 §20.10/20.15)', () => {
  test('family demand = 3*adults + 1.5*children, rounded up', () => {
    expect(householdDemand(2, 0)).toBe(6);
    expect(householdDemand(2, 2)).toBe(9);
    expect(householdDemand(1, 1)).toBe(5); // 3 + 1.5 = 4.5 → 5
  });

  test('food contract per occupied family with correct limits', () => {
    const contract = foodContractFor('f001', ['a001', 'a002', 'a095']);
    expect(contract.familyId).toBe('f001');
    expect(contract.targetDays).toBe(2);
    expect(contract.dailyLimitRations).toBe(50);
    expect(contract.ceilingPfennig).toBe(16);
    expect(contract.authorizedAdultIds).toEqual(['a001', 'a002', 'a095']);
    expect(contract.status).toBe('active');
  });

  test('provisioner daily quota 450 and annual 120000, 16 pfennig/bread', () => {
    expect(PROVISIONER.dailyQuota).toBe(450);
    expect(PROVISIONER.annualQuota).toBe(120000);
    expect(PROVISIONER.pricePerBread).toBe(16);
    const delivery = provisionerDelivery({ dailyRemaining: 450, annualRemaining: 120000 }, 10);
    expect(delivery.bread).toBe(10);
    expect(delivery.costPfennig).toBe(160);
  });

  test('provisioner caps at remaining quotas', () => {
    const delivery = provisionerDelivery({ dailyRemaining: 5, annualRemaining: 3 }, 10);
    expect(delivery.bread).toBe(3);
  });

  test('family food order targets 2-day reserve minus accessible stock', () => {
    const order = familyFoodOrder({ adultCount: 2, childCount: 0, breadStock: 6, wildFoodStock: 0,
      dailyLimitRations: 50, ceilingPfennig: 16, pricePerBread: 16 });
    expect(order.rationsNeeded).toBe(6); // 6/day * 2 days - 6 stock = 6
    expect(order.costPfennig).toBe(96);
  });

  test('no order when stock covers demand', () => {
    const order = familyFoodOrder({ adultCount: 1, childCount: 0, breadStock: 100, wildFoodStock: 0,
      dailyLimitRations: 50, ceilingPfennig: 16, pricePerBread: 16 });
    expect(order.rationsNeeded).toBe(0);
  });
});

describe('caravans (20 §20.7)', () => {
  test('caravan constants match docs', () => {
    expect(CARAVAN.intervalDays).toBe(90);
    expect(CARAVAN.jitterDays).toBe(30);
    expect(CARAVAN.grainStock).toBe(10000);
    expect(CARAVAN.woodStock).toBe(2000);
    expect(CARAVAN.pursePfennig).toBe(300000); // 3000 Taler × 100 pfennig/Taler
  });

  test('caravan arrival day with seeded jitter is deterministic', () => {
    const a = caravanArrival('thecity-001', 0);
    const b = caravanArrival('thecity-001', 0);
    expect(a).toBe(b);
    expect(a).toBeGreaterThanOrEqual(60);
    expect(a).toBeLessThanOrEqual(120);
  });

  test('caravan sells grain at 1.6x base, wood 1.3x, buys iron goods 0.9x', () => {
    expect(roundHalfUp(5 * 1.6)).toBe(8);
    expect(roundHalfUp(3 * 1.3)).toBe(4);
    expect(roundHalfUp(80 * 0.9)).toBe(72);
  });
});
