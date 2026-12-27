import { describe, expect, test } from 'bun:test';
import { simTimeFromTick, tickFromSimTime, SEASON_DAYS, TICKS_PER_DAY, DAYS_PER_YEAR, TICKS_PER_YEAR,
  seasonOf, dayOfYearOf, yearOf, hourOf } from '../src/sim/clock.ts';
import { Scheduler, SPEEDS, MAX_SPEED, type SimEvent } from '../src/sim/scheduler.ts';

describe('calendar (18 §18.1)', () => {
  test('units and season boundaries', () => {
    expect(SEASON_DAYS).toBe(90);
    expect(TICKS_PER_DAY).toBe(24);
    expect(DAYS_PER_YEAR).toBe(360);
    expect(TICKS_PER_YEAR).toBe(8640);
    expect(seasonOf(1)).toBe('spring');
    expect(seasonOf(90)).toBe('spring');
    expect(seasonOf(91)).toBe('summer');
    expect(seasonOf(180)).toBe('summer');
    expect(seasonOf(181)).toBe('autumn');
    expect(seasonOf(270)).toBe('autumn');
    expect(seasonOf(271)).toBe('winter');
    expect(seasonOf(360)).toBe('winter');
    expect(dayOfYearOf(0)).toBe(1);
    expect(yearOf(0)).toBe(1);
    expect(yearOf(TICKS_PER_YEAR - 1)).toBe(1);
    expect(yearOf(TICKS_PER_YEAR)).toBe(2);
    expect(hourOf(0)).toBe(0);
    expect(hourOf(23)).toBe(23);
  });

  test('tick 0 → frame 1 hour 0 → checkpoint 1/hour 1', () => {
    const t0 = simTimeFromTick(0);
    expect(t0).toEqual({ tick: 0, step: 0, hour: 0, dayOfYear: 1, season: 'spring', year: 1 });
    expect(tickFromSimTime(t0)).toBe(0);
    const t1 = simTimeFromTick(1);
    expect(t1.hour).toBe(1); // checkpoint hour 1 after the first tick
    expect(t1.dayOfYear).toBe(1);
  });

  test('day 90/23 → summer boundary and day 360/23 → year rollover', () => {
    const day90hour23 = simTimeFromTick(89 * 24 + 23);
    expect(day90hour23.dayOfYear).toBe(90);
    expect(day90hour23.hour).toBe(23);
    const summer = simTimeFromTick(90 * 24);
    expect(summer.season).toBe('summer');
    expect(summer.dayOfYear).toBe(91);
    const yearEnd = simTimeFromTick(359 * 24 + 23);
    expect(yearEnd.dayOfYear).toBe(360);
    const newYear = simTimeFromTick(360 * 24);
    expect(newYear.year).toBe(2);
    expect(newYear.season).toBe('spring');
    expect(newYear.dayOfYear).toBe(1);
  });

  test('round-trip for many ticks', () => {
    for (const tick of [0, 1, 59, 60, 8639, 8640, 8641, 100000]) {
      expect(tickFromSimTime(simTimeFromTick(tick))).toBe(tick);
    }
  });
});

class FakeClock {
  now = 0;
  advance(ms: number): void { this.now += ms; }
}

describe('scheduler (18 §18.2–18.3)', () => {
  test('speed model and caps (#49 re-base: 6000 ms per tick at 1×)', () => {
    expect(SPEEDS).toEqual([1, 10, 60, 600]);
    expect(MAX_SPEED).toBe(600);
    const s600 = new Scheduler({ speed: 600, clock: new FakeClock(), maxSpeed: MAX_SPEED, onTick: () => {} });
    const s1 = new Scheduler({ speed: 1, clock: new FakeClock(), maxSpeed: MAX_SPEED, onTick: () => {} });
    expect(s600.tickIntervalMs()).toBe(10);  // 6000 / 600
    expect(s1.tickIntervalMs()).toBe(6000);  // 6000 / 1
  });

  test('tick interval 6000/speed and effective speed degrades honestly on overrun (#49)', () => {
    const clock = new FakeClock();
    const sched = new Scheduler({ speed: 600, clock, maxSpeed: MAX_SPEED,
      onTick: () => { clock.advance(150); } }); // rule pass overruns the tick interval
    sched.start();
    clock.advance(sched.tickIntervalMs());
    sched.runDue();
    expect(sched.effectiveSpeed()).toBeLessThan(600);
    expect(sched.effectiveSpeed()).toBeGreaterThan(0);
    sched.stop();
  });

  test('pause at minute 17 then resume runs no extra rule pass and cannot deadlock (#49)', () => {
    const clock = new FakeClock();
    let rulePasses = 0;
    const sched = new Scheduler({ speed: 1, clock, maxSpeed: MAX_SPEED, onTick: () => { rulePasses++; } });
    sched.start();
    const interval = sched.tickIntervalMs();
    clock.advance(interval * 17 / 60); // 17 sim minutes at 1×
    sched.runDue();
    expect(sched.tick).toBe(0); // still within first tick
    sched.pause();
    clock.advance(interval); // paused for a full tick interval
    sched.runDue();
    expect(rulePasses).toBe(0);
    sched.resume();
    clock.advance(interval);
    sched.runDue();
    expect(rulePasses).toBe(1);
    expect(sched.paused).toBe(false);
    sched.stop();
  });

  test('control mailbox stays live while paused; world commands wait for next tick', () => {
    const clock = new FakeClock();
    const events: SimEvent[] = [];
    const sched = new Scheduler({ speed: 1, clock, maxSpeed: MAX_SPEED, onTick: () => {}, onEvent: (e) => events.push(e) });
    sched.start();
    sched.pause();
    const receipt = sched.submitControl({ type: 'speed', speed: 10 });
    expect(receipt.status).toBe('accepted');
    expect(sched.speed).toBe(10);
    const world = sched.submitWorldCommand({ type: 'god', commandId: 'cmd-1' });
    expect(world.status).toBe('queued');
    clock.advance(sched.tickIntervalMs());
    sched.runDue();
    expect(events.some((e) => e.type === 'world_command_applied')).toBe(false); // paused: still queued
    sched.resume();
    clock.advance(sched.tickIntervalMs());
    sched.runDue();
    expect(events.some((e) => e.type === 'world_command_applied')).toBe(true);
    sched.stop();
  });

  test('speed above profile cap returns 422', () => {
    const clock = new FakeClock();
    const sched = new Scheduler({ speed: 1, clock, maxSpeed: 60, onTick: () => {} });
    sched.start();
    const receipt = sched.submitControl({ type: 'speed', speed: 600 });
    expect(receipt.status).toBe('rejected');
    if (receipt.status === 'rejected') expect(receipt.code).toBe('SPEED_ABOVE_CAP');
    expect(sched.speed).toBe(1);
    sched.stop();
  });

  test('same recorded inputs at 1×/60×/600× produce identical tick sequence', () => {
    const run = (speed: 1 | 10 | 60 | 600): number[] => {
      const clock = new FakeClock();
      const ticks: number[] = [];
      const sched = new Scheduler({ speed, clock, maxSpeed: MAX_SPEED,
        onTick: (tick) => { ticks.push(tick); } });
      sched.start();
      for (let i = 0; i < 24 * 60; i++) {
        clock.advance(sched.tickIntervalMs());
        sched.runDue();
      }
      sched.stop();
      return ticks;
    };
    expect(run(1)).toEqual(run(60));
    expect(run(60)).toEqual(run(600));
  });
});
