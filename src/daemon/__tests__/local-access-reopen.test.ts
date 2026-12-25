import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { TEST_TMP_BASE } from '../../test-tmp'
import type { JobWorker } from '../worker'

async function open(dir: string, home: string) {
  vi.resetModules()
  const store = await import('../../main/store/db')
  store.setDataDir(dir)
  const db = store.db()
  const linked = await import('../../main/agent/linked-folders')
  linked.setFolderBoundaryContextForTests({ home, dataDir: dir, realpath: p => realpathSync.native(p) })
  const { buildApiMethods } = await import('../api')
  const api = buildApiMethods(vi.fn(), { poke: vi.fn() } as unknown as JobWorker)
  const { readMacFile } = await import('../../main/agent/file-read')
  const { extractDocument } = await import('../../main/agent/file-extract')
  const { prepareFileWrite, runFileWrite } = await import('../../main/agent/file-write')
  const { check } = await import('../../main/agent/permissions')
  const extract = vi.fn(extractDocument)
  return {
    store, db, extract, prepareFileWrite, runFileWrite,
    read: (id: string, path: string) => readMacFile(id, { percorso: path }, { extract }),
    gate: (id: string) => check('use-app', { action: 'open_app', app: 'Fixture' }, id),
    rpc: (method: string, ...args: unknown[]) => api[method]!(args)
  }
}

it('does not report success for a retained grant and enforces revocation across reopen', async () => {
  const temp = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-local-reopen-'))
  const home = join(realpathSync.native(temp), 'home')
  const dir = join(home, 'data')
  const folder = join(home, 'Projects')
  mkdirSync(folder, { recursive: true })
  const path = join(folder, 'example.txt')
  writeFileSync(path, 'local fixture')
  const write = { percorso: join(folder, 'new.txt'), contenuto: 'other' }
  let s = await open(dir, home)
  try {
    const a = s.store.createAgent('One').id
    const b = s.store.createAgent('Two').id
    expect((await s.read(a, path)).ok).toBe(false)
    expect(s.extract).not.toHaveBeenCalled()
    expect((await s.gate(a)).kind).toBe('ask')
    for (const id of [a, b]) {
      s.rpc('agent-folders:add', id, folder)
      expect((await s.read(id, path)).output).toContain('local fixture')
      expect((await s.prepareFileWrite(id, write)).ok).toBe(false)
      s.store.addGrant('use-app', 'app:Fixture', undefined, Date.now() + 600000, id)
      expect(await s.gate(id)).toMatchObject({ kind: 'allow', via: 'grant' })
    }
    s.rpc('agent-folders:set-mode', a, folder, 'write')
    const pre = await s.prepareFileWrite(a, write)
    if (!pre.ok) throw Error(pre.error)
    const grant = s.store.listGrants().find(g => g.agentId === a)!
    s.db.exec('CREATE TEMP TRIGGER ignore_delete BEFORE DELETE ON grants BEGIN SELECT RAISE(IGNORE); END')
    expect(s.rpc('grants:revoke', grant.id)).toEqual({ ok: false })
    expect((await s.gate(a)).kind).toBe('allow')
    s.db.exec('DROP TRIGGER ignore_delete')
    expect(s.rpc('grants:revoke', grant.id)).toEqual({ ok: true })
    expect(s.rpc('agent-folders:remove', a, folder)).toEqual({ ok: true })
    s.db.close()
    s = await open(dir, home)
    expect((await s.gate(a)).kind).toBe('ask')
    expect((await s.read(a, path)).ok).toBe(false)
    expect(s.extract).not.toHaveBeenCalled()
    expect((await s.runFileWrite(a, pre.plan, write)).written).toBe(false)
    expect(existsSync(write.percorso)).toBe(false)
    expect(await s.gate(b)).toMatchObject({ kind: 'allow', via: 'grant' })
    expect((await s.read(b, path)).output).toContain('local fixture')
  } finally {
    s.db.close()
    rmSync(temp, { recursive: true, force: true })
  }
}, 30000)
