import { useEffect, useMemo, useState } from 'react';
import { TopBar } from './TopBar.tsx';
import { SceneView } from './SceneView.tsx';
import { buildTopBar, type WorldStatus } from './state/topbar-model.ts';
import { createChrome, type ChromeLocale } from './i18n/chrome.ts';
import { RestClient } from './state/rest-client.ts';
import { WsStore } from './state/ws-store.ts';
import { buildLayout } from '../../shared/src/content/layout.ts';

export type AppProps = { locale: ChromeLocale; baseUrl: string; token: string };

/**
 * SPA shell (10 §10.1): top bar + village view. The frontend owns no
 * simulation logic — every mutation is a REST intent command, every state
 * read arrives via the global WS hub.
 */
export function App({ locale, baseUrl, token }: AppProps) {
  const chrome = useMemo(() => createChrome(locale), [locale]);
  const store = useMemo(() => new WsStore(), []);
  const rest = useMemo(() => new RestClient(baseUrl, token), [baseUrl, token]);
  const { layout } = useMemo(() => buildLayout('thecity-001'), []);
  const [status, setStatus] = useState<WorldStatus | null>(null);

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

  // Read-only status polling for the top bar.
  useEffect(() => {
    let alive = true;
    const poll = async () => {
      try {
        const res = await rest.getStatus();
        const json = (await res.json()) as Partial<WorldStatus>;
        if (alive && typeof json.tick === 'number') setStatus(json as WorldStatus);
      } catch {
        // Server not up yet; keep polling.
      }
    };
    void poll();
    const id = setInterval(() => void poll(), 1000);
    return () => { alive = false; clearInterval(id); };
  }, [rest]);

  const onSpeed = (speed: number) => { void rest.setSpeed(crypto.randomUUID(), speed); };
  const onTogglePause = () => { void rest.setPaused(crypto.randomUUID(), !(status?.paused ?? false)); };

  return (
    <div id="app">
      {status
        ? <TopBar view={buildTopBar(status, chrome)} onSpeed={onSpeed} onTogglePause={onTogglePause} />
        : <header id="top-bar" data-loading="true" />}
      <SceneView layout={layout} store={store} />
    </div>
  );
}
