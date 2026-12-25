// B2 (fase beta.4): agents:create (il dialogo «Nuovo») accoda UNA presentazione.
// Il bot creato dal dialogo — SOLO da lì — parte col turno BOT_INTRO se c'è un
// modello utilizzabile; i modelli (agents:create-from-template) e il tool
// create_agent no (quest'ultimo lo prova loop.test.ts). Store reale su
// directory temporanea, providers mockati, nessun LLM, nessuna rete.
import { describe, expect, it, beforeAll, afterAll, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { TEST_TMP_BASE } from '../../test-tmp'
import { join } from 'node:path'

vi.mock('../../main/agent/permissions', () => ({
  check: async () => ({ kind: 'allow', via: 'rule' }),
  grantStanding: async () => undefined,
  targetKey: (tool: string) => tool
}))

vi.mock('../../main/agent/tools', () => ({
  toolDefs: [],
  executeTool: async () => { throw new Error('non chiamato in questi test') }
}))

vi.mock('../../main/agent/providers', () => ({
  getProvider: (id: string) =>
    id === 'ollama'
      ? { id: 'ollama', name: 'Ollama', kind: 'ollama', baseUrl: 'http://x', apiKey: '', enabled: true }
      : undefined,
  modelSupportsTools: async () => ({ ok: true, checked: true })
}))

const { setDataDir, db, listAgents, getAgent, getSetting, saveProviders, setSetting } = await import('../../main/store/db')
const { buildApiMethods } = await import('../api')
import type { JobWorker } from '../worker'

const fakeWorker = { poke: () => undefined, drain: async () => undefined, start: () => undefined, stop: () => undefined } as unknown as JobWorker

let dir: string
let api: Record<string, (p: unknown[]) => unknown>

beforeAll(() => {
  dir = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-intro-'))
  setDataDir(dir)
  setSetting('ui.activeLanguage', 'it')
  db()
  saveProviders([{ id: 'ollama', name: 'Ollama (locale)', kind: 'ollama', baseUrl: 'http://x', apiKey: '', enabled: true, discovered: true }])
  api = buildApiMethods(() => undefined, fakeWorker)
})

afterAll(() => {
  rmSync(dir, { recursive: true, force: true })
})

function introJobsOf(agentId: string) {
  const rows = db().prepare('SELECT kind, payload_json FROM jobs WHERE agent_id = ?').all(agentId) as Array<{ kind: string; payload_json: string }>
  return rows
    .map((r) => ({ kind: r.kind, payload: JSON.parse(r.payload_json) as Record<string, unknown> }))
    .filter((j) => j.payload.initiator === 'BOT_INTRO')
}

describe('B2: agents:create (dialogo) accoda UNA presentazione', () => {
  it('con models.main il bot nasce col nome del dialogo (birthName) e UN job BOT_INTRO', async () => {
    setSetting('models.main', { providerId: 'ollama', model: 'kimi-k3:cloud' })
    const a = (await api['agents:create']!(['Prova', ''])) as { id: string; name: string }
    expect(a.name).toBe('Prova')
    expect(getAgent(a.id)!.birthName).toBe('Prova')
    const jobs = introJobsOf(a.id)
    expect(jobs).toHaveLength(1)
    expect(jobs[0]!.kind).toBe('user-message')
    const text = String(jobs[0]!.payload.text)
    expect(text).toContain('You were just created')
    expect(text).toContain('Prova')
  })

  it('SENI modello utilizzabile non parte nessuna presentazione (la chat resta com\'è)', async () => {
    setSetting('models.main', null)
    const a = (await api['agents:create']!(['SenzaModello', ''])) as { id: string }
    expect(introJobsOf(a.id)).toHaveLength(0)
  })

  it('i MODELLI non accodano presentazioni (hanno il loro kickstart)', async () => {
    setSetting('models.main', { providerId: 'ollama', model: 'kimi-k3:cloud' })
    const t = (await api['agents:create-from-template']!(['inbox-manager'])) as { id: string }
    expect(introJobsOf(t.id)).toHaveLength(0)
    const kickstart = db()
      .prepare('SELECT payload_json FROM jobs WHERE agent_id = ?')
      .all(t.id)
      .map((r) => JSON.parse((r as { payload_json: string }).payload_json) as Record<string, unknown>)
      .filter((p) => p.initiator === 'TEMPLATE_IMPORT')
    expect(kickstart).toHaveLength(1)
  })
})

describe('configured bot creation', () => {
  const avatar = { family: 'pixel', color: 'c7' }
  const create = (...args: unknown[]) => api['agents:create-configured']!(args) as import('../../shared/types').Agent
  it('creates a generic bot with no model turn even with a provider connected', () => {
    setSetting('models.main', { providerId: 'ollama', model: 'test' })
    const agent = create('  Ada  ', '   ', avatar, 'ask', false)
    expect(agent).toMatchObject({ name: 'Ada', description: '', avatar })
    expect(getSetting('approvals.bot.' + agent.id, null)).toBe('ask')
    expect(introJobsOf(agent.id)).toHaveLength(0)
  })
  it('commits permissions and a reviewed role before waking the worker', () => {
    setSetting('models.main', { providerId: 'ollama', model: 'test' })
    const wake = vi.spyOn(fakeWorker, 'poke').mockImplementationOnce(() => {
      const agent = listAgents().find(a => a.name === 'Lilla')!
      expect(getSetting('approvals.bot.' + agent.id, null)).toBe('never')
      expect(agent).toMatchObject({ description: 'Compare prices', avatar })
      expect(introJobsOf(agent.id)).toHaveLength(1)
    })
    try {
      create('Lilla', ' Compare prices ', avatar, 'never', true)
      expect(wake).toHaveBeenCalledOnce()
    } finally { wake.mockRestore() }
  })
  it('leaves nothing behind on invalid input or a failed settings write', () => {
    const before = listAgents()
    expect(() => create('  ', '', avatar, 'ask', false)).toThrow()
    expect(() => create('Ana', '', avatar, 'never', false)).toThrow()
    expect(() => create('Ana', '', avatar, 'other', true)).toThrow()
    expect(() => create('Ana', '', { ...avatar, color: 'bad' }, 'auto', false)).toThrow()
    db().exec("CREATE TEMP TRIGGER fail_bot BEFORE INSERT ON settings WHEN NEW.key LIKE 'approvals.bot.%' BEGIN SELECT RAISE(IGNORE); END")
    try { expect(() => create('Ana', '', avatar, 'auto', false)).toThrow('Incomplete bot settings') }
    finally { db().exec('DROP TRIGGER fail_bot') }
    setSetting('models.main', { providerId: 'ollama', model: 'test' })
    const count = () => db().prepare("SELECT COUNT(*) AS n FROM settings WHERE key LIKE 'approvals.bot.%'").get()
    const previous = count()
    db().exec("CREATE TEMP TRIGGER fail_intro BEFORE INSERT ON jobs BEGIN SELECT RAISE(IGNORE); END")
    try { expect(() => create('Ana', 'Compare', avatar, 'auto', false)).toThrow() }
    finally { db().exec('DROP TRIGGER fail_intro') }
    expect(count()).toEqual(previous)
    expect(listAgents()).toEqual(before)
  })
})
