import { describe, expect, test } from 'bun:test';
import { createChronicleWatch } from '../src/sim/chronicle-facts.ts';
import { TICKS_PER_DAY, TICKS_PER_YEAR } from '../src/sim/clock.ts';

describe('chronicle facts (live chronicle channel, #47)', () => {
  const alive = (...ids: string[]) => new Map(ids.map((id) => [id, id.toUpperCase()]));

  test('emits nothing while the world state is unchanged', () => {
    const w = createChronicleWatch(0);
    const a = alive('a1', 'a2');
    expect(w.watch(0, a)).toEqual([]);
    expect(w.watch(0, a)).toEqual([]); // idempotent: same state, no duplicates
  });

  test('season turns emit a note at each season boundary', () => {
    const w = createChronicleWatch(0);
    const a = alive('a1');
    w.watch(0, a);
    const facts = w.watch(TICKS_PER_DAY * 90, a); // spring → summer
    expect(facts.length).toBe(1);
    expect(facts[0]!.kind).toBe('note');
    expect(facts[0]!.prose).toContain('Summer');
    expect(facts[0]!.year).toBe(1);
    expect(facts[0]!.day).toBe(91);
    // No repeat for the same season later in the same window.
    expect(w.watch(TICKS_PER_DAY * 91, a)).toEqual([]);
  });

  test('year rollover emits a new-year note', () => {
    const w = createChronicleWatch(0);
    const a = alive('a1');
    w.watch(TICKS_PER_YEAR - TICKS_PER_DAY, a);
    const facts = w.watch(TICKS_PER_YEAR, a); // year 2, day 1, winter→spring
    const kinds = facts.map((f) => f.kind);
    expect(facts.some((f) => f.prose.includes('Year 2'))).toBe(true);
    expect(kinds).toContain('note');
  });

  test('deaths emit one death entry per agent, named (names map covers the dead)', () => {
    const w = createChronicleWatch(0);
    const names = new Map([['a1', 'A1'], ['a2', 'A2'], ['a3', 'A3']]);
    w.watch(0, alive('a1', 'a2', 'a3'), names);
    const facts = w.watch(10, alive('a1', 'a3'), names); // a2 died
    expect(facts.length).toBe(1);
    expect(facts[0]!.kind).toBe('death');
    expect(facts[0]!.prose).toContain('A2');
    expect(facts[0]!.agentIds).toEqual(['a2']);
    // Re-watching with the same population emits nothing more.
    expect(w.watch(11, alive('a1', 'a3'), names)).toEqual([]);
  });

  test('births (new alive ids) emit an arrival entry', () => {
    const w = createChronicleWatch(0);
    w.watch(0, alive('a1'));
    const facts = w.watch(5, alive('a1', 'b1'));
    expect(facts.length).toBe(1);
    expect(facts[0]!.kind).toBe('arrival');
    expect(facts[0]!.prose).toContain('B1');
  });

  test('fact ids are deterministic and unique', () => {
    const w = createChronicleWatch(0);
    w.watch(0, alive('a1'));
    const f1 = w.watch(TICKS_PER_DAY * 90, alive('a1'));
    const f2 = w.watch(TICKS_PER_DAY * 180, alive('a1'));
    expect(f1[0]!.id).not.toBe(f2[0]!.id);
    for (const f of [...f1, ...f2]) expect(f.id).toMatch(/^chron-/);
  });
});
