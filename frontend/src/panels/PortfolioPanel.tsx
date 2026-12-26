import { useState } from 'react';
import {
  buildPortfolio, PORTFOLIO_TABS, type AgentPortfolioInput, type PortfolioPanel,
} from './portfolio.ts';
import { escapeGeneratedHtml } from './sanitize.ts';
import { createChrome, type ChromeLocale } from '../i18n/chrome.ts';
import type { Chrome } from '../i18n/chrome.ts';

export type PortfolioPanelProps = {
  agent: AgentPortfolioInput;
  operatorMode: boolean;
  locale: ChromeLocale;
  onClose: () => void;
};

/**
 * 10 §10.2 character portfolio modal: four tabs, numeric needs paired with
 * colored bars, operator-only reveals. All generated strings render as
 * escaped text; modals close on Escape via the parent focus trap.
 */
export function PortfolioPanel({ agent, operatorMode, locale, onClose }: PortfolioPanelProps) {
  const chrome: Chrome = createChrome(locale);
  const [tab, setTab] = useState<'now' | 'essence' | 'knowledge' | 'life'>('now');
  const panel: PortfolioPanel = buildPortfolio(agent, { operatorMode, chrome });

  const tabLabel = (t: (typeof PORTFOLIO_TABS)[number]): string => chrome.t(`tab.${t}`);

  return (
    <div id="portfolio" role="dialog" aria-label={escapeGeneratedHtml(panel.header.name)} data-testid="portfolio">
      <header>
        <strong>{escapeGeneratedHtml(panel.header.name)}</strong>
        {panel.header.ageLabel !== null
          ? <span data-field="age">{escapeGeneratedHtml(panel.header.ageLabel)}</span>
          : <span data-field="age-na">{escapeGeneratedHtml(chrome.t('visitor.ageNa'))}</span>}
        {panel.header.professionLabel !== null
          ? <span data-field="profession">{escapeGeneratedHtml(panel.header.professionLabel)}</span>
          : null}
        <button type="button" aria-label="close" onClick={onClose}>×</button>
      </header>
      <nav role="tablist">
        {PORTFOLIO_TABS.map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} data-active={tab === t} onClick={() => setTab(t)}>
            {escapeGeneratedHtml(tabLabel(t))}
          </button>
        ))}
      </nav>

      {tab === 'now' && (
        <section role="tabpanel" data-tab="now">
          <blockquote>{escapeGeneratedHtml(panel.tabs.now.quote)}</blockquote>
          <span data-field="activity">{escapeGeneratedHtml(panel.tabs.now.activityChip)}</span>
          <span data-field="feeling">{escapeGeneratedHtml(panel.tabs.now.feelingChip)}</span>
          {panel.tabs.now.feltMoodRevealed && panel.tabs.now.feltMood !== null && (
            <span data-field="felt-mood" data-operator-only="true">{escapeGeneratedHtml(panel.tabs.now.feltMood)}</span>
          )}
          <div data-field="intentionality">
            <span>{escapeGeneratedHtml(chrome.t('axis.intentionality'))}</span>
            <progress value={panel.tabs.now.intentionality} max={100} />
          </div>
          <div data-field="light">
            <span>{escapeGeneratedHtml(chrome.t('axis.light'))}</span>
            <progress value={panel.tabs.now.light} max={100} />
          </div>
          <div data-field="shadow">
            <span>{escapeGeneratedHtml(chrome.t('axis.shadow'))}</span>
            <progress value={panel.tabs.now.shadow} max={100} />
          </div>
          <span data-field="supporters">{escapeGeneratedHtml(panel.tabs.now.supportersLabel)}</span>
          <ul data-field="chips">
            {panel.tabs.now.chips.map((chip, i) => <li key={i}>{escapeGeneratedHtml(chip)}</li>)}
          </ul>
          {!panel.tabs.now.needsApplicable.body && (
            <p data-field="body-na">{escapeGeneratedHtml(chrome.t('visitor.bodyNa'))}</p>
          )}
          <ul data-field="needs">
            {panel.tabs.now.needs.map((need) => (
              <li key={need.key} data-need={need.key}>
                <span style={{ color: need.color }}>◆</span>
                <span>{escapeGeneratedHtml(chrome.t(`need.${need.key}`))}</span>
                <progress value={need.value} max={100} />
                <span data-field="need-value">{need.value}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {tab === 'essence' && (
        <section role="tabpanel" data-tab="essence">
          <ul data-field="temperament">
            {Object.entries(panel.tabs.essence.temperament).map(([key, value]) => (
              <li key={key} data-temperament={key}>
                <span>{escapeGeneratedHtml(key)}</span>
                <progress value={Math.round(value * 100)} max={100} />
                <span data-field="value">{value}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {tab === 'knowledge' && (
        <section role="tabpanel" data-tab="knowledge">
          <ul data-field="hypotheses">
            {panel.tabs.knowledge.hypotheses.map((h) => (
              <li key={h.id} data-hypothesis={h.id}>
                <span>{escapeGeneratedHtml(h.text)}</span>
                <progress value={Math.round(h.confidence * 100)} max={100} />
                <span data-field="known-by">{chrome.t('knowledge.knownBy', { n: h.knownBy })}</span>
                <span data-field="taught-by">{h.taughtBy ?? ''}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {tab === 'life' && (
        <section role="tabpanel" data-tab="life">
          <span data-field="spouse">{panel.tabs.life.spouse ?? ''}</span>
          <ul data-field="children">{panel.tabs.life.children.map((c) => <li key={c}>{escapeGeneratedHtml(c)}</li>)}</ul>
          <span data-field="house">{panel.tabs.life.houseId ?? ''}</span>
          <ol data-field="timeline">{panel.tabs.life.timeline.map((t, i) => <li key={i}>{escapeGeneratedHtml(t)}</li>)}</ol>
          <ul data-field="relationships">
            {panel.tabs.life.relationships.map((r) => (
              <li key={r.agentId} data-relationship={r.agentId}>
                <span data-field="trust">{r.trust}</span>
                <span data-field="affection">{r.affection}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
