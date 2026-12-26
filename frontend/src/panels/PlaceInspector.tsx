import { buildPlaceInspector, type PlaceInspectorInput } from './places.ts';
import { escapeGeneratedHtml } from './sanitize.ts';

export type PlaceInspectorProps = { place: PlaceInspectorInput; onClose: () => void };

/**
 * 10 §10.4 place inspector: venue (occupancy/conversations/passers-by),
 * house (tier/capacity/residents/history/repaint log), workshop (stock/
 * recipe/workers). Rendered as escaped text only.
 */
export function PlaceInspector({ place, onClose }: PlaceInspectorProps) {
  let panel;
  try {
    panel = buildPlaceInspector(place);
  } catch {
    return null; // unknown kinds render nothing rather than guessing
  }

  return (
    <aside id="place-inspector" role="dialog" aria-label={escapeGeneratedHtml(panel.name)} data-testid="place-inspector" data-kind={panel.kind}>
      <header>
        <strong>{escapeGeneratedHtml(panel.name)}</strong>
        <button type="button" aria-label="close" onClick={onClose}>×</button>
      </header>

      {panel.venue && (
        <section data-field="venue">
          <span data-field="occupancy">{panel.venue.occupants.length}</span>
          <ul data-field="occupants">{panel.venue.occupants.map((a) => <li key={a}>{escapeGeneratedHtml(a)}</li>)}</ul>
          <ul data-field="conversations">
            {panel.venue.conversations.map((c, i) => (
              <li key={i} data-ends={c.endsFrame}>{c.agentIds.map((a) => escapeGeneratedHtml(a)).join(' ↔ ')}</li>
            ))}
          </ul>
          <ul data-field="passersby">{panel.venue.passersby.map((a) => <li key={a}>{escapeGeneratedHtml(a)}</li>)}</ul>
        </section>
      )}

      {panel.house && (
        <section data-field="house">
          <span data-field="tier">{panel.house.tier}</span>
          <span data-field="capacity">{panel.house.capacity}</span>
          <ul data-field="residents">{panel.house.residents.map((r) => <li key={r}>{escapeGeneratedHtml(r)}</li>)}</ul>
          <ol data-field="history">{panel.house.history.map((h, i) => <li key={i}>{escapeGeneratedHtml(h)}</li>)}</ol>
          <ul data-field="repaint-log">
            {panel.house.repaintLog.map((r) => (
              <li key={r.frame} data-frame={r.frame}>{escapeGeneratedHtml(r.paint)}</li>
            ))}
          </ul>
        </section>
      )}

      {panel.workshop && (
        <section data-field="workshop">
          <ul data-field="stock">
            {panel.workshop.stock.map((s) => (
              <li key={s.item} data-item={s.item}>{escapeGeneratedHtml(s.item)}: {s.units}</li>
            ))}
          </ul>
          <span data-field="recipe">{escapeGeneratedHtml(panel.workshop.recipe)}</span>
          <ul data-field="workers">
            {panel.workshop.workers.map((w) => (
              <li key={w.agentId} data-status={w.status}>{escapeGeneratedHtml(w.agentId)}</li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  );
}
