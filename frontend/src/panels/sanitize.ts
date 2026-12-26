/**
 * 10 §10.8: all generated strings render as escaped text — model output never
 * executes as HTML. Escape before rendering; never use innerHTML with prose.
 */

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeGeneratedHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => ESCAPES[ch]!);
}
