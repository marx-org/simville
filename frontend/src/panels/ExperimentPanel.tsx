import { buildComparisonView, buildPackCards, type RunResultLike, type PackCard } from './experiments.ts';
import { escapeGeneratedHtml } from './sanitize.ts';

export type ExperimentPanelProps = {
  runA: RunResultLike;
  runB: RunResultLike;
  packs: readonly PackCard[];
  onRelaunch?: (packA: string, packB: string) => void;
};

/**
 * 14 §14.1 P6: A/B run comparison — two runs from the same seed side by
 * side with divergence flags, plus the contrary-incentives pack launcher.
 * All values render as escaped text.
 */
export function ExperimentPanel({ runA, runB, packs, onRelaunch }: ExperimentPanelProps) {
  const view = buildComparisonView(runA, runB);
  const cards = buildPackCards(packs);

  return (
    <section id="experiment-panel" data-testid="experiment-panel" data-identical={view.identical}>
      <h2>A/B comparison</h2>
      <table data-field="comparison">
        <thead>
          <tr><th>field</th><th>A</th><th>B</th><th>diverged</th></tr>
        </thead>
        <tbody>
          {view.rows.map((row) => (
            <tr key={row.field} data-diverged={row.diverged}>
              <td>{escapeGeneratedHtml(row.field)}</td>
              <td>{escapeGeneratedHtml(row.a)}</td>
              <td>{escapeGeneratedHtml(row.b)}</td>
              <td>{row.diverged ? 'yes' : 'no'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p data-field="summary">
        {view.sameSeed ? 'same seed' : 'different seeds'} ·{' '}
        {view.identical ? 'identical runs' : `diverged: ${escapeGeneratedHtml(view.divergences.join(', '))}`}
      </p>

      <h2>Contrary-incentives packs</h2>
      <ul data-field="packs">
        {cards.map((pack) => (
          <li key={pack.id} data-pack={pack.id}>
            <strong>{escapeGeneratedHtml(pack.id)}</strong>
            <p>{escapeGeneratedHtml(pack.tension)}</p>
            <ul data-field="levers">
              {pack.levers.map((lever) => <li key={lever}>{escapeGeneratedHtml(lever)}</li>)}
            </ul>
            {onRelaunch && (
              <button type="button" onClick={() => onRelaunch(pack.id, pack.id)}>
                relaunch {escapeGeneratedHtml(pack.id)}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
