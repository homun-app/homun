// fase comandi-mac (CM-B): l'ambito di «Consenti sempre» ('bot' | 'all') passa
// dall'RPC approvals:resolve a loop.resolveApproval — la via di oggi della
// risposta di una card (preload → api → resolveApproval → grantStanding),
// senza una seconda strada. Senza ambito, o con uno sconosciuto, resta il
// bot della card; gli altri modi non lo portano.
import { describe, expect, it, beforeAll, afterAll, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../test-tmp'

const { setDataDir, dataDir, db, createAgent, appendEntry } = await import('../../main/store/db')
const loop = await import('../../main/agent/loop')
const { buildApiMethods } = await import('../api')
import type { JobWorker } from '../worker'

let dir = ''
const api: Record<string, (p: unknown[]) => unknown> = buildApiMethods(() => undefined, { poke: () => undefined } as unknown as JobWorker)

beforeAll(() => {
  dir = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-ambito-sempre-'))
  setDataDir(dir)
  dataDir()
  db()
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

/** Una card di comando_mac in attesa, come la lascia il loop. */
const card = (): { agentId: string; approvalId: string } => {
  const a = createAgent('Competitoor', '')
  const approvalId = `ap-${a.id}-${Math.random().toString(36).slice(2)}`
  appendEntry({ agentId: a.id, kind: 'approval', role: 'system', content: 'comando_mac: git status requires approval', meta: { approvalId, tool: 'comando_mac', status: 'pending', input: { command: 'git status' } } })
  return { agentId: a.id, approvalId }
}

describe('fase comandi-mac (CM-B): l’ambito di «Consenti sempre» passa dall’RPC approvals:resolve a resolveApproval', () => {
  const resolve = vi.spyOn(loop, 'resolveApproval').mockImplementation(() => undefined)
  afterAll(() => resolve.mockRestore())

  const ultima = (): unknown[] => resolve.mock.calls.at(-1) ?? []

  it('«per tutti i bot»: il modo always arriva con l’ambito all', () => {
    const c = card()
    api['approvals:resolve']([c.agentId, c.approvalId, 'allow', 'always', 'chat', 'all'])
    expect(ultima()).toEqual([c.agentId, c.approvalId, 'allow', 'always', 'all'])
  })

  it('«anche nelle routine» arriva con il suo ambito', () => {
    for (const scope of ['bot-routines', 'all-routines']) {
      const c = card()
      api['approvals:resolve']([c.agentId, c.approvalId, 'allow', 'always', 'chat', scope])
      expect(ultima()).toEqual([c.agentId, c.approvalId, 'allow', 'always', scope])
    }
  })

  it('senza ambito (le card di oggi): always resta del bot', () => {
    const c = card()
    api['approvals:resolve']([c.agentId, c.approvalId, 'allow', 'always', 'center'])
    expect(ultima()).toEqual([c.agentId, c.approvalId, 'allow', 'always', 'bot'])
  })

  it('un ambito sconosciuto non allarga niente: resta il bot', () => {
    const c = card()
    api['approvals:resolve']([c.agentId, c.approvalId, 'allow', 'always', 'chat', 'everyone'])
    expect(ultima()).toEqual([c.agentId, c.approvalId, 'allow', 'always', 'bot'])
  })

  it('gli altri modi (una volta, il turno) non portano l’ambito', () => {
    for (const mode of ['once', 'turn', 'minutes10']) {
      const c = card()
      api['approvals:resolve']([c.agentId, c.approvalId, 'allow', mode, 'chat', 'all'])
      expect(ultima().slice(0, 4), mode).toEqual([c.agentId, c.approvalId, 'allow', mode])
      expect(ultima()[4], mode).toBeUndefined()
    }
  })
})
