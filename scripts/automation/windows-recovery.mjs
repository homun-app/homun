// Opaque digest of a recovered Windows profile across cold starts:
// synthetic transcript turns (in order) and memories (sorted by id). Pure
// data only; the caller owns every filesystem read. Errors never echo data.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'

const nonEmpty = text => typeof text === 'string' && text.trim().length > 0
const memoryId = id => nonEmpty(id) || Number.isSafeInteger(id)
const memoryKey = id => (typeof id === 'number' ? 'n' : 's') + id

export function captureRecovery(entries, notes, folders) {
  assert.ok(Array.isArray(entries) && Array.isArray(notes) && Array.isArray(folders), 'Malformed snapshot')
  assert.ok(folders.length === 0, 'Linked folders present')
  assert.ok(Array.from(entries).every(e => typeof e?.kind === 'string'), 'Malformed entry')
  const turns = entries.filter(e => (e?.kind === 'message' && e?.role === 'user') ||
    (e?.kind === 'send-message' && e?.role === 'assistant' && e?.meta?.final === true))
  assert.ok(turns.every(e => Number.isSafeInteger(e.id) && e.id > 0 && nonEmpty(e.content)), 'Malformed turn')
  assert.ok(new Set(turns.map(e => e.id)).size === turns.length, 'Duplicate turn ids')
  assert.ok(turns.filter(e => e.role === 'user').length >= 2, 'Missing synthetic user turns')
  assert.ok(turns.filter(e => e.role === 'assistant').length >= 2, 'Missing synthetic final replies')
  assert.ok(notes.length > 0 && Array.from(notes).every(n => nonEmpty(n?.body) && memoryId(n?.id)), 'Malformed memory')
  assert.ok(new Set(notes.map(n => memoryKey(n.id))).size === notes.length, 'Duplicate memory ids')
  const memory = [...notes].sort((a, b) => memoryKey(a.id) < memoryKey(b.id) ? -1 : 1)
  // JSON keeps numbers and strings apart, so the layout is unambiguous.
  const stable = JSON.stringify(['windows-recovery',
    turns.map(({ id, role, content }) => [id, role, content]), memory.map(({ id, body }) => [id, body])])
  return createHash('sha256').update(stable).digest('hex')
}
