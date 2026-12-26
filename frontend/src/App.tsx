import { useEffect, useMemo, useRef, useState } from 'react';
import { TopBar } from './TopBar.tsx';
import { SceneView } from './SceneView.tsx';
import { buildTopBar, type WorldStatus } from './state/topbar-model.ts';
import { createChrome, type ChromeLocale } from './i18n/chrome.ts';
import { RestClient } from './state/rest-client.ts';
import { WsStore } from './state/ws-store.ts';
import { buildLayout } from '../../shared/src/content/layout.ts';
import { PortfolioPanel } from './panels/PortfolioPanel.tsx';
import { PlaceInspector } from './panels/PlaceInspector.tsx';
import { ChroniclePanel } from './panels/ChroniclePanel.tsx';
import { ReportsPanel } from './panels/ReportsPanel.tsx';
import { Minimap } from './panels/Minimap.tsx';
import type { AgentPortfolioInput } from './panels/portfolio.ts';
import type { PlaceInspectorInput } from './panels/places.ts';
import type { ChronicleEntry } from './panels/chronicle.ts';
import type { CommittedValues } from './panels/reports.ts';
import { createFocusTrap } from './panels/keyboard.ts';
import { createSimClock } from './scene/motion.ts';

export type AppProps = { locale: ChromeLocale; baseUrl: string; token: string };

type Selection = { kind: 'agent' | 'place'; id: string } | null;

/**
 * SPA shell (10 §10.1): top bar + village view + overlay panels. The frontend
 * owns no simulation logic — every mutation is a REST intent command, every
 * state read arrives via the global WS hub. Panels render committed values
 * with watermarks; modals trap/restore focus; all generated text is escaped.
 */
export function App({ locale, baseUrl, token }: AppProps) {
  const chrome = useMemo(() => createChrome(locale), [locale]);
  const store = useMemo(() => new WsStore(), []);
  const rest = useMemo(() => new RestClient(baseUrl, token), [baseUrl, token]);
  // Client sim clock for render-side motion interpolation (#46): stable ref,
  // synced from status polls so SceneView's effect never churns.
  const clockRef = useRef(createSimClock());
  const { layout } = useMemo(() => buildLayout('thecity-001'), []);
  const [status, setStatus] = useState<WorldStatus | null>(null);
  const [selection, setSelection] = useState<Selection>(null);
  const [reports, setReports] = useState<'newspaper' | 'reports' | 'overview' | null>(null);
  const [agentRows, setAgentRows] = useState<{ id: string; name: string }[]>([]);
  const [placeRows, setPlaceRows] = useState<{ id: string; name: string }[]>([]);
  const [chronicleEntries, setChronicleEntries] = useState<ChronicleEntry[]>([]);

  // Reduced motion is a presentation choice, never simulation behavior (10 §10.7).
  const reducedMotion = useMemo(
    () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
    [],
  );

  // WS connection: snapshot join, deltas, control frames; resync on gaps.
  useEffect(() => {
    let ws: WebSocket | null = null;
    let closed = false;
    const connect = () => {
      if (closed) return;
      ws = new WebSocket(`${baseUrl.replace(/^http/, 'ws')}/api/v1/stream`);
      ws.onmessage = (ev: MessageEvent<string>) => {
        const frame = JSON.parse(ev.data) as {
          kind: string; seq?: number; epoch?: number; type?: string;
          state?: { entities: unknown[] }; upserts?: unknown[]; removes?: string[];
        };
        if (frame.kind === 'snapshot' && frame.state) {
          store.applySnapshot(frame.seq ?? 0, frame.epoch ?? 1, frame.state as { entities: [] });
        } else if (frame.kind === 'delta') {
          const ok = store.applyDelta(frame.seq ?? 0, frame.epoch ?? 1,
            (frame.upserts ?? []) as never[], frame.removes ?? []);
          if (!ok && store.needsResync) {
            // Gap or stale epoch → drop connection, reconnect for a fresh snapshot.
            ws?.close();
          }
        } else if (frame.kind === 'control') {
          store.observeControl(frame.type ?? '');
        }
      };
      ws.onclose = () => { if (!closed) setTimeout(connect, 1000); };
    };
    connect();
    return () => { closed = true; ws?.close(); };
  }, [baseUrl, store]);

  // Read-only status polling + panel data snapshots from the store.
  useEffect(() => {
    let alive = true;
    const poll = async () => {
      try {
        const res = await rest.getStatus();
        const json = (await res.json()) as Partial<WorldStatus>;
        if (alive && typeof json.tick === 'number') {
          clockRef.current.sync(
            { tick: json.tick, speed: json.speed ?? 1, paused: json.paused ?? false },
            Date.now(),
          );
          setStatus(json as WorldStatus);
        }
      } catch {
        // Server not up yet; keep polling.
      }
      if (!alive) return;
      const entities = [...store.entities.values()];
      setAgentRows(entities
        .filter((e) => e.channel === 'agents')
        .map((e) => ({ id: e.id, name: (e.data as { name?: string }).name ?? e.id })));
      setPlaceRows(entities
        .filter((e) => e.channel === 'places')
        .map((e) => ({ id: e.id, name: (e.data as { name?: string }).name ?? e.id })));
      const chronicle = entities
        .filter((e) => e.channel === 'chronicle')
        .map((e) => {
          const d = e.data as { kind?: string; year?: number; day?: number; prose?: string };
          return {
            kind: (d.kind ?? 'note') as ChronicleEntry['kind'],
            year: d.year ?? 1, day: d.day ?? 1, prose: d.prose ?? '',
          };
        });
      if (chronicle.length > 0) setChronicleEntries(chronicle);
    };
    void poll();
    const id = setInterval(() => void poll(), 1000);
    return () => { alive = false; clearInterval(id); };
  }, [rest, store]);

  // Modal focus trap: activate on open, restore on close (10 §10.7).
  const trap = useMemo(() => createFocusTrap(), []);
  useEffect(() => {
    const doc = document as unknown as { activeElement: unknown };
    if (selection || reports) trap.activate(doc, `modal:${selection?.id ?? reports}`);
    return () => trap.deactivate(doc);
  }, [selection, reports, trap]);

  // Escape closes the topmost modal (10 §10.1).
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setReports(null);
        setSelection(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const onSpeed = (speed: number) => { void rest.setSpeed(crypto.randomUUID(), speed); };
  const onTogglePause = () => { void rest.setPaused(crypto.randomUUID(), !(status?.paused ?? false)); };

  const selectedAgent: AgentPortfolioInput | null = selection?.kind === 'agent'
    ? {
        id: selection.id,
        name: agentRows.find((a) => a.id === selection.id)?.name ?? selection.id,
        profession: null, ageYears: null, kind: 'villager',
        quote: '', activity: 'working', shownMood: 'calm', feltMood: 'calm',
        intentionality: 50, light: 0, shadow: 0, followers: 0, opponents: 0,
        affiliations: [], items: [], beliefs: [],
        needs: { hunger: 0, energy: 0, loneliness: 0, curiosity: 0, boredom: 0, conscience: 0 },
        temperament: { curiosity: 0.5, anxiety: 0.5, sociability: 0.5, stubbornness: 0.5, empathy: 0.5, boldness: 0.5, piety: 0.5, temper: 0.5 },
        hypotheses: [],
        life: { family: [], spouse: null, children: [], houseId: null, timeline: [], relationships: [] },
      }
    : null;

  const selectedPlace: PlaceInspectorInput | null = selection?.kind === 'place'
    ? (() => {
        const entity = store.entities.get(selection.id);
        const d = (entity?.data ?? {}) as { kind?: string };
        if (d.kind === 'venue' || d.kind === 'house' || d.kind === 'workshop') {
          return d as PlaceInspectorInput;
        }
        return { kind: 'house', id: selection.id, name: selection.id, house: { tier: 1, capacity: 0, residents: [], history: [], repaintLog: [] } };
      })()
    : null;

  // Status carries population/mood; treasury and food stocks arrive on the
  // market channel and default to 0 until that stream joins (10 §10.8).
  const committed: CommittedValues = {
    population: status?.population ?? 0,
    treasuryTaler: 0,
    foodStock: 0,
    moodMode: String(Math.round(status?.mood ?? 0)),
  };
  const watermark = `committed@${status?.tick ?? 0}`;

  return (
    <div id="app" data-reduced-motion={reducedMotion}>
      {status
        ? <TopBar view={buildTopBar(status, chrome)} onSpeed={onSpeed} onTogglePause={onTogglePause} />
        : <header id="top-bar" data-loading="true" />}
      <div id="scene-area">
        <SceneView layout={layout} store={store} onTogglePause={onTogglePause} clockRef={clockRef} />
      </div>

      {/* Keyboard-accessible agent/place list (10 §10.8). */}
      <nav id="entity-list" aria-label="agents and places">
        <ul>
          {agentRows.map((a) => (
            <li key={a.id}>
              <button type="button" onClick={() => setSelection({ kind: 'agent', id: a.id })}>{a.name}</button>
            </li>
          ))}
          {placeRows.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => setSelection({ kind: 'place', id: p.id })}>{p.name}</button>
            </li>
          ))}
        </ul>
      </nav>

      <ChroniclePanel entries={chronicleEntries} chrome={chrome} onFocusAgent={(id) => setSelection({ kind: 'agent', id })} />

      <Minimap
        bounds={{ width: 200, height: 200 }}
        viewport={{ x: 100, z: 100, width: 60, height: 60 }}
        landmarks={placeRows.map((p, i) => ({ id: p.id, nx: (i % 10) / 10, nz: Math.floor(i / 10) / 10 }))}
        chrome={chrome}
      />

      <span id="panel-launchers">
        <button type="button" onClick={() => setReports('newspaper')}>{chrome.t('panel.newspaper')}</button>
        <button type="button" onClick={() => setReports('reports')}>{chrome.t('panel.reports')}</button>
        <button type="button" onClick={() => setReports('overview')}>{chrome.t('panel.overview')}</button>
      </span>

      {selectedAgent && (
        <PortfolioPanel agent={selectedAgent} operatorMode={false} locale={locale} onClose={() => setSelection(null)} />
      )}
      {selectedPlace && (
        <PlaceInspector place={selectedPlace} onClose={() => setSelection(null)} />
      )}
      {reports && (
        <ReportsPanel bundle={reports} committed={committed} watermark={watermark} chrome={chrome} onClose={() => setReports(null)} />
      )}
    </div>
  );
}
