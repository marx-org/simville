/** #53 Discord daily digest: select new reports and format a bounded summary. */
export type DailyReport = {
  id: string;
  title: string;
  bullets: string[];
  gerede?: string[];
  mtimeMs: number;
};

export const DISCORD_MAX_CHARS = 1950;
const MAX_REPORTS_IN_DIGEST = 4;

/** Reports newer than the last post watermark, oldest first. */
export function selectReportsSince(reports: readonly DailyReport[], sinceMs: number): DailyReport[] {
  return reports.filter((r) => r.mtimeMs > sinceMs).sort((a, b) => a.mtimeMs - b.mtimeMs);
}

/** Format bounded digest text; never includes more than 4 full reports. */
export function formatDiscordDigest(
  reports: readonly DailyReport[],
  maxChars: number = DISCORD_MAX_CHARS,
): { text: string; includedIds: string[]; omittedCount: number } {
  if (reports.length === 0) return { text: '', includedIds: [], omittedCount: 0 };
  const included = reports.slice(-MAX_REPORTS_IN_DIGEST);
  const parts = [
    `📜 **Simville:** ${reports.length === 1 ? 'Ein neuer Jahresbericht' : `${reports.length} neue Jahresberichte`}`,
  ];
  for (const report of included) {
    const bullets = report.bullets.slice(0, 6).map((b) => '• ' + b.replace(/^[-*•]\s+/, ''));
    const gerede = (report.gerede ?? []).slice(0, 2).map((g) => '  💬 ' + g.replace(/^[-*•]\s+/, ''));
    parts.push([`**${report.title}**`, ...bullets, ...gerede].join('\n'));
  }
  if (reports.length > MAX_REPORTS_IN_DIGEST) {
    parts.push(`(… und ${reports.length - MAX_REPORTS_IN_DIGEST} ältere)`);
  }
  let text = parts.join('\n\n');
  if (text.length > maxChars) {
    text = maxChars <= 10 ? text.slice(0, maxChars) : text.slice(0, maxChars - 10) + '\n…';
  }
  return {
    text,
    includedIds: included.map((r) => r.id),
    omittedCount: reports.length - included.length,
  };
}
