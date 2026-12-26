import type { TopBarView } from './state/topbar-model.ts';

export type TopBarProps = {
  view: TopBarView;
  onSpeed: (speed: number) => void;
  onTogglePause: () => void;
  /** Perf HUD feed from the scene render loop (#47). */
  perf?: { fps: number; draws: number } | null;
};

/** 10 §10.1 top bar: read-only projection; controls send REST intents only. */
export function TopBar({ view, onSpeed, onTogglePause, perf }: TopBarProps) {
  return (
    <header id="top-bar">
      <span className="brand"><span className="crest">✦</span><span className="wordmark">TheCity</span></span>
      <span data-field="clock">{view.clock}</span>
      <span data-field="season">{view.seasonLabel}</span>
      <span data-field="day-year">{view.dayYearLabel}</span>
      <span data-field="population">{view.populationLabel}</span>
      <span data-field="mood">{view.moodLabel}</span>
      <span data-field="counters">{view.countersLabel}</span>
      <span data-field="speed-controls">
        {view.speedOptions.map((speed) => (
          <button
            key={speed}
            type="button"
            data-active={speed === view.currentSpeed && !view.paused}
            onClick={() => onSpeed(speed)}
          >
            {speed}×
          </button>
        ))}
        <button type="button" data-paused={view.paused} onClick={onTogglePause}>
          {view.paused ? '▶' : '⏸'}
        </button>
      </span>
      <span data-field="effective-speed">{view.effectiveSpeedLabel}</span>
      <span data-field="perf">
        {perf ? `${Math.round(perf.fps)} fps · ${perf.draws} calls` : ''}
      </span>
    </header>
  );
}
