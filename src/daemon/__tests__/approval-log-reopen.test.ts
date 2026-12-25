import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import type { ApprovalLogRow } from '../../shared/types'
import { TEST_TMP_BASE } from '../../test-tmp'
import type { JobWorker } from '../worker'

async function open(dir: string) {
  vi.resetModules()
  const store = await import('../../main/store/db')
  store.setDataDir(dir)
  const db = store.db()
  const center = await import('../../main/store/approvals-center')
  const { setApprovalStatus } = await import('../../main/agent/loop')
  const { approvalsMethods } = await import('../api/approvals')
  const { createApiContext } = await import('../api/context')
  const emit = vi.fn()
  const api = approvalsMethods(createApiContext(emit, { poke: vi.fn() } as unknown as JobWorker))
  return {
    store, db, center, setApprovalStatus, emit,
    resolve: api['approvals:resolve']!,
    log: async () => await api['approvals:log']!([200]) as ApprovalLogRow[]
  }
}

it('keeps the newest 200 mixed decisions across reopen and ignores late replies', async () => {
  const dir = mkdtempSync(join(TEST_TMP_BASE, 'audit-reopen-'))
  let session = await open(dir)
  try {
    const { store, db, center, setApprovalStatus, resolve, emit } = session
    const agentId = store.createAgent('Alfa', '').id
    const tool = 'run-command'
    const insert = db.prepare(`INSERT INTO approvals(id,agent_id,tool,input,status,created_at,decided_at,decision)
      VALUES(?,?,?,'{}','allowed',1,2,'allow')`)
    for (let i = 0; i < 201; i++) insert.run('old-' + String(i).padStart(3, '0'), agentId, tool)
    for (const id of ['allow', 'deny', 'expired', 'legacy', 'pending']) {
      const entry = store.appendEntry({ agentId, kind: 'approval', role: 'system', content: id,
        meta: { approvalId: id, tool, status: 'pending', input: {} } })
      center.recordPendingApproval({ id, agentId, tool, input: {}, entryId: entry.id })
      if (id === 'pending') continue
      if (id === 'legacy') {
        db.prepare("UPDATE approvals SET status='allowed' WHERE id=?").run(id)
        continue
      }
      if (id !== 'expired') resolve([agentId, id, id, 'once', 'center'])
      setApprovalStatus(agentId, entry.id, id === 'allow' ? 'allowed' : id === 'deny' ? 'denied' : 'expired', emit)
    }
    const call = store.appendEntry({ agentId, kind: 'tool-call', role: 'assistant', content: tool })
    center.recordAutoAllow(db, { agentId, tool, entryId: call.id, at: Date.now(), allowedBy: 'rule test' })
    const rows = await session.log()
    expect(rows).toHaveLength(200)
    expect(rows.find(r => r.key === 'legacy')).toMatchObject({ legacy: true, decision: null })
    expect(rows.some(r => r.key === 'pending')).toBe(false)
    expect(rows.find(r => r.kind === 'auto')).toMatchObject({ allowedBy: 'rule test' })
    expect(rows.at(-1)?.key).toBe('old-006')
    for (const decision of ['allow', 'deny', 'expired']) {
      expect(rows.find(r => r.key === decision)).toMatchObject({
        agentId, botName: 'Alfa', decision, phrase: decision,
        ...(decision === 'expired' ? { via: 'expired' } : { via: 'center', mode: 'once' })
      })
    }
    for (let n = 0; n < 2; n++) {
      session.db.close()
      session = await open(dir)
      expect(await session.log()).toEqual(rows)
      expect(session.db.prepare('SELECT count(*) AS n FROM grants').get()).toMatchObject({ n: 0 })
      if (!n) {
        for (const id of ['allow', 'deny', 'expired']) {
          session.resolve([agentId, id, id === 'allow' ? 'deny' : 'allow', 'always', 'chat'])
        }
        expect(session.emit).not.toHaveBeenCalled()
      }
    }
  } finally {
    if (session.db.isOpen) session.db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

it('records only explicit revocations once, without grant targets or extension names', async () => {
  const dir = mkdtempSync(join(TEST_TMP_BASE, 'audit-revoke-'))
  let session = await open(dir)
  try {
    const { store, db } = session
    const agentId = store.createAgent('Alfa', '').id
    const { permissionsMethods } = await import('../api/permissions')
    const { createApiContext } = await import('../api/context')
    const rpc = permissionsMethods(createApiContext(vi.fn(), { poke: vi.fn() } as unknown as JobWorker))
    store.addGrant('run-command', 'hidden-command', undefined, undefined, agentId)
    rpc['permissions:grant-server-reads']!(['hidden-service'])
    const gate = await import('../../main/agent/permissions')
    const annotations = () => ({ catalogServer: false, annotations: { readOnlyHint: true } })
    const readTool = 'mcp__hidden-service__list'
    gate.setMcpAnnotationsLookup(annotations)
    expect(await gate.check(readTool, {}, agentId)).toMatchObject({ kind: 'allow', via: 'grant' })
    store.addGrant('use-app', 'hidden-expired', undefined, Date.now() - 10)
    const grants = store.listGrants()
    expect(grants).toHaveLength(2)
    for (const grant of grants) {
      rpc['grants:revoke']!([grant.id])
      rpc['grants:revoke']!([grant.id])
    }
    expect(store.listGrants()).toHaveLength(0)
    const rows = await session.log()
    expect(rows).toHaveLength(2)
    expect(rows).toContainEqual(expect.objectContaining({ decision: 'revoked', tool: 'command', agentId, botName: 'Alfa' }))
    expect(rows).toContainEqual(expect.objectContaining({ decision: 'revoked', tool: 'read', agentId: '' }))
    expect(JSON.stringify(rows)).not.toContain('hidden-')
    db.close()
    session = await open(dir)
    expect(await session.log()).toEqual(rows)
    expect(session.store.listGrants()).toEqual([])
    const reopened = await import('../../main/agent/permissions')
    reopened.setMcpAnnotationsLookup(annotations)
    expect(await reopened.check(readTool, {}, agentId)).toMatchObject({ kind: 'ask' })
  } finally {
    if (session.db.isOpen) session.db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

it('retains the original consent and use, bounds revocations and rolls back an incomplete write', async () => {
  const dir = mkdtempSync(join(TEST_TMP_BASE, 'audit-limit-'))
  const session = await open(dir)
  try {
    const { store, db, center, setApprovalStatus, resolve, emit } = session
    const agentId = store.createAgent('Alfa', '').id
    const tool = 'run-command'
    const id = 'approved'
    const card = store.appendEntry({ agentId, kind: 'approval', role: 'system', content: 'Alfa',
      meta: { approvalId: id, tool, status: 'pending', input: {} } })
    center.recordPendingApproval({ id, agentId, tool, input: {}, entryId: card.id })
    resolve([agentId, id, 'allow', 'always', 'center'])
    setApprovalStatus(agentId, card.id, 'allowed', emit)
    store.addGrant(tool, 'example', undefined, undefined, agentId)
    const grant = store.listGrants()[0]!
    const entry = store.appendEntry({ agentId, kind: 'tool-call', role: 'assistant', content: tool })
    center.recordAutoAllow(db, { agentId, tool, entryId: entry.id, at: Date.now(), allowedBy: 'grant ' + grant.id })
    db.exec("CREATE TRIGGER fail_log BEFORE INSERT ON grant_revocations BEGIN SELECT RAISE(ABORT, 'log unavailable'); END")
    expect(() => store.removeGrant(grant.id)).toThrow('log unavailable')
    expect(store.listGrants()).toEqual([grant])
    db.exec('DROP TRIGGER fail_log')
    store.removeGrant(grant.id)
    expect((await session.log()).map(row => row.decision).sort()).toEqual(['allow', 'auto', 'revoked'])
    for (let n = 0; n < 201; n++) {
      store.addGrant(tool, 'example', undefined, undefined, agentId)
      store.removeGrant(store.listGrants()[0]!.id)
    }
    expect(db.prepare('SELECT count(*) AS n FROM grant_revocations').get()).toMatchObject({ n: 200 })
    expect(db.prepare('SELECT * FROM grant_revocations WHERE grant_id=?').get(grant.id)).toBeUndefined()
  } finally {
    session.db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
