import { describe, expect, it, vi } from 'vitest';
import { packNotes } from '../memory-store';

import type { EngrammaSearchHit as Item } from '../engine'
const n = (id: string, snippet: string, cell = 'c1'): Item => ({ id, cell, snippet, tags: [], status: 'active', score: 1, title: '', noteType: 'note', support: 'strong', updatedAt: '2024-01-01T00:00:00Z' });
const len = (l: string) => l.length;

describe('packNotes', () => {
  it('escapes & < > in returned lines', () => {
    const [line] = packNotes([n('a', 'x&y<z>')], 999, len);
    expect(line).toContain('x&amp;y&lt;z&gt;');
    expect(line).not.toMatch(/&(?!amp;|lt;|gt;)|[<>]/);
  });
  it('dedupes identical id+cell, keeping first ranked version', () => {
    const out = packNotes([n('a', 'first'), n('a', 'second')], 999, len);
    expect(out).toHaveLength(1);
    expect(out[0]).toContain('first');
    expect(out[0]).not.toContain('second');
  });
  it('never dedupes across cells', () => {
    const out = packNotes([n('a', 'one', 'c1'), n('a', 'two', 'c2')], 999, len);
    expect(out).toHaveLength(2);
    expect(out[0]).toContain('one');
    expect(out[1]).toContain('two');
  });
  it('never truncates an oversized note', () => {
    expect(packNotes([n('a', 'big')], 3, () => 4)).toEqual([]);
  });
  it('skips an oversized note so later smaller notes fit', () => {
    const out = packNotes([n('a', 'huge'), n('b', 'ok')], 5, (l) => (l.includes('huge') ? 99 : 5));
    expect(out).toHaveLength(1);
    expect(out[0]).toContain('ok');
    expect(out[0]).not.toContain('huge');
  });
  it('charges escaping against the budget', () => {
    const cost = vi.fn((l: string) => (l.match(/&amp;/g) ?? []).length);
    expect(packNotes([n('a', '&&')], 1, cost)).toEqual([]);
    expect(cost).toHaveBeenCalledWith(expect.stringContaining('&amp;'));
  });
  it('does not mutate the input', () => {
    const items = [n('a', 'x'), n('a', 'y')];
    const copy = structuredClone(items);
    packNotes(items, 999, len);
    expect(items).toEqual(copy);
  });
  it('respects exact budget boundaries', () => {
    expect(packNotes([n('a', 'x')], 5, () => 5)).toHaveLength(1);
    expect(packNotes([n('a', 'x')], 4, () => 5)).toHaveLength(0);
  });
});
