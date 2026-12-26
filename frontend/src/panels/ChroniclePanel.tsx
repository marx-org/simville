import { useMemo, useState } from 'react';
import { createChronicleModel, type ChronicleEntry, type ChronicleKind } from './chronicle.ts';
import { escapeGeneratedHtml } from './sanitize.ts';
import type { Chrome } from '../i18n/chrome.ts';

export type ChroniclePanelProps = {
  entries: ChronicleEntry[];
  chrome: Chrome;
  onFocusAgent?: (agentId: string) => void;
};

/**
 * 10 §10.3 Chronik des Dorfes: collapsible parchment panel with badge count,
 * kind filter and live appends. Entries render as escaped text.
 */
export function ChroniclePanel({ entries, chrome, onFocusAgent }: ChroniclePanelProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [filter, setFilter] = useState<ChronicleKind | 'all'>('all');

  const model = useMemo(() => {
    const m = createChronicleModel(chrome);
    for (const e of entries) m.append(e);
    return m;
  }, [entries, chrome]);

  const view = filter === 'all' ? model.entries() : model.filter(filter);

  return (
    <section id="chronicle" data-testid="chronicle" data-collapsed={collapsed}>
      <header>
        <button type="button" aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}>
          {escapeGeneratedHtml(chrome.t('panel.chronicle'))}
        </button>
        <span data-field="badge">{model.badge()}</span>
        <select aria-label="filter" value={filter} onChange={(ev) => setFilter(ev.target.value as ChronicleKind | 'all')}>
          <option value="all">all</option>
          <option value="arrival">arrival</option>
          <option value="note">note</option>
          <option value="dispute">dispute</option>
        </select>
      </header>
      {!collapsed && (
        <ol data-field="entries">
          {view.map((entry, i) => (
            <li key={i} data-kind={entry.kind}>
              <span data-field="label">{escapeGeneratedHtml(entry.label)}</span>
              <button
                type="button"
                data-field="prose"
                onClick={() => entry.agentIds?.forEach((a) => onFocusAgent?.(a))}
              >
                {escapeGeneratedHtml(entry.prose)}
              </button>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
