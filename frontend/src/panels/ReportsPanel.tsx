import { buildReports, type CommittedValues } from './reports.ts';
import { escapeGeneratedHtml } from './sanitize.ts';
import type { Chrome } from '../i18n/chrome.ts';

export type ReportsPanelProps = {
  bundle: 'newspaper' | 'reports' | 'overview';
  committed: CommittedValues;
  watermark: string;
  chrome: Chrome;
  onClose: () => void;
};

/**
 * 10 §10.4 Zeitung/Berichte/Übersicht modals: committed values with
 * watermarks, rendered as escaped text.
 */
export function ReportsPanel({ bundle, committed, watermark, chrome, onClose }: ReportsPanelProps) {
  const reports = buildReports({ committed, watermark });
  const title = bundle === 'newspaper' ? chrome.t('panel.newspaper') : bundle === 'reports' ? chrome.t('panel.reports') : chrome.t('panel.overview');

  return (
    <div id="reports" role="dialog" aria-label={escapeGeneratedHtml(title)} data-testid="reports" data-bundle={bundle}>
      <header>
        <strong>{escapeGeneratedHtml(title)}</strong>
        <span data-field="watermark">{escapeGeneratedHtml(watermark)}</span>
        <button type="button" aria-label="close" onClick={onClose}>×</button>
      </header>

      {bundle === 'newspaper' && (
        <section data-field="sections">
          {reports.newspaper.sections.map((s) => (
            <article key={s} data-section={s}>{escapeGeneratedHtml(s)}</article>
          ))}
        </section>
      )}

      {bundle === 'reports' && (
        <section data-field="council">
          <span data-field="council-watermark">{escapeGeneratedHtml(reports.councilReports.watermark)}</span>
        </section>
      )}

      {bundle === 'overview' && (
        <section data-field="overview">
          <span data-field="population">{reports.overview.population}</span>
          <span data-field="treasury">{reports.overview.treasuryTaler}</span>
          <span data-field="food">{reports.overview.foodStock}</span>
          <span data-field="mood">{escapeGeneratedHtml(String(reports.overview.moodMode))}</span>
          <span data-field="watermark">{escapeGeneratedHtml(reports.overview.watermark)}</span>
        </section>
      )}
    </div>
  );
}
