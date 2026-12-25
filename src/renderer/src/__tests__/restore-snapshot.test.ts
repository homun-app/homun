import { describe, expect, it, vi } from 'vitest'
import { restoreSnapshot } from '../lib/restore-snapshot'
interface Row { id: number; live: boolean }
const row = (id: number, live = true): Row => ({ id, live })
const ok = (...rows: Row[]) => async () => rows
const fail = (m: string) => () => Promise.reject(new Error(m))
const sync = (m: string) => () => { throw new Error(m); }
const live = (r: Row) => r.live
describe('restoreSnapshot', () => {
  it('null issue when a row is active; restore runs once', async () => {
    const restore = vi.fn(ok())
    expect(await restoreSnapshot(restore, ok(row(1), row(2, false)), live))
      .toEqual({ rows: [row(1), row(2, false)], issue: null })
    expect(restore).toHaveBeenCalledTimes(1)
  })
  it('restore issue when no row is active', async () => {
    expect(await restoreSnapshot(ok(), ok(row(1, false)), live))
      .toEqual({ rows: [row(1, false)], issue: 'restore' })
  })
  it('reads even after restore rejected (lost reply)', async () => {
    const read = vi.fn(ok(row(1)))
    expect(await restoreSnapshot(fail('lost'), read, live)).toEqual({ rows: [row(1)], issue: null })
    expect(read).toHaveBeenCalledTimes(1)
  })
  it('refresh issue when only read rejects', async () => {
    expect(await restoreSnapshot(ok(), fail('stale'), live)).toEqual({ rows: null, issue: 'refresh' })
  })
  it('unknown issue when both reject; no retries', async () => {
    const restore = vi.fn(fail('a'))
    const read = vi.fn(fail('b'))
    expect(await restoreSnapshot(restore, read, live)).toEqual({ rows: null, issue: 'unknown' })
    expect(restore).toHaveBeenCalledTimes(1)
    expect(read).toHaveBeenCalledTimes(1)
  })
  it('treats synchronous throws like rejections', async () => {
    expect(await restoreSnapshot(sync('a'), sync('b'), live)).toEqual({ rows: null, issue: 'unknown' })
    expect(await restoreSnapshot(ok(), sync('b'), live)).toEqual({ rows: null, issue: 'refresh' })
    expect(await restoreSnapshot(sync('a'), ok(row(1)), live)).toEqual({ rows: [row(1)], issue: null })
  })
});