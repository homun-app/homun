import { afterAll, expect, it, vi } from 'vitest'
import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../../test-tmp'
import { createAgent, setDataDir } from '../../store/db'
import { addAgentFolder, removeAgentFolder } from '../../store/agent-folders'
import { setFolderBoundaryContextForTests } from '../linked-folders'
import { readMacFile } from '../file-read'
import { searchFiles } from '../file-search'
import { extractDocument } from '../file-extract'

const temp = realpathSync.native(mkdtempSync(join(TEST_TMP_BASE, 'sandbot-local-revocation-')))
const dataDir = join(temp, 'data')
const home = join(temp, 'home')
const folder = join(home, 'Projects')
const path = join(folder, 'draft.txt')
mkdirSync(folder, { recursive: true })
writeFileSync(path, 'synthetic content')
setDataDir(dataDir)
setFolderBoundaryContextForTests({ home, dataDir, realpath: p => realpathSync.native(p) })
afterAll(() => {
  setFolderBoundaryContextForTests(null)
  rmSync(temp, { recursive: true, force: true })
})

it('withholds the document when the user disconnects it during extraction', async () => {
  const { id } = createAgent('Reader')
  addAgentFolder(id, folder)
  const result = await readMacFile(id, { percorso: path }, {
    extract: async (...args) => {
      removeAgentFolder(id, folder)
      return extractDocument(...args)
    }
  })
  expect(result.ok).toBe(false)
  expect(JSON.stringify(result)).not.toContain('synthetic content')
})

it('stops before the next search and discards names already returned', async () => {
  const { id } = createAgent('Search')
  addAgentFolder(id, folder)
  const rg = vi.fn(async () => {
    removeAgentFolder(id, folder)
    return { exitCode: 0, stdout: path }
  })
  const mdls = vi.fn(async () => ({ exitCode: 0, stdout: '1' }))
  const result = await searchFiles(id, { query: 'draft', tipo: 'contenuto' }, { rg, mdls, mdfind: mdls })
  expect(rg).toHaveBeenCalledOnce()
  expect(mdls).not.toHaveBeenCalled()
  expect(result.ok).toBe(false)
  expect(JSON.stringify(result)).not.toContain('draft.txt')
})

it('does not resume a pending write after disconnect and reconnect', async () => {
  const { prepareFileWrite, runFileWrite } = await import('../file-write')
  const { id } = createAgent('Writer')
  addAgentFolder(id, folder, 'write', 1)
  const input = { percorso: join(folder, 'reply.txt'), contenuto: 'updated' }
  const pre = await prepareFileWrite(id, input)
  if (!pre.ok) throw Error(pre.error)
  removeAgentFolder(id, folder)
  addAgentFolder(id, folder, 'write', 1)
  expect((await runFileWrite(id, pre.plan, input)).written).toBe(false)
  const fresh = await prepareFileWrite(id, input)
  if (!fresh.ok) throw Error(fresh.error)
  expect((await runFileWrite(id, fresh.plan, input)).written).toBe(true)
})

it('stops an active extraction worker on disconnect and starts a fresh session on relink', async () => {
  const { runExtraction } = await import('../worker-runner')
  const { folderSignal } = await import('../../store/agent-folders')
  const id = createAgent('Worker').id
  addAgentFolder(id, folder)
  const signal = folderSignal(id)
  const script = join(temp, 'wait.cjs')
  writeFileSync(script, 'setInterval(() => {}, 500)')
  let exited: Promise<unknown> | undefined
  const work = runExtraction(script, {}, {
    signal, timeoutMs: 2000, observe(worker) { exited = new Promise(resolve => worker.once('exit', resolve)) }
  })
  removeAgentFolder(id, folder)
  await expect(work).rejects.toThrow('Folder access changed')
  await exited
  expect(signal.aborted).toBe(true)
  addAgentFolder(id, folder)
  expect(folderSignal(id).aborted).toBe(false)
})
