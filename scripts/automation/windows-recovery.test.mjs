import assert from 'node:assert/strict'
import { test } from 'node:test'
import { captureRecovery } from './windows-recovery.mjs'

const SECRET = 's3cr3t-Ω-🔑-payload'
const user = (id, content) => ({ kind:'message', role:'user', id, content })
const reply = (id, content) => ({ kind:'send-message', role:'assistant', id, content, meta:{ final:true } })
const snapshot = () => ({
  entries: [user(1, 'first question Ω 🔑'), reply(2, 'first answer'),
    { kind:'tool-call', role:'assistant', id:3, content:'boilerplate' },
    user(4, 'second question'), reply(5, 'second answer'), user(6, 'third question')],
  notes: [{ id:'mem-b', body:'memory β' }, { id:7, body:'memory seven' }],
  folders: []
})
const digest = ({ entries, notes, folders }) => captureRecovery(entries, notes, folders)

test('replay: same snapshot, same opaque digest; unrelated entries are ignored', () => {
  const s = snapshot()
  const first = digest(s)
  assert.match(first, /^[0-9a-f]{64}$/)
  assert.equal(digest(snapshot()), first)
  s.entries[2].content = 'changed'
  s.entries.push({ kind:'send-message', role:'assistant', id:9, content:'draft', meta:{ final:false } })
  assert.equal(digest(s), first)
})

test('lost: a missing turn changes the digest; an incomplete transcript is rejected', () => {
  const full = digest(snapshot())
  const s = snapshot()
  s.entries.pop()
  assert.notEqual(digest(s), full)
  s.entries.pop()
  assert.throws(() => digest(s), /final replies/)
})

test('duplicated: a turn or a memory with a repeated id is rejected', () => {
  const s = snapshot()
  s.entries.push({ ...s.entries[0] })
  assert.throws(() => digest(s), /Duplicate turn ids/)
  s.entries.pop()
  s.notes.push({ ...s.notes[0] })
  assert.throws(() => digest(s), /Duplicate memory ids/)
})

test('reordered turns: order is part of the digest', () => {
  const s = snapshot()
  assert.notEqual(digest({ ...s, entries: [...s.entries].reverse() }), digest(s))
})

test('Unicode: content is digested byte-exact, never normalised', () => {
  const s = snapshot()
  s.notes[0].body = 'caf\u00e9'
  const composed = digest(s)
  s.notes[0].body = 'cafe\u0301'
  assert.notEqual(digest(s), composed)
})

test('mutated notes: a changed or lost body changes the digest, order does not', () => {
  const s = snapshot()
  const base = digest(s)
  assert.equal(digest({ ...s, notes: [...s.notes].reverse() }), base)
  s.notes[1].body += '!'
  assert.notEqual(digest(s), base)
  s.notes.pop()
  assert.notEqual(digest(s), base)
})

test('reappearing folders: a linked folder rejects the snapshot', () => {
  const s = snapshot()
  const before = digest(s)
  s.folders.push('C:\\Users\\synthetic\\Documents')
  assert.throws(() => digest(s), /Linked folders/)
  s.folders.pop()
  assert.equal(digest(s), before)
})

test('privacy: rejections never carry snapshot data', () => {
  const s = snapshot()
  const bad = [
    [SECRET, s.notes, []], [s.entries, s.notes, [SECRET]],
    [[user(0, SECRET), reply(2, SECRET), user(3, SECRET), reply(4, SECRET)], s.notes, []],
    [[user(1, SECRET), user(1, SECRET), reply(3, SECRET), reply(4, SECRET)], s.notes, []],
    [[reply(1, SECRET), reply(2, SECRET)], s.notes, []],
    [[user(1, SECRET), user(2, SECRET)], s.notes, []],
    [s.entries, [], []], [s.entries, [{ id:'  ', body:SECRET }], []],
    [[...s.entries,null], s.notes, []], [s.entries, new Array(1), []], [s.entries, [{ id: SECRET, body: '' }], []],
    [s.entries, [{ id: 1, body: SECRET }, { id: 1, body: SECRET }], []]
  ]
  for (const [entries, notes, folders] of bad)
    assert.throws(() => captureRecovery(entries, notes, folders), err =>
      ![err.message, err.stack, JSON.stringify(err)].some(text => text.includes(SECRET)))
})
