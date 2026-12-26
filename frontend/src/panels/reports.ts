/**
 * 10 §10.4/10.8 reports: Zeitung sections, council/hazard/knowledge reports
 * and the overview dashboard. Panels render committed values with watermarks;
 * stale request responses can never replace a newer selection.
 */

export type CommittedValues = {
  population: number;
  treasuryTaler: number;
  foodStock: number;
  moodMode: string;
  [key: string]: number | string;
};

export type ReportsBundle = {
  overview: CommittedValues & { watermark: string };
  newspaper: { sections: string[]; watermark: string };
  councilReports: { watermark: string; [key: string]: unknown };
};

export const NEWSPAPER_SECTIONS = ['headline', 'villageMatters', 'market', 'rumorMill', 'obituaries', 'oracle'] as const;

export function buildReports(input: { committed: CommittedValues; watermark: string }): ReportsBundle {
  return {
    overview: { ...input.committed, watermark: input.watermark },
    newspaper: { sections: [...NEWSPAPER_SECTIONS], watermark: input.watermark },
    councilReports: { watermark: input.watermark },
  };
}

export type SelectionToken = { selection: string; issued: number };

export type SelectionGuard = {
  begin(selection: string): SelectionToken;
  shouldApply(token: SelectionToken, currentSelection: string): boolean;
};

/**
 * 10 §10.8: a stale request response cannot replace a newer selection — only
 * the most recently begun selection may apply its response.
 */
export function createSelectionGuard(): SelectionGuard {
  let latest: SelectionToken | null = null;
  return {
    begin(selection) {
      const token = { selection, issued: latest === null ? 1 : latest.issued + 1 };
      latest = token;
      return token;
    },
    shouldApply(token, currentSelection) {
      if (token !== latest) return false; // a newer selection superseded it
      return token.selection === currentSelection;
    },
  };
}
