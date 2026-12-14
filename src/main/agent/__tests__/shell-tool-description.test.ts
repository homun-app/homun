// C1 (fase comandi leggibili): run-command espone `description` facoltativa
// nello schema e la salva ripulita in shell_jobs (NULL quando assente), sia in
// foreground sia in background.
import { describe, expect, it, beforeAll, afterAll, vi } from 'vitest'
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../../test-tmp'

const tmpRoot = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-shell-tool-desc-'))

vi.mock('../../vault', () => ({
  revealSecret: async () => null,
  listSecretNames: () => []
}))

const store = await import('../../store/db')
store.setDataDir(tmpRoot)
const db = store.db()
store.setSetting('sandbox.mode', 'host')
const { shellDefs, runCommandTool } = await import('../tools/shell')

beforeAll(() => {
  mkdirSync(join(tmpRoot, 'box', 'home', 'bot-c1'), { recursive: true })
})

afterAll(() => {
  try { db.close() } catch { /* noop */ }
  rmSync(tmpRoot, { recursive: true, force: true })
})

const dummyCtx = {
  turnId: 't1',
  untrusted: false,
  agent: { id: 'bot-c1', name: 'Bot C1' }
} as never

describe('C1: strumento run-command e salvataggio di description', () => {
  it('dichiara `description` nello schema come stringa facoltativa e la descrive nel prompt dello strumento', () => {
    const def = shellDefs.find((d) => d.name === 'run-command')!
    expect(def).toBeDefined()
    expect(def.description).toContain('Always give `description`')
    expect(def.description).toContain("Scarica l'annuncio della moto")
    // tappa 2: accorciando la descrizione era sparita la guida dei comandi lunghi —
    // sta di nuovo nello strumento, e la descrizione resta nei 320 caratteri
    expect(def.description).toContain('Long commands (builds, tests, downloads): background: true returns a shellId at once; await_shell reads the outcome.')
    expect(def.description.length).toBeLessThanOrEqual(320)
    const props = (def.parameters as { properties: Record<string, { type: string }>; required: string[] }).properties
    const req = (def.parameters as { required: string[] }).required
    expect(props.description?.type).toBe('string')
    expect(req).toEqual(['command'])
  })

  it('salva la descrizione ripulita in foreground e NULL quando assente', async () => {
    await runCommandTool('bot-c1', 'run-command', {
      command: 'echo fg-con-desc',
      description: '  Verifica lo stato\ndel progetto  '
    }, dummyCtx)

    await runCommandTool('bot-c1', 'run-command', {
      command: 'echo fg-senza-desc'
    }, dummyCtx)

    const rows = db.prepare('SELECT command, description FROM shell_jobs WHERE agent_id = ? ORDER BY rowid ASC').all('bot-c1') as Array<{ command: string; description: string | null }>
    expect(rows.find((r) => r.command === 'echo fg-con-desc')?.description).toBe('Verifica lo stato del progetto')
    expect(rows.find((r) => r.command === 'echo fg-senza-desc')?.description).toBeNull()
  })

  it('salva la descrizione ripulita in background e NULL quando vuota', async () => {
    const r1 = await runCommandTool('bot-c1', 'run-command', {
      command: 'echo bg-con-desc',
      description: 'Scarica le immagini della moto',
      background: true
    }, dummyCtx)
    const id1 = (r1.meta as { shellId?: string })?.shellId
    expect(id1).toBeTruthy()

    const r2 = await runCommandTool('bot-c1', 'run-command', {
      command: 'echo bg-vuota',
      description: '   \n  ',
      background: true
    }, dummyCtx)
    const id2 = (r2.meta as { shellId?: string })?.shellId
    expect(id2).toBeTruthy()

    const row1 = db.prepare('SELECT description FROM shell_jobs WHERE id = ?').get(id1!) as { description: string | null }
    const row2 = db.prepare('SELECT description FROM shell_jobs WHERE id = ?').get(id2!) as { description: string | null }
    expect(row1.description).toBe('Scarica le immagini della moto')
    expect(row2.description).toBeNull()
  })
})
