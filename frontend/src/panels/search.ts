/** #57 search: diacritic-insensitive ranking of agents, buildings and departed (10 §10.1). */
export type SearchTarget = {
  kind: 'agent' | 'building' | 'dead';
  id: string;
  name: string;
  sub: string;
};

export type SearchHit = SearchTarget & { score: number };

const fold = (s: string): string =>
  s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss');

/** Ranked hits; lower score is better. Empty query returns no hits. */
export function searchTargets(
  query: string,
  targets: readonly SearchTarget[],
  limit = 16,
): SearchHit[] {
  const f = fold(query.trim());
  if (!f) return [];
  const words = f.split(/\s+/);
  const hits: SearchHit[] = [];
  for (const target of targets) {
    if (!words.every((w) => fold(`${target.name} ${target.sub}`).includes(w))) continue;
    const nm = fold(target.name);
    const last = nm.split(' ').pop() ?? '';
    const score = target.kind === 'agent'
      ? (nm.startsWith(f) ? 0 : last.startsWith(words[0]!) ? 1 : nm.includes(f) ? 2 : 3)
      : target.kind === 'building'
        ? 4
        : 5 + (nm.startsWith(f) ? 0 : 1);
    hits.push({ ...target, score });
  }
  return hits.sort((a, b) => a.score - b.score || a.name.localeCompare(b.name, 'en')).slice(0, limit);
}
