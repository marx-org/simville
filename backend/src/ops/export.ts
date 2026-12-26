/**
 * 14 §14.3 Q8 / 14 §14.1 P6: JSONL + CSV research export of the event log
 * and belief graph. Agent-facing research output never carries hidden-law
 * ground truth (21 §21.8) — the export scan rejects law ids, hidden_laws
 * references and truth-value fields.
 */

export type ResearchEvent = {
  tick: number;
  kind: string;
  agentIds: string[];
  payload?: Record<string, unknown>;
};

export type BeliefNode = {
  agentId: string;
  claimId: string;
  confidence: number;
  origin: 'observation' | 'told' | 'tested' | 'tradition';
};

export type BeliefEdge = {
  from: string;
  to: string;
  claimId: string;
  kind: 'told' | 'tested' | 'tradition';
};

/** RFC-4180 escaping: quote when needed, double inner quotes. */
const csvCell = (value: unknown): string => {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  if (/[",\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
};

export const EVENT_LOG_CSV_HEADER = 'tick,kind,agentIds,payload';
export const BELIEF_NODES_CSV_HEADER = 'agentId,claimId,confidence,origin';
export const BELIEF_EDGES_CSV_HEADER = 'from,to,claimId,kind';

/** JSONL event log: one JSON object per line. */
export function exportEventLogJsonl(events: readonly ResearchEvent[]): string {
  if (events.length === 0) return '';
  return events.map((e) => JSON.stringify(e)).join('\n') + '\n';
}

/** CSV event log: header + escaped rows. */
export function exportEventLogCsv(events: readonly ResearchEvent[]): string {
  const lines = [EVENT_LOG_CSV_HEADER];
  for (const e of events) {
    lines.push([e.tick, csvCell(e.kind), csvCell(e.agentIds.join('|')), csvCell(e.payload ?? null)].join(','));
  }
  return lines.join('\n') + '\n';
}

export type BeliefGraphExport = {
  nodesJsonl: string;
  nodesCsv: string;
  edgesJsonl: string;
  edgesCsv: string;
};

/** Belief graph export: nodes + told/tested/tradition edges, no truth values. */
export function exportBeliefGraph(nodes: readonly BeliefNode[], edges: readonly BeliefEdge[]): BeliefGraphExport {
  const nodesJsonl = nodes.length === 0 ? '' : nodes.map((n) => JSON.stringify(n)).join('\n') + '\n';
  const edgesJsonl = edges.length === 0 ? '' : edges.map((e) => JSON.stringify(e)).join('\n') + '\n';

  const nodeLines = [BELIEF_NODES_CSV_HEADER];
  for (const n of nodes) {
    nodeLines.push([csvCell(n.agentId), csvCell(n.claimId), n.confidence, csvCell(n.origin)].join(','));
  }
  const edgeLines = [BELIEF_EDGES_CSV_HEADER];
  for (const e of edges) {
    edgeLines.push([csvCell(e.from), csvCell(e.to), csvCell(e.claimId), csvCell(e.kind)].join(','));
  }

  return {
    nodesJsonl,
    nodesCsv: nodes.join('\n') === '' ? '' : nodeLines.join('\n') + '\n',
    edgesJsonl,
    edgesCsv: edges.join('\n') === '' ? '' : edgeLines.join('\n') + '\n',
  };
}

// --- Secret scan: agent-facing exports never carry law ground truth ---

const SECRET_PATTERNS: { pattern: RegExp; label: string }[] = [
  { pattern: /\bL\d{3}\b/, label: 'hidden law id' },
  { pattern: /hidden_laws/, label: 'hidden_laws reference' },
  { pattern: /truth_value|truthValue/, label: 'truth_value field' },
];

/** Throws when an export would leak hidden-law material. */
export function assertExportClean(text: string): void {
  for (const { pattern, label } of SECRET_PATTERNS) {
    if (pattern.test(text)) throw new Error(`EXPORT_SECRET_LEAK: ${label}`);
  }
}
