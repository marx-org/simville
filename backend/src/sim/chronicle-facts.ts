import { simTimeFromTick } from './clock.ts';

/**
 * Live chronicle facts (#47): derives chronicle-channel entries from world
 * state transitions the live server observes each drain window — season
 * turns, year rollovers, deaths and arrivals. Pure diff over snapshots; the
 * runner keeps owning simulation truth, this only narrates it.
 */

export type ChronFact = {
  id: string;
  kind: 'note' | 'death' | 'arrival';
  year: number;
  day: number;
  prose: string;
  agentIds?: string[];
};

const SEASON_PROSE: Record<string, string> = {
  spring: 'Spring thaws the fields; sowing begins again.',
  summer: 'Summer settles over TheCity; the days run long.',
  autumn: 'Autumn colours the woods; the harvest is gathered in.',
  winter: 'Winter closes the roads; the hearths burn late.',
};

export type ChronicleWatch = {
  /**
   * Diff against previously watched state; returns newly narrated facts.
   * `alive` maps living ids → names; `names` additionally covers the dead so
   * death prose can still name them. The first call seeds silently.
   */
  watch(tick: number, alive: Map<string, string>, names?: Map<string, string>): ChronFact[];
};

/**
 * Stateful narrator. Feed it the alive-population (id → name) every drain
 * window; it emits at most one fact per transition and stays silent when
 * nothing changed.
 */
export function createChronicleWatch(startTick: number): ChronicleWatch {
  let last = simTimeFromTick(startTick);
  let seen: Set<string> | null = null;

  return {
    watch(tick, alive, names) {
      const time = simTimeFromTick(tick);
      const facts: ChronFact[] = [];
      const nameOf = (id: string): string => alive.get(id) ?? names?.get(id) ?? id;

      if (seen === null) {
        seen = new Set(alive.keys());
        last = time;
        return facts;
      }

      if (time.year !== last.year) {
        facts.push({
          id: `chron-year-${time.year}`,
          kind: 'note',
          year: time.year,
          day: time.dayOfYear,
          prose: `Year ${time.year} begins over TheCity.`,
        });
      }
      if (time.season !== last.season) {
        facts.push({
          id: `chron-season-${time.year}-${time.season}`,
          kind: 'note',
          year: time.year,
          day: time.dayOfYear,
          prose: SEASON_PROSE[time.season]!,
        });
      }

      const now = new Set(alive.keys());
      for (const id of seen) {
        if (!now.has(id)) {
          facts.push({
            id: `chron-death-${id}-${tick}`,
            kind: 'death',
            year: time.year,
            day: time.dayOfYear,
            prose: `${nameOf(id)} has been laid to rest.`,
            agentIds: [id],
          });
        }
      }
      for (const id of now) {
        if (!seen.has(id)) {
          facts.push({
            id: `chron-arrival-${id}-${tick}`,
            kind: 'arrival',
            year: time.year,
            day: time.dayOfYear,
            prose: `${nameOf(id)} joins TheCity.`,
            agentIds: [id],
          });
        }
      }

      last = time;
      seen = now;
      return facts;
    },
  };
}
