import { describe, expect, test } from 'bun:test';
import { moodWord } from '../src/state/mood-word.ts';

describe('mood word (#47 top bar identity)', () => {
  test('maps the numeric mood onto prototype-style words', () => {
    expect(moodWord(80)).toBe('joyful');
    expect(moodWord(30)).toBe('cheerful');
    expect(moodWord(0)).toBe('calm');
    expect(moodWord(-30)).toBe('wary');
    expect(moodWord(-80)).toBe('grim');
  });

  test('boundaries are inclusive and monotonic', () => {
    expect(moodWord(50)).toBe('joyful');
    expect(moodWord(49.9)).toBe('cheerful');
    expect(moodWord(20)).toBe('cheerful');
    expect(moodWord(19.9)).toBe('calm');
    expect(moodWord(-20)).toBe('calm');
    expect(moodWord(-20.1)).toBe('wary');
    expect(moodWord(-50)).toBe('wary');
    expect(moodWord(-50.1)).toBe('grim');
  });
});
