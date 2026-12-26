/**
 * Numeric mood → display word for the top bar (#47, prototype "☺ cheerful").
 * Pure mapping; thresholds documented in the #47 acceptance criteria.
 */
export function moodWord(mood: number): string {
  if (mood >= 50) return 'joyful';
  if (mood >= 20) return 'cheerful';
  if (mood >= -20) return 'calm';
  if (mood >= -50) return 'wary';
  return 'grim';
}
