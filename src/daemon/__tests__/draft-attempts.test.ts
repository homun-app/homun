import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TEST_TMP_BASE } from '../../test-tmp'

async function open(dir: string) {
  vi.resetModules()
  const store = await import('../../main/store/db')
  store.setDataDir(dir)
  const connection = store.db()
  const delivery = await import('../../main/store/delivery')
  const { approvalLog } = await import('../../main/store/approvals-center')
  return { store, connection, delivery, approvalLog }
}

let dir: string
let h: Awaited<ReturnType<typeof open>>
beforeEach(async () => {
  dir = mkdtempSync(join(TEST_TMP_BASE, 'draft-attempts-'))
  h = await open(dir)
})
afterEach(() => {
  if (h?.connection.isOpen) h.connection.close()
  rmSync(dir, { recursive: true, force: true })
})

async function reopen() {
  h.connection.close()
  h = await open(dir)
}

const agent = 'synthetic-drafts'
const tool = 'mcp__mail__send_message'
const args = { to: 'private-recipient@example.invalid', subject: 'PRIVATE-SUBJECT', body: 'PRIVATE-BODY' }
const sendResult = 'PRIVATE-RESULT'
const firstConsent = 1_700_000_000_001
const nextConsent = firstConsent + 100

function fixture() {
  const requestRoot = h.store.appendEntry({ agentId: agent, kind: 'message', role: 'user', content: 'PRIVATE-REQUEST' }).id
  const meta = {
    requestRoot, status: 'pending',
    message: { type: 'draft', channel: 'email', ...args, via: { tool, args } }
  }
  const entryId = h.store.appendEntry({
    agentId: agent, kind: 'send-message', role: 'assistant', content: 'PRIVATE-PHRASE', meta
  }).id
  const operation = h.delivery.draftOperation(tool, args)
  const card = (): string => String(h.connection.prepare('SELECT meta FROM entries WHERE id=?').get(entryId)?.meta)
  const receipt = () => h.delivery.effectState(h.connection, requestRoot, operation)
  const manual = (manualConfirmedAt: number) => {
    const expected = card()
    const next = { ...JSON.parse(expected), manualConfirmedAt }
    return {
      claim: () => h.delivery.claimDraft(h.connection, entryId, agent, expected, next),
      refuse: () => h.delivery.settleManualDraft(h.connection, entryId, agent, JSON.stringify(next), { status: 'refused' }),
      confirm: () => h.delivery.settleManualDraft(h.connection, entryId, agent, JSON.stringify(next), { status: 'sent', sendResult })
    }
  }
  const automatic = (basis: 'rule' | 'request') => ({
    claim: () => h.delivery.claimDraft(h.connection, entryId, agent, JSON.stringify(meta), meta,
      { root: requestRoot, operation, basis }),
    confirm: () => h.delivery.completeAutomaticDraft(h.connection, entryId, agent, meta, operation,
      { autoBasis: basis, ruleMatched: 'PRIVATE-RULE', reason: 'PRIVATE-REASON', sendResult })
  })
  return { requestRoot, entryId, card, receipt, manual, automatic }
}

function log() {
  const rows = h.approvalLog()
  const persisted = h.connection.prepare('SELECT * FROM draft_attempts').all()
  expect(JSON.stringify([rows, persisted])).not.toMatch(/PRIVATE-|private-recipient|example\.invalid/i)
  expect(rows).toHaveLength(persisted.length)
  expect(new Set(rows.map(r => r.key)).size).toBe(rows.length)
  for (const row of rows) expect(row).toMatchObject({ kind: 'draft', agentId: agent, decision: null })
  return rows.map(row => row.draft)
}

it('keeps an uncertain manual dispatch locked and preserves refusal and retry as two separate attempts', async () => {
  const f = fixture()
  const ids = { requestRoot: f.requestRoot, entryId: f.entryId }
  const first = f.manual(firstConsent)
  expect(log()).toEqual([])
  expect(first.claim()).toBe(true)
  await reopen()
  expect(f.receipt()).toBe('uncertain')
  expect(f.manual(nextConsent).claim()).toBe(false)
  expect(log()).toMatchObject([{ ...ids, basis: 'manual', confirmedAt: firstConsent, outcome: 'uncertain', settledAt: null }])
  expect(first.refuse()).toBe(true)
  await reopen()
  expect(f.receipt()).toBeUndefined()
  expect(JSON.parse(f.card())).toMatchObject({ status: 'error', dispatchPending: false })
  expect(JSON.parse(f.card()).manualConfirmedAt).toBeUndefined()
  expect(log()).toMatchObject([{ ...ids, basis: 'manual', confirmedAt: firstConsent, outcome: 'refused', settledAt: expect.any(Number) }])
  const refused = log()[0]
  const retry = f.manual(nextConsent)
  expect(retry.claim()).toBe(true)
  expect(first.confirm()).toBe(false)
  expect(f.receipt()).toBe('uncertain')
  expect(retry.confirm()).toBe(true)
  await reopen()
  expect(f.receipt()).toBe('confirmed')
  expect(JSON.parse(f.card()).status).toBe('sent')
  const rows = log()
  expect(rows).toHaveLength(2)
  expect(rows).toContainEqual(refused)
  expect(rows).toContainEqual(expect.objectContaining({
    ...ids, basis: 'manual', confirmedAt: nextConsent, outcome: 'confirmed', settledAt: expect.any(Number)
  }))
})

it.each(['rule', 'request'] as const)('retains the automatic %s basis without inventing a manual confirmation', async basis => {
  const f = fixture()
  const attempt = f.automatic(basis)
  const expected = { requestRoot: f.requestRoot, entryId: f.entryId, basis, confirmedAt: null }
  expect(attempt.claim()).toBe(true)
  await reopen()
  expect(log()).toMatchObject([{ ...expected, outcome: 'uncertain', settledAt: null }])
  expect(f.receipt()).toBe('uncertain')
  attempt.confirm()
  await reopen()
  expect(log()).toMatchObject([{ ...expected, outcome: 'confirmed', settledAt: expect.any(Number) }])
  expect(f.receipt()).toBe('confirmed')
  expect(JSON.parse(f.card())).toMatchObject({ status: 'sent', autoApproved: true, autoBasis: basis })
})

it('records missing provenance as unknown without inventing consent or a request root', async () => {
  const meta = { status: 'pending', message: { type: 'draft', channel: 'email', ...args, via: { tool, args } } }
  const entryId = h.store.appendEntry({ agentId: agent, kind: 'send-message', role: 'assistant', content: 'PRIVATE-PHRASE', meta }).id
  expect(h.delivery.claimDraft(h.connection, entryId, agent, JSON.stringify(meta), meta)).toBe(true)
  await reopen()
  expect(log()).toMatchObject([{ entryId, requestRoot: null, basis: 'unknown', confirmedAt: null, outcome: 'uncertain', settledAt: null }])
})

// The card, effect receipt and history must commit together.
function ignoreWrite(action: 'INSERT' | 'UPDATE', write: () => boolean | void) {
  h.connection.exec(`CREATE TEMP TRIGGER reject_attempt BEFORE ${action} ON draft_attempts
    BEGIN SELECT RAISE(IGNORE); END`)
  try {
    if (action === 'INSERT') expect(write()).toBe(false)
    else expect(write).toThrow('Draft attempt changed')
  } finally {
    h.connection.exec('DROP TRIGGER reject_attempt')
  }
}

it.each(['manual', 'automatic'])('rolls back the %s reservation when INSERT is ignored', async mode => {
  const f = fixture()
  const before = f.card()
  const attempt = mode === 'manual' ? f.manual(firstConsent) : f.automatic('rule')
  ignoreWrite('INSERT', attempt.claim)
  await reopen()
  expect(f.card()).toBe(before)
  expect(f.receipt()).toBeUndefined()
  expect(log()).toEqual([])
  expect(attempt.claim()).toBe(true)
  expect(f.receipt()).toBe('uncertain')
  expect(log()).toHaveLength(1)
})

it.each(['manual', 'refusal', 'automatic'])('rolls back %s settlement when UPDATE is ignored', async mode => {
  const f = fixture()
  const manual = f.manual(firstConsent)
  const automatic = f.automatic('request')
  expect((mode === 'automatic' ? automatic : manual).claim()).toBe(true)
  const finish = mode === 'automatic' ? automatic.confirm : mode === 'refusal' ? manual.refuse : manual.confirm
  const before = f.card()
  const uncertain = log()
  expect(uncertain).toMatchObject([{ outcome: 'uncertain', settledAt: null }])
  ignoreWrite('UPDATE', finish)
  await reopen()
  expect(f.card()).toBe(before)
  expect(f.receipt()).toBe('uncertain')
  expect(log()).toEqual(uncertain)
  expect(f.manual(nextConsent).claim()).toBe(false)
  finish()
  expect(f.receipt()).toBe(mode === 'refusal' ? undefined : 'confirmed')
  expect(log()).toMatchObject([{ outcome: mode === 'refusal' ? 'refused' : 'confirmed', settledAt: expect.any(Number) }])
})
