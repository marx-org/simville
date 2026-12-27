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
import { ReportsPanel, type LiveIssue } from './panels/ReportsPanel.tsx';
import { Minimap } from './panels/Minimap.tsx';
import type { AgentPortfolioInput } from './panels/portfolio.ts';
import type { PlaceInspectorInput } from './panels/places.ts';
import type { ChronicleEntry } from './panels/chronicle.ts';
import type { CommittedValues } from './panels/reports.ts';
import { createFocusTrap } from './panels/keyboard.ts';
import { createSimClock } from './scene/motion.ts';
import { searchTargets, type SearchTarget } from './panels/search.ts';
import { canMutate } from './panels/operator-controls.ts';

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
  // Selection ring input for the scene (#47): stable ref, no effect churn.
  const [portfolio, setPortfolio] = useState<AgentPortfolioInput | null>(null);
  const [liveReports, setLiveReports] = useState<{
    population?: number; treasuryPfennig?: number; newspaper?: LiveIssue | null;
  } | null>(null);
  const selectedRef = useRef<string | null>(null);
  const selectionSeqRef = useRef(0);
  const select = (sel: Selection | null) => {
    selectedRef.current = sel ? sel.id : null;
    setSelection(sel);
    setPortfolio(null);
    const seq = ++selectionSeqRef.current;
    if (sel?.kind === 'agent') {
      void rest.getPortfolio(sel.id).then(async (res) => {
        if (res.ok && selectionSeqRef.current === seq) setPortfolio(await res.json() as AgentPortfolioInput);
      }).catch(() => {});
    }
  };
  const { layout } = useMemo(() => buildLayout('thecity-001'), []);
  const [status, setStatus] = useState<WorldStatus | null>(null);
  const [selection, setSelection] = useState<Selection>(null);
  const [reports, setReports] = useState<'newspaper' | 'reports' | 'overview' | null>(null);
  const [agentRows, setAgentRows] = useState<{ id: string; name: string }[]>([]);
  const [placeRows, setPlaceRows] = useState<{ id: string; name: string; x: number; z: number }[]>([]);
  const [query, setQuery] = useState('');
  const operatorMode = useMemo(() => canMutate({ token, readOnly: false }), [token]);
  const searchTargetsList = useMemo<SearchTarget[]>(() => [
    ...agentRows.map((a) => ({ kind: 'agent' as const, id: a.id, name: a.name, sub: 'villager' })),
    ...placeRows.map((p) => ({ kind: 'building' as const, id: p.id, name: p.name, sub: 'place' })),
  ], [agentRows, placeRows]);
  const hits = useMemo(() => searchTargets(query, searchTargetsList, 16), [query, searchTargetsList]);
  // Live villager dots for the minimap (#47 prototype map parity).
  const [agentDots, setAgentDots] = useState<{ x: number; z: number }[]>([]);
  const [chronicleEntries, setChronicleEntries] = useState<ChronicleEntry[]>([]);
  // Perf HUD feed from the scene (#47); SceneView throttles to ~2 Hz.
  const [perf, setPerf] = useState<{ fps: number; draws: number; camX: number; camZ: number; radius: number } | null>(null);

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
          kind: string; seq?: number; epoch?: number; type?: string; tickTo?: number; tickFrac?: number;
          state?: { entities: unknown[] }; upserts?: unknown[]; removes?: string[];
        };
        if (frame.kind === 'snapshot' && frame.state) {
          store.applySnapshot(frame.seq ?? 0, frame.epoch ?? 1, frame.state as { entities: [] });
        } else if (frame.kind === 'delta') {
          const ok = store.applyDelta(frame.seq ?? 0, frame.epoch ?? 1,
            (frame.upserts ?? []) as never[], frame.removes ?? [], frame.tickTo, frame.tickFrac);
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
      const agentEnts = entities.filter((e) => e.channel === 'agents');
      setAgentDots(agentEnts
        .map((e) => e.data as { x?: number; z?: number; alive?: boolean })
        .filter((d) => d.alive !== false && typeof d.x === 'number' && typeof d.z === 'number')
        .map((d) => ({ x: d.x!, z: d.z! })));
      setPlaceRows(entities
        .filter((e) => e.channel === 'places')
        .map((e) => {
          const d = e.data as { name?: string; position?: { x: number; z: number } };
          return {
            id: e.id,
            name: d.name ?? e.id,
            x: d.position?.x ?? 0,
            z: d.position?.z ?? 0,
          };
        }));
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

  // Live newspaper/reports read model (09 §9.2): authoritative committed values.
  useEffect(() => {
    if (!reports) { setLiveReports(null); return; }
    let alive = true;
    void rest.getReports().then(async (res) => {
      if (res.ok && alive) setLiveReports(await res.json() as typeof liveReports);
    }).catch(() => {});
    return () => { alive = false; };
  }, [reports, rest]);

  // Modal focus trap: activate on open, restore on close (10 §10.7).
  const trap = useMemo(() => createFocusTrap(), []);
  useEffect(() => {
    const doc = document as unknown as { readonly activeElement: unknown };
    if (selection || reports) {
      const modal = document.querySelector<HTMLElement>('[role="dialog"]');
      trap.activate(doc, modal);
    }
    return () => trap.deactivate(doc);
  }, [selection, reports, trap]);

  // Escape closes the topmost modal (10 §10.1).
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setReports(null);
        select(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const onSpeed = (speed: number) => { if (operatorMode) void rest.setSpeed(crypto.randomUUID(), speed); };
  const onTogglePause = () => { if (operatorMode) void rest.setPaused(crypto.randomUUID(), !(status?.paused ?? false)); };

  const selectedAgent: AgentPortfolioInput | null = selection?.kind === 'agent' ? portfolio : null;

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
    population: liveReports?.population ?? status?.population ?? 0,
    treasuryTaler: Math.round((liveReports?.treasuryPfennig ?? 0) / 100),
    foodStock: 0,
    moodMode: String(Math.round(status?.mood ?? 0)),
  };
  const watermark = `committed@${status?.tick ?? 0}`;

  return (
    <div id="app" data-reduced-motion={reducedMotion} data-operator={operatorMode}>
      {status
        ? <TopBar view={buildTopBar(status, chrome)} onSpeed={onSpeed} onTogglePause={onTogglePause} perf={perf} />
        : <header id="top-bar" data-loading="true" />}
      <div id="scene-area">
        <SceneView layout={layout} store={store} onTogglePause={onTogglePause} clockRef={clockRef} selectedRef={selectedRef} onPerf={setPerf} onSelect={select} />
      </div>

      {/* Keyboard-accessible agent/place list (10 §10.8). */}
      <nav id="entity-list" aria-label="agents and places">
        <input
          id="entity-search"
          type="search"
          aria-label={chrome.t('nav.search')}
          placeholder={chrome.t('nav.search')}
          value={query}
          onChange={(ev) => setQuery(ev.target.value)}
        />
        <ul>
          {query.trim().length > 0
            ? hits.map((hit) => (
                <li key={`${hit.kind}:${hit.id}`}>
                  <button
                    type="button"
                    data-score={hit.score}
                    onClick={() => select({ kind: hit.kind === 'agent' ? 'agent' : 'place', id: hit.id })}
                  >
                    {hit.name}
                  </button>
                </li>
              ))
            : [
                ...agentRows.map((a) => (
                  <li key={`agent:${a.id}`}>
                    <button type="button" onClick={() => select({ kind: 'agent', id: a.id })}>{a.name}</button>
                  </li>
                )),
                ...placeRows.map((p) => (
                  <li key={`place:${p.id}`}>
                    <button type="button" onClick={() => select({ kind: 'place', id: p.id })}>{p.name}</button>
                  </li>
                )),
              ]}
        </ul>
      </nav>

      <ChroniclePanel entries={chronicleEntries} chrome={chrome} onFocusAgent={(id) => select({ kind: 'agent', id })} />

      <Minimap
        bounds={{ width: 200, height: 160 }}
        viewport={{
          x: perf?.camX ?? 0, z: perf?.camZ ?? 0,
          width: (perf?.radius ?? 130) * 1.1, height: (perf?.radius ?? 130) * 0.85,
        }}
        landmarks={placeRows}
        agents={agentDots}
        chrome={chrome}
      />

      <span id="panel-launchers">
        <button type="button" onClick={() => setReports('newspaper')}>{chrome.t('panel.newspaper')}</button>
        <button type="button" onClick={() => setReports('reports')}>{chrome.t('panel.reports')}</button>
        <button type="button" onClick={() => setReports('overview')}>{chrome.t('panel.overview')}</button>
      </span>

      {selectedAgent && (
        <PortfolioPanel agent={selectedAgent} operatorMode={operatorMode} locale={locale} onClose={() => select(null)} />
      )}
      {selectedPlace && (
        <PlaceInspector place={selectedPlace} onClose={() => select(null)} />
      )}
      {reports && (
        <ReportsPanel bundle={reports} committed={committed} watermark={watermark} chrome={chrome}
          issue={liveReports?.newspaper ?? null} onClose={() => setReports(null)} />
      )}

      <footer id="hints">
        Drag rotate · Wheel zoom · W A S D move · Q/E turn · R/F tilt · Home reset · Space pause
      </footer>
    </div>
  );
}
