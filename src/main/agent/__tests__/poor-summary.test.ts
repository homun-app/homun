// A summary replaces the turns it covers for the model: a poor one must not.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../../test-tmp'

const { setDataDir, dataDir, appendEntry, getEntries, setSetting } = await import('../../store/db')
const { maybeCompactHistory } = await import('../compaction')
const { buildMessages } = await import('../history')

let root: string
beforeAll(() => {
  root = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-poor-summary-'))
  setDataDir(root)
  dataDir()
  setSetting('contextBudgetTokens', { 'p/m': 4_000 })
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

const FULL = 'Facts: the client is Rossi, the discount is 12%. '.repeat(20)
const chat = (agentId: string, tag: string, turns: number) => {
  for (let i = 0; i < turns; i++) {
    appendEntry({ agentId, kind: 'message', role: 'user', content: `${tag}-${i} ` + 'a'.repeat(300) })
    appendEntry({ agentId, kind: 'message', role: 'assistant', content: 'answer ' + 'b'.repeat(300) })
  }
}
const compact = (agentId: string, reply: string) => maybeCompactHistory(agentId, 'p', 'm', async () => reply, () => undefined)
const summaries = (agentId: string) => getEntries(agentId).filter(e => e.kind === 'summary')
const seen = (agentId: string) => JSON.stringify(buildMessages('S', getEntries(agentId), undefined, { maxMessages: 500 }))

describe('poor summaries', () => {
  it.each(['OK.', 'Non posso riassumere questa conversazione.'])('keeps the original turns after "%s", then accepts a real summary some turns later', async reply => {
    const agentId = 'first_' + reply.length
    chat(agentId, 'turn', 25)
    const before = seen(agentId)
    expect(await compact(agentId, reply)).toBe(false)
    expect(summaries(agentId)).toHaveLength(0)
    expect(seen(agentId)).toBe(before)
    expect(before).toContain('turn-0 ')
    // The same model is not paid again on every turn.
    let calls = 0
    const retry = (model: string) => maybeCompactHistory(agentId, 'p', model, async () => { calls++; return FULL }, () => undefined)
    chat(agentId, 'later', 4)
    expect(await retry('m')).toBe(false)
    expect(calls).toBe(0)
    chat(agentId, 'last', 1)
    expect(await retry('m')).toBe(true)
    expect(calls).toBe(1)
    expect(seen(agentId)).not.toContain('turn-0 ')
  })

  it('does not let a much shorter summary replace a rich one', async () => {
    const agentId = 'second'
    chat(agentId, 'old', 25)
    expect(await compact(agentId, FULL)).toBe(true)
    chat(agentId, 'new', 25)
    const before = seen(agentId)
    expect(await compact(agentId, 'The user and the assistant went on talking about the client and about some prices, then they closed the topic without other news.')).toBe(false)
    expect(summaries(agentId)).toHaveLength(1)
    expect(seen(agentId)).toBe(before)
    expect(before).toContain('the discount is 12%')
    chat(agentId, 'more', 5)
    expect(await compact(agentId, FULL.slice(0, 500))).toBe(true)
  })

  it('accepts a brief summary of a brief chat', async () => {
    const agentId = 'brief'
    setSetting('contextBudgetTokens', { 'p/m': 1_000 })
    chat(agentId, 'turn', 6)
    expect(await compact(agentId, 'Rossi wants 12%.')).toBe(true)
    setSetting('contextBudgetTokens', { 'p/m': 4_000 })
  })
})
