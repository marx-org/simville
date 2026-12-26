import type { Chrome } from '../i18n/chrome.ts';

/**
 * 10 §10.3 chronicle panel: entries carry kind + year/day + prose, a badge
 * counts the total, filtering works by kind and live appends from WS frames
 * never drop history. Pure model; React renders it.
 */

export type ChronicleKind = 'arrival' | 'note' | 'dispute' | 'festival' | 'death' | 'council' | 'oracle' | 'other';

export type ChronicleEntry = {
  kind: ChronicleKind;
  year: number;
  day: number;
  prose: string;
  agentIds?: string[];
};

export type ChronicleViewEntry = ChronicleEntry & { label: string };

export type ChronicleModel = {
  append(entry: ChronicleEntry): void;
  entries(): ChronicleViewEntry[];
  filter(kind: ChronicleKind): ChronicleViewEntry[];
  badge(): number;
};

export function createChronicleModel(chrome?: Chrome): ChronicleModel {
  const history: ChronicleEntry[] = [];

  const labelFor = (entry: ChronicleEntry): string => {
    if (chrome) {
      const key = `chronicle.${entry.kind}`;
      try {
        return chrome.t(key, { y: entry.year, d: entry.day });
      } catch {
        // Kinds without a dedicated chrome key fall through to the raw label.
      }
    }
    return `${entry.kind} — Year ${entry.year}, Day ${entry.day}`;
  };

  return {
    append(entry) {
      history.push(entry);
    },
    entries() {
      return history.map((entry) => ({ ...entry, label: labelFor(entry) }));
    },
    filter(kind) {
      return history
        .map((entry) => ({ ...entry, label: labelFor(entry) }))
        .filter((entry) => entry.kind === kind);
    },
    badge() {
      return history.length;
    },
  };
}
