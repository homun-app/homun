import { afterAll, afterEach, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../../test-tmp'
import { BOT_COLORS, BOT_FAMILIES } from '../../../shared/avatar'
import { exportCopy, importCopy, previewCopy } from '../copy'
import { createAgent, createRoutine, db, getSetting, listAgents, listRoutines, setDataDir, setSetting, updateAgent } from '../../store/db'
import { createGroup, groupMemberIds, listGroups, updateGroup } from '../../store/groups'
import { allLibraryItems, insertLibraryItem, libraryItemDir } from '../../store/library'
import { writeDocument, readDocument, fileOfItem } from '../../agent/library'
import { botCellByUser, closeMemoryEngine, listAll, openMemoryEngine, userCell } from '../../memory/engine'

const AVATAR = { family: BOT_FAMILIES.at(-1)!, color: BOT_COLORS.at(-1)! }
const root = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-copy-'))
let round = 0
async function profile() {
  await closeMemoryEngine()
  const dir = join(root, 'p' + ++round)
  mkdirSync(dir)
  setDataDir(dir)
  // The store keeps one connection per process: an emptied one stands for a new computer.
  for (const t of ['jobs', 'group_members', 'groups', 'library_items', 'routines', 'agents', 'settings']) db().exec('DELETE FROM ' + t)
  expect((await openMemoryEngine({ dataDir: dir })).available).toBe(true)
}
const target = () => { const d = join(root, 'out' + ++round); mkdirSync(d); return d }
const note = async (cell: Awaited<ReturnType<typeof userCell>>, body: string, tier: string) =>
  cell.put({ body, tags: [tier], source: 'homun:user', confidence: 'stated', extensions: { 'x-homun': { tier } } })

async function office() {
  await profile()
  const lea = createAgent('Lea', 'Controlla ogni preventivo.')
  const ugo = createAgent('Ugo', '')
  updateAgent(lea.id, { avatar: { family: AVATAR.family, color: AVATAR.color } })
  createAgent('Homun', 'Main point of contact: coordinates the other bots.')
  setSetting('mainAgentId', lea.id)
  setSetting('approvals.bot.' + lea.id, 'full')
  createRoutine(lea.id, 'Offerte', 'Elenca le offerte.', '0 9 * * 1', { timezone: 'Europe/Rome' })
  createRoutine(lea.id, 'Posta', 'Leggi.', '', { trigger: { type: 'webhook' } as never })
  await note(await botCellByUser(lea.id), 'Rossi paga a 60 giorni', 'core')
  await note(await botCellByUser(lea.id), 'password: segretissima', 'log')
  await note(await userCell(null), 'Preferisco tabelle brevi', 'core')
  updateGroup(createGroup('Acquisti', 'Compra bene', 'user', [ugo.id, lea.id], lea.id).id, { icon: 'truck', color: 'orange' })
  writeDocument(lea.id, { title: 'Listino: Rossi/Bianchi', content: '# Listino\n\nVite 0,12' })
  mkdirSync(libraryItemDir('lib_11111111'), { recursive: true })
  writeFileSync(join(libraryItemDir('lib_11111111'), 'foto.bin'), Buffer.from([1, 2, 3]))
  insertLibraryItem({ id: 'lib_11111111', kind: 'file', title: 'Foto', authorAgentId: ugo.id, createdAt: 1, updatedAt: 1, pinned: true,
    tainted: true, currentVersion: 1, fileName: 'foto.bin', fileSha256: null, fileSize: 3, fileMime: null, archived: false })
  return exportCopy(target())
}

afterEach(async () => { await closeMemoryEngine() })
afterAll(() => rmSync(root, { recursive: true, force: true }))

it('writes a readable copy without permissions, keys or notes that look like secrets', async () => {
  const made = await office()
  expect(made).toMatchObject({ bots: 3, notes: 2, routines: 1, squads: 1, documents: 2, skipped: 2 })
  const files = readdirSync(made.folder, { recursive: true }).map(String)
  const all = files.filter(f => statSync(join(made.folder, f)).isFile()).map(f => readFileSync(join(made.folder, f), 'utf8')).join('\n')
  expect(all).toContain('Rossi paga a 60 giorni')
  expect(all).not.toContain('segretissima')
  expect(all).not.toContain('approvals')
  const doc = files.find(f => f.includes('Listino'))!
  expect(readFileSync(join(made.folder, doc), 'utf8')).toBe('# Listino\n\nVite 0,12')
  const lea = files.find(f => f.endsWith('Lea.md'))!
  expect(readFileSync(join(made.folder, lea), 'utf8')).toMatch(/Controlla ogni preventivo[\s\S]*Offerte[\s\S]*Rossi paga/)
  expect(statSync(made.folder).mode & 0o077).toBe(0)
})

it('brings everything back in another profile, paused, asking first, and only once', async () => {
  const { folder } = await office()
  await profile()
  const seen = await previewCopy(folder)
  expect(seen).toMatchObject({ names: ['Lea', 'Ugo', 'Homun'], notes: 2, routines: 1, squads: 1, documents: 2 })
  expect(listAgents()).toEqual([])
  // A new Homun already has its own untouched assistant: an identical one would only be a duplicate.
  const own = createAgent('Homun', 'Main point of contact: coordinates the other bots.')
  expect(await importCopy(folder, seen.digest)).toEqual({ status: 'created', waiting: 0 })
  expect(listAgents().filter(b => b.name === 'Homun').map(b => b.id)).toEqual([own.id])
  const bots = listAgents().filter(b => b.id !== own.id)
  expect(bots.map(b => [b.name, b.description])).toEqual([['Lea', 'Controlla ogni preventivo.'], ['Ugo', '']])
  const lea = bots[0]!, ugo = bots[1]!
  expect(getSetting('approvals.bot.' + lea.id, '')).toBe('ask')
  expect(lea.avatar).toEqual(AVATAR)
  expect(listRoutines(lea.id)).toMatchObject([{ title: 'Offerte', enabled: 0, schedule: '0 9 * * 1', timezone: 'Europe/Rome' }])
  expect(db().prepare('SELECT * FROM jobs').all()).toEqual([])
  expect((await listAll(await botCellByUser(lea.id))).map(n => [n.body, n.tags])).toEqual([['Rossi paga a 60 giorni', ['core']]])
  expect((await listAll(await userCell(null))).map(n => n.body)).toEqual(['Preferisco tabelle brevi'])
  const team = listGroups()[0]!
  expect(team).toMatchObject({ name: 'Acquisti', coordinator_id: lea.id, autonomy: 'ask', icon: 'truck', color: 'orange' })
  expect(groupMemberIds(team.id).sort()).toEqual([lea.id, ugo.id].sort())
  const items = allLibraryItems()
  const list = items.find(i => i.kind === 'document')!, photo = items.find(i => i.kind === 'file')!
  expect(readDocument({ id: list.id })).toMatchObject({ ok: true, value: { content: '# Listino\n\nVite 0,12' } })
  // what comes back was already there: none of it is new
  expect(items.map(i => i.seenVersion! < i.currentVersion)).toEqual([false, false])
  expect(list).toMatchObject({ title: 'Listino: Rossi/Bianchi', authorAgentId: lea.id, tainted: true })
  expect(photo).toMatchObject({ tainted: true, pinned: true, authorAgentId: ugo.id })
  expect([...readFileSync(fileOfItem(photo)!)]).toEqual([1, 2, 3])

  expect(await importCopy(folder, seen.digest)).toEqual({ status: 'existing', waiting: 0 })
  expect(listAgents()).toHaveLength(3)
  expect(allLibraryItems()).toHaveLength(2)
})

it('leaves nothing behind when the import fails halfway', async () => {
  const { folder } = await office()
  await profile()
  const { digest } = await previewCopy(folder)
  db().exec("CREATE TRIGGER fail_copy BEFORE INSERT ON library_items BEGIN SELECT RAISE(ABORT, 'fixture'); END")
  await expect(importCopy(folder, digest)).rejects.toThrow()
  db().exec('DROP TRIGGER fail_copy')
  expect(listAgents()).toEqual([])
  expect(listGroups()).toEqual([])
  expect(readdirSync(join(libraryItemDir('x'), '..'))).toEqual([])
  expect(await listAll(await userCell(null), { status: ['active', 'quarantined'] })).toEqual([])
  expect(await importCopy(folder, digest)).toEqual({ status: 'created', waiting: 0 })
  expect((await listAll(await userCell(null)))).toHaveLength(1)
})

it('refuses a changed file, a path outside the copy, a link and a copy swapped after the review', async () => {
  const { folder } = await office()
  await profile()
  const { digest } = await previewCopy(folder)
  const manifest = join(folder, 'homun.json')
  const raw = readFileSync(manifest, 'utf8')
  const doc = JSON.parse(raw).documents[0].file as string
  const text = readFileSync(join(folder, doc))
  writeFileSync(join(folder, doc), 'altro')
  await expect(previewCopy(folder)).rejects.toThrow()
  await expect(importCopy(folder, digest)).rejects.toThrow()
  rmSync(join(folder, doc))
  writeFileSync(join(root, 'fuori.md'), text)
  symlinkSync(join(root, 'fuori.md'), join(folder, doc))
  await expect(previewCopy(folder)).rejects.toThrow()
  rmSync(join(folder, doc))
  writeFileSync(join(folder, doc), text)
  for (const file of ['../fuori.md', '/etc/hosts', 'a/../../fuori.md', 'homun.json/x']) {
    const bad = JSON.parse(raw)
    bad.documents[0].file = file
    writeFileSync(manifest, JSON.stringify(bad))
    await expect(previewCopy(folder)).rejects.toThrow()
  }
  const other = JSON.parse(raw)
  other.bots[0].name = 'Altra'
  writeFileSync(manifest, JSON.stringify(other))
  await expect(importCopy(folder, digest)).rejects.toThrow()
  expect(listAgents()).toEqual([])
})

it('never lends an assistant already here to the teams and documents of a copy', async () => {
  const { folder } = await office()
  await profile()
  const own = createAgent('Ugo', '')
  setSetting('approvals.bot.' + own.id, 'never')
  const { digest } = await previewCopy(folder)
  await importCopy(folder, digest)
  const twins = listAgents().filter(b => b.name === 'Ugo')
  expect(twins).toHaveLength(2)
  expect(groupMemberIds(listGroups()[0]!.id)).not.toContain(own.id)
  expect(allLibraryItems().some(i => i.authorAgentId === own.id)).toBe(false)
})

it('opens a copy whose team look is missing or unknown, with nothing chosen', async () => {
  const { folder } = await office()
  const manifest = join(folder, 'homun.json')
  const copy = JSON.parse(readFileSync(manifest, 'utf8'))
  const plain = createGroup('Senza', '', 'user', [listAgents()[0]!.id], listAgents()[0]!.id)
  const again = JSON.parse(readFileSync(join((await exportCopy(target())).folder, 'homun.json'), 'utf8'))
  expect(Object.keys(again.squads.find((s: { name: string }) => s.name === plain.name))).toEqual(['name', 'description', 'members', 'coordinator'])
  for (const look of [{}, { icon: 'rocket', color: ['blue'] }]) {
    await profile()
    const { icon: _i, color: _c, ...team } = copy.squads[0]
    writeFileSync(manifest, JSON.stringify({ ...copy, squads: [{ ...team, ...look }] }))
    await importCopy(folder, (await previewCopy(folder)).digest)
    expect(listGroups()).toMatchObject([{ name: 'Acquisti', icon: null, color: null }])
  }
})

it('keeps the origin of a memory: what came from outside waits for confirmation again', async () => {
  const { folder } = await office()
  await profile()
  const manifest = join(folder, 'homun.json')
  const copy = JSON.parse(readFileSync(manifest, 'utf8'))
  expect(copy.shared[0].confidence).toBe('stated')
  copy.shared[0].confidence = copy.bots[0].notes[0].confidence = 'external'
  writeFileSync(manifest, JSON.stringify(copy))
  await importCopy(folder, (await previewCopy(folder)).digest)
  const lea = listAgents().find(b => b.name === 'Lea')!
  for (const cell of [await userCell(null), await botCellByUser(lea.id)]) {
    expect(await listAll(cell, { status: ['active'] })).toEqual([])
    expect(await listAll(cell, { status: ['quarantined'] })).toHaveLength(1)
  }
  delete copy.shared[0].confidence
  writeFileSync(manifest, JSON.stringify(copy))
  await expect(previewCopy(folder)).rejects.toThrow()
})

it('shows every shared note before opening: they also guide the assistants already here', async () => {
  const { folder } = await office()
  await profile()
  expect((await previewCopy(folder)).shared).toEqual(['Preferisco tabelle brevi'])
  const manifest = join(folder, 'homun.json')
  const copy = JSON.parse(readFileSync(manifest, 'utf8'))
  copy.shared[0].confidence = 'external'
  writeFileSync(manifest, JSON.stringify(copy))
  const seen = await previewCopy(folder)
  expect(seen.shared).toEqual([])
  expect(await importCopy(folder, seen.digest)).toEqual({ status: 'created', waiting: 1 })
})

it('never activates a waiting note that came from outside or from a different copy', async () => {
  const { folder } = await office()
  const { digest } = await previewCopy(folder)
  for (const [source, confidence] of [['homun:copy-import:' + digest, 'external'], ['homun:copy-import:' + 'a'.repeat(64), 'stated'], ['homun:copy-import', 'stated']] as const) {
    await profile()
    const common = await userCell(null)
    await common.put({ body: 'Preferisco tabelle brevi', tags: ['core'], source, confidence, status: 'quarantined', extensions: {} })
    await importCopy(folder, digest)
    expect(await listAll(common, { status: ['active'] })).toEqual([])
    expect(await listAll(common, { status: ['quarantined'] })).toHaveLength(1)
  }
})

it('finishes the shared notes that an interrupted opening of the same copy left waiting', async () => {
  const { folder } = await office()
  const { digest } = await previewCopy(folder)
  await profile()
  const common = await userCell(null)
  await common.put({ body: 'Preferisco tabelle brevi', tags: ['core'], source: 'homun:copy-import:' + digest, confidence: 'stated', status: 'quarantined', extensions: {} })
  await importCopy(folder, digest)
  expect(await listAll(common, { status: ['active'] })).toHaveLength(1)
})

it.each([['tags', 'Brevi\u{E0049}\u{E0067}', 1], ['selectors', 'Brevi\uFE0F\uFE0F\uFE0F', 1], ['emoji', 'Brevi 👩‍💻 ❤️', 0]])(
  'a shared note that hides characters from the reader waits for confirmation (%s)', async (_, body, waiting) => {
    const { folder } = await office()
    await profile()
    const manifest = join(folder, 'homun.json')
    const copy = JSON.parse(readFileSync(manifest, 'utf8'))
    copy.shared[0].body = body
    writeFileSync(manifest, JSON.stringify(copy))
    const seen = await previewCopy(folder)
    expect(seen.shared).toEqual(waiting ? [] : [body])
    expect(await importCopy(folder, seen.digest)).toEqual({ status: 'created', waiting })
  })

it('refuses a copy with zero-width or direction-changing characters', async () => {
  const { folder } = await office()
  const manifest = join(folder, 'homun.json')
  const copy = JSON.parse(readFileSync(manifest, 'utf8'))
  for (const body of ['Brevi\u200Bbrevi', 'Brevi \u202Eoiggep']) {
    copy.shared[0].body = body
    writeFileSync(manifest, JSON.stringify(copy))
    await expect(previewCopy(folder)).rejects.toThrow()
  }
})
