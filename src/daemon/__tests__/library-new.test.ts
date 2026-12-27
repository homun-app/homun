// «New» in the library: what a bot made or changed and the person has not opened
// yet. Real store, RPC and document writer.
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { TEST_TMP_BASE } from '../../test-tmp'

vi.mock('../../main/agent/loop', () => ({ interrupt: () => undefined }))
const { setDataDir, dataDir, db, createAgent } = await import('../../main/store/db')
const { libraryItemDir } = await import('../../main/store/library')
const { editDocument, writeDocument } = await import('../../main/agent/library')
const { buildApiMethods } = await import('../api')
import type { LibraryItemInfo } from '../../shared/types'
import type { JobWorker } from '../worker'

const api = buildApiMethods(() => undefined, { poke: () => undefined } as unknown as JobWorker) as Record<string, (p: unknown[]) => unknown>
const isNew = async (id: string) => (await api['library:list']!([]) as LibraryItemInfo[]).find((i) => i.id === id)!.isNew
const seen = (id: string, version: unknown) => api['library:seen']!([id, version])
let dir: string, bot: string

beforeAll(() => {
  dir = mkdtempSync(join(TEST_TMP_BASE, 'library-new-'))
  setDataDir(dir)
  dataDir()
  const old = new DatabaseSync(join(dir, 'sandbot.db'))
  old.exec(`CREATE TABLE library_items (id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL, author_agent_id TEXT NOT NULL,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, pinned INTEGER DEFAULT 0, tainted INTEGER DEFAULT 0, current_version INTEGER DEFAULT 1,
    chart_kind TEXT, file_name TEXT, file_sha256 TEXT, file_size INTEGER, file_mime TEXT, archived INTEGER DEFAULT 0);
    INSERT INTO library_items(id, kind, title, author_agent_id, created_at, updated_at, current_version) VALUES('lib_old', 'document', 'Listino', 'x', 1, 1, 3)`)
  old.close()
  db()
  bot = createAgent('Lea', '').id
  mkdirSync(libraryItemDir('lib_old'), { recursive: true })
  for (const v of [1, 2, 3]) writeFileSync(join(libraryItemDir('lib_old'), `v${v}.md`), 'testo ' + v)
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

it('finds nothing new in the library of an existing profile, until a bot changes something', async () => {
  expect(await isNew('lib_old')).toBe(false)
  expect(editDocument(bot, { id: 'lib_old', edits: [{ old: 'testo 3', new: 'testo 4' }] }).ok).toBe(true)
  expect(await isNew('lib_old')).toBe(true)
})

it('stays new until the latest version is opened, not an older one', async () => {
  await seen('lib_old', 2)
  expect(await isNew('lib_old')).toBe(true)
  await seen('lib_old', 4)
  expect(await isNew('lib_old')).toBe(false)
  // looking back at an older version changes nothing
  await seen('lib_old', 1)
  expect(await isNew('lib_old')).toBe(false)
})

it('is new when just made, and not because the preview was drawn or the title changed', async () => {
  const made = writeDocument(bot, { title: 'Ordine', content: 'uno' })
  const id = made.ok ? made.value.id : ''
  await api['library:get']!([id])
  await api['library:rename']!([id, 'Ordine Rossi'])
  await api['library:pin']!([id, true])
  expect(await isNew(id)).toBe(true)
  // a version that does not exist yet cannot be seen in advance
  await seen(id, 99)
  expect(await isNew(id)).toBe(true)
  await seen(id, 1)
  expect(await isNew(id)).toBe(false)
  writeDocument(bot, { id, title: 'Ordine Rossi', content: 'due' })
  expect(await isNew(id)).toBe(true)
  await seen(id, 'x')
  expect(await isNew(id)).toBe(true)
})

it('is not new when the person brings an earlier version back', async () => {
  const { version } = await api['library:restore-version']!(['lib_old', 1]) as { version: number }
  expect(version).toBe(5)
  expect(await isNew('lib_old')).toBe(false)
})
