import '../../../shared/contracts/index.ts';

export const STEPS_PER_TICK = 60;
export const TICKS_PER_DAY = 24;
export const SEASON_DAYS = 90;
export const DAYS_PER_YEAR = 360;
export const TICKS_PER_YEAR = SEASON_DAYS * TICKS_PER_DAY * 4;

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

export interface SimTime {
  tick: number;
  step: number;
  hour: number;
  dayOfYear: number;
  season: Season;
  year: number;
}

export const seasonOf = (dayOfYear: number): Season => {
  const index = Math.floor((dayOfYear - 1) / SEASON_DAYS);
  return (['spring', 'summer', 'autumn', 'winter'] as Season[])[index]!;
};

export const dayOfYearOf = (tick: number): number => Math.floor((tick % TICKS_PER_YEAR) / TICKS_PER_DAY) + 1;
export const yearOf = (tick: number): number => Math.floor(tick / TICKS_PER_YEAR) + 1;
export const hourOf = (tick: number): number => tick % TICKS_PER_DAY;

/** 18 §18.1 canonical SimTime derived from elapsed tick + calendar offset (v1 offset 0). */
export function simTimeFromTick(tick: number, calendarOffsetTicks = 0): SimTime {
  const elapsed = tick + calendarOffsetTicks;
  const dayOfYear = dayOfYearOf(elapsed);
  return {
    tick,
    step: 0,
    hour: hourOf(elapsed),
    dayOfYear,
    season: seasonOf(dayOfYear),
    year: yearOf(elapsed),
  };
}

export function tickFromSimTime(time: SimTime, calendarOffsetTicks = 0): number {
  return time.tick - calendarOffsetTicks;
}
