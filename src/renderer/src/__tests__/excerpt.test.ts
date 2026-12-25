// excerpt.test.ts
import { describe, expect, it } from 'vitest';
import { excerpt } from '../lib/excerpt';

describe('excerpt', () => {
  it('returns null for blank, overlong, or missing matches', () => {
    expect(excerpt('hello world', '')).toBeNull();
    expect(excerpt('hello world', ' \t\n ')).toBeNull();
    expect(excerpt('hello world', 'z'.repeat(121))).toBeNull();
    expect(excerpt('hello world', '😀'.repeat(61))).toBeNull(); // 122 code units
    expect(excerpt('hello world', 'nope')).toBeNull();
    expect(excerpt('', 'a')).toBeNull();
    expect(excerpt('q'.repeat(120), 'q'.repeat(120))).toBe('q'.repeat(120));
  });

  it('treats the query as a literal phrase, not a regex', () => {
    expect(excerpt('a.b*c', 'A.B*C')).toBe('a.b*c');
    expect(excerpt('aXbXc', 'a.b*c')).toBeNull();
    expect(excerpt('call [test] now', '[TEST]')).toBe('call [test] now');
  });

  it('folds case and whitespace while preserving original text', () => {
    expect(excerpt('Hello\n\t  World', 'hello world')).toBe('Hello World');
    expect(excerpt('  The Quick   Brown  ', 'QUICK   brown')).toBe('The Quick Brown');
  });

  it('clips to 36 code points before and 48 after, adding ellipses', () => {
    expect(excerpt('x'.repeat(40) + 'NEEDLE' + 'y'.repeat(50), 'needle'))
      .toBe('…' + 'x'.repeat(36) + 'NEEDLE' + 'y'.repeat(48) + '…');
    expect(excerpt('x'.repeat(36) + 'NEEDLE' + 'y'.repeat(48), 'needle'))
      .toBe('x'.repeat(36) + 'NEEDLE' + 'y'.repeat(48));
  });

  it('anchors on the first hit', () => {
    expect(excerpt('hit' + 'z'.repeat(60) + 'hit', 'HIT')).toBe('hit' + 'z'.repeat(48) + '…');
  });

  it('never splits surrogate pairs', () => {
    const out = excerpt('😀'.repeat(37) + 'hi' + '🎉'.repeat(49), 'hi')!;
    expect(out).toBe('…' + '😀'.repeat(36) + 'hi' + '🎉'.repeat(48) + '…');
    expect(Array.from(out)).toHaveLength(88);
  });

  it('maps hits back through case-folding length changes', () => {
    expect(excerpt('aİb', 'AİB')).toBe('aİb'); // U+0130 lowercases to 2 code units
    expect(excerpt('İ' + 'b'.repeat(50), 'b')).toBe('İb' + 'b'.repeat(48) + '…');
    expect(excerpt('İstanbul', 'İSTANBUL')).toBe('İstanbul');
  });
});
