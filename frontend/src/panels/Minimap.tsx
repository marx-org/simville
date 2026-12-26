import { escapeGeneratedHtml } from './sanitize.ts';
import { normalizePoint } from './minimap-geometry.ts';
import type { Chrome } from '../i18n/chrome.ts';

export type MinimapProps = {
  /** Scaled village bounds in meters (world space, centred on origin). */
  bounds: { width: number; height: number };
  /** Camera viewport rectangle in the same space. */
  viewport: { x: number; z: number; width: number; height: number };
  /** Landmarks in world meters (#47: real positions, not a grid). */
  landmarks: { id: string; x: number; z: number }[];
  /** Live villager dots in world meters (prototype map parity). */
  agents?: { x: number; z: number }[];
  chrome: Chrome;
  onJump?: (x: number, z: number) => void;
};

/**
 * 10 §10.4 Karte minimap: scaled map with camera viewport rectangle,
 * click-to-jump and N compass. Live: the viewport prop tracks the camera.
 */
export function Minimap({ bounds, viewport, landmarks, agents, chrome, onJump }: MinimapProps) {
  const toPercent = (value: number, extent: number): number => Math.max(0, Math.min(100, (value / extent) * 100));
  // World space is centred on the origin; the SVG is 0..100.
  const wx = (v: number): number => toPercent(v + bounds.width / 2, bounds.width);
  const wz = (v: number): number => toPercent(v + bounds.height / 2, bounds.height);

  return (
    <div id="minimap" data-testid="minimap" aria-label={escapeGeneratedHtml(chrome.t('panel.map'))}>
      <svg
        viewBox="0 0 100 100"
        role="img"
        onClick={(ev) => {
          if (!onJump) return;
          const rect = (ev.target as SVGElement).ownerSVGElement?.getBoundingClientRect() ?? (ev.currentTarget as SVGSVGElement).getBoundingClientRect();
          const nx = (ev.clientX - rect.left) / rect.width;
          const nz = (ev.clientY - rect.top) / rect.height;
          onJump((nx - 0.5) * bounds.width, (nz - 0.5) * bounds.height);
        }}
      >
        <rect x="0" y="0" width="100" height="100" fill="var(--wood-mid)" />
        {(agents ?? []).map((a, i) => {
          const p = normalizePoint(a.x, a.z, bounds.width, bounds.height);
          return <circle key={`a${i}`} cx={p.nx * 100} cy={p.nz * 100} r="0.7" fill="var(--parchment)" opacity="0.8" />;
        })}
        {landmarks.map((l) => {
          const p = normalizePoint(l.x, l.z, bounds.width, bounds.height);
          return <circle key={l.id} cx={p.nx * 100} cy={p.nz * 100} r="1.5" fill="var(--gold)" data-landmark={l.id} />;
        })}
        <rect
          data-field="viewport"
          x={wx(viewport.x - viewport.width / 2)}
          y={wz(viewport.z - viewport.height / 2)}
          width={toPercent(viewport.width, bounds.width)}
          height={toPercent(viewport.height, bounds.height)}
          fill="none"
          stroke="var(--parchment)"
          strokeWidth="0.8"
        />
      </svg>
      <span data-field="compass">N</span>
    </div>
  );
}
