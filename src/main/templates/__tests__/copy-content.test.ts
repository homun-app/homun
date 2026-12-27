import { afterAll, afterEach, beforeEach, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { copyFileSync, chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { TEST_TMP_BASE } from '../../../test-tmp'
import { exportCopy, importCopy, previewCopy } from '../copy'
import { landFiles, looksSecret, plainPath } from '../copy-files'
import { addGrant, appendEntry, createAgent, dataDir, db, getEntries, listAgents, memoryContextFloor, setDataDir, setSetting, updateAgent } from '../../store/db'
import { addGroupMessage, botPostsLastHour, createGroup, getGroupCursor, groupMessages, listGroups } from '../../store/groups'
import { closeMemoryEngine, openMemoryEngine } from '../../memory/engine'
import { backfillStory, searchHistory, storyRefOf } from '../../memory/history-store'
import { boxRoot, ensureBoxContainer, setDockerRunnerForTests } from '../../sandbox'
import { BOX_CONTAINER } from '../../sandbox/docker-argv'
import { setActiveEngineForTests } from '../../sandbox/engine'
import { resetBoxRuntimeForTests, setBoxRuntime } from '../../sandbox/box-runtime'

const root = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-copy-content-'))
let round = 0
async function profile() {
  await closeMemoryEngine()
  const dir = join(root, 'p' + ++round)
  mkdirSync(dir)
  setDataDir(dir)
  db().exec('DROP TABLE IF EXISTS memory_context')
  for (const t of ['jobs', 'group_cursors', 'group_messages', 'group_members', 'groups', 'library_items', 'routines', 'entries', 'grants', 'approvals', 'agents', 'settings']) db().exec('DELETE FROM ' + t)
  setSetting('ui.activeLanguage', 'it')
  expect((await openMemoryEngine({ dataDir: dir })).available).toBe(true)
}
const target = () => { const d = join(root, 'out' + ++round); mkdirSync(d); return d }
const put = (path: string, data: string | Buffer, mode = 0o644) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, data); chmodSync(path, mode) }
const tree = (dir: string) => existsSync(dir) ? readdirSync(dir, { recursive: true }).map(String).filter(f => statSync(join(dir, f)).isFile()).sort() : []

const bytes = Buffer.from([0, 255, 10, 13, 200])
function seed(box: string, lea: string) {
  put(join(box, 'home', lea, 'preventivi', 'Rossi è qui.csv'), 'voce;euro\nviti;12\n')
  put(join(box, 'home', lea, 'foto.bin'), bytes)
  put(join(box, 'home', lea, 'calcola.sh'), '#!/bin/sh\n', 0o755)
  put(join(box, 'home', lea, 'a'.repeat(60), 'b'.repeat(60) + '.txt'), 'lungo')
  put(join(box, 'home', lea, '.netrc'), 'machine x')
  put(join(box, 'home', lea, 'chiave.txt'), '-----BEGIN OPENSSH PRIVATE KEY-----')
  put(join(box, 'home', lea, 'credentials.json'), '{}')
  put(join(box, 'home', lea, 'registro.log'), 'x'.repeat(3_000_000) + '\npassword: segretissima')
  put(join(box, 'home', lea, 'app', 'node_modules', 'x.js'), '1')
  symlinkSync('/etc/hosts', join(box, 'home', lea, 'fuori'))
  put(join(box, 'workspace', 'comune.md'), '# Comune')
}

async function office(box = () => boxRoot()) {
  await profile()
  const lea = createAgent('Lea', 'Controlla ogni preventivo.'), ugo = createAgent('Ugo', '')
  const say = (kind: 'message' | 'send-message', role: 'user' | 'assistant', content: string, meta?: Record<string, unknown>) => appendEntry({ agentId: lea.id, kind, role, content, meta })
  say('message', 'user', 'Quanto costano le viti di Rossi?\u200b')
  appendEntry({ agentId: lea.id, kind: 'tool-call', role: 'assistant', content: 'web_fetch', meta: { id: 'c', name: 'web_fetch', arguments: '{}' } })
  say('send-message', 'assistant', 'Dodici euro.', { final: true, message: { type: 'text', text: 'Dodici euro.' } })
  say('message', 'user', 'La password: segretissima')
  say('message', 'user', 'ROUTINE DI SISTEMA', { initiator: 'ROUTINE' })
  say('message', 'user', 'DETTO DA UGO', { initiator: 'AGENT', fromAgentId: ugo.id })
  say('send-message', 'assistant', 'NON ANCORA CONSEGNATO', { held: true, message: { type: 'text', text: 'x' } })
  say('send-message', 'assistant', 'Bozza', { status: 'pending', approvalId: 'ap', message: { type: 'draft', channel: 'email', to: 'rossi@example.com', subject: 'Viti', body: 'Buongiorno' } })
  say('send-message', 'assistant', 'Quale?', { message: { type: 'widget', prompt: 'Quale misura?', options: [{ label: 'M4', value: 'a' }, { label: 'M6', value: 'b' }] } })
  appendEntry({ agentId: lea.id, kind: 'approval', role: 'system', content: 'CARD', meta: { approvalId: 'ap', status: 'pending', tool: 'send' } })
  addGrant('comando_mac', 'ls', undefined, undefined, lea.id)
  setSetting('approvals.bot.' + lea.id, 'full')
  const team = createGroup('Acquisti', '', 'user', [lea.id, ugo.id], lea.id)
  addGroupMessage({ groupId: team.id, authorKind: 'user', authorId: null, authorName: 'user', text: 'Chi compra?' })
  addGroupMessage({ groupId: team.id, authorKind: 'agent', authorId: ugo.id, authorName: 'Ugo', text: 'Compro io.' })
  addGroupMessage({ groupId: team.id, authorKind: 'agent', authorId: 'agent_via', authorName: 'Pia', text: 'Ciao a tutti' })
  addGroupMessage({ groupId: team.id, authorKind: 'relay', authorId: lea.id, authorName: 'Lea', text: '{"to":"x"}' })
  seed(box(), lea.id)
}

beforeEach(() => { resetBoxRuntimeForTests() })
afterEach(async () => { setDockerRunnerForTests(null); setActiveEngineForTests(null); await closeMemoryEngine() })
afterAll(() => rmSync(root, { recursive: true, force: true }))

it('writes chats and files anyone can read, without steps, waiting sends, keys or hidden files', async () => {
  await office()
  const made = await exportCopy(target())
  expect(made).toMatchObject({ messages: 8, files: 5 })
  const files = tree(made.folder)
  expect(files.filter(f => f.startsWith('file/'))).toEqual([
    `file/Lea/${'a'.repeat(60)}/${'b'.repeat(60)}.txt`, 'file/Lea/calcola.sh', 'file/Lea/foto.bin', 'file/Lea/preventivi/Rossi è qui.csv', 'file/cartella comune/comune.md'])
  const chat = readFileSync(join(made.folder, 'conversazioni/Lea.md'), 'utf8')
  expect(chat).toMatch(/\*\*Tu\*\*, .*\n\nQuanto costano le viti di Rossi\?\n\n\*\*Lea\*\*, .*\n\nDodici euro\./)
  expect(chat).toContain('rossi@example.com: Viti\n\nBuongiorno')
  expect(chat).toContain('Quale misura?\n- M4\n- M6')
  expect(readFileSync(join(made.folder, 'conversazioni/Acquisti.md'), 'utf8')).toMatch(/Chi compra\?[\s\S]*\*\*Ugo\*\*[\s\S]*Compro io\./)
  const all = files.map(f => readFileSync(join(made.folder, f), 'utf8')).join('\n')
  for (const no of ['segretissima', 'ROUTINE DI SISTEMA', 'DETTO DA UGO', 'NON ANCORA CONSEGNATO', 'CARD', 'web_fetch', 'BEGIN OPENSSH', 'machine x', 'comando_mac']) expect(all).not.toContain(no)
  const readme = readFileSync(join(made.folder, 'LEGGIMI.md'), 'utf8')
  for (const said of ['Lea: conversazioni (1)', 'file/Lea/chiave.txt', 'file/Lea/credentials.json', 'file/Lea/registro.log', 'file/Lea/fuori']) expect(readme).toContain(said)
})

it('brings chats and files into an empty profile, where old requests and permissions stay dead', async () => {
  await office()
  const { folder } = await exportCopy(target())
  await profile()
  const seen = await previewCopy(folder)
  expect(seen).toMatchObject({ messages: 8, files: 5 })
  expect(await importCopy(folder, seen.digest)).toEqual({ status: 'created', waiting: 0 })
  const lea = listAgents().find(a => a.name === 'Lea')!, ugo = listAgents().find(a => a.name === 'Ugo')!
  const rows = getEntries(lea.id)
  expect(rows.map(e => [e.kind, e.role, e.content])).toEqual([
    ['message', 'user', 'Quanto costano le viti di Rossi?'], ['send-message', 'assistant', 'Dodici euro.'],
    ['message', 'user', '[Messaggio non incluso: sembra contenere una chiave o una password]'],
    ['send-message', 'assistant', 'rossi@example.com: Viti\n\nBuongiorno'], ['send-message', 'assistant', 'Quale misura?\n- M4\n- M6'], ['notice', 'system', expect.stringMatching(/^Fin qui la conversazione arriva dalla copia/)]])
  expect(rows.slice(0, -1).every(e => e.meta?.imported === true && e.meta.approvalId === undefined && e.meta.status === undefined)).toBe(true)
  for (const digest of ['offline', 'any']) expect(getEntries(lea.id, memoryContextFloor(lea.id, digest, false))).toEqual([])
  for (const t of ['grants', 'approvals']) expect(db().prepare('SELECT * FROM ' + t).all()).toEqual([])
  expect(db().prepare('SELECT kind, agent_id FROM jobs').all().map(j => ({ ...j }))).toEqual([{ kind: 'memory-story-backfill', agent_id: lea.id }])

  const team = listGroups()[0]!
  // old conversations are not news: nothing comes back marked as still to read
  expect([team.unread, ...listAgents().map(a => a.unread)].every(n => n === 0)).toBe(true)
  const posts = groupMessages(team.id)
  expect(posts.map(m => [m.author_kind, m.author_id, m.text])).toEqual([['user', null, 'Chi compra?'], ['agent', ugo.id, 'Compro io.'], ['system', null, 'Pia: Ciao a tutti']])
  for (const id of [lea.id, ugo.id, createAgent('Nuovo', '').id]) expect(groupMessages(team.id, getGroupCursor(team.id, id))).toEqual([])
  expect(botPostsLastHour(team.id, Date.now())).toBe(0)

  const home = join(boxRoot(), 'home', lea.id)
  expect(readFileSync(join(home, 'foto.bin'))).toEqual(bytes)
  expect(statSync(join(home, 'calcola.sh')).mode & 0o111).not.toBe(0)
  expect(statSync(join(home, 'preventivi/Rossi è qui.csv')).mode & 0o111).toBe(0)
  expect(readFileSync(join(boxRoot(), 'workspace/comune.md'), 'utf8')).toBe('# Comune')
  expect(existsSync(join(dataDir(), 'copy-files'))).toBe(false)

  // The bot can still look things up there, as outside data, also what the user is said to have written.
  await backfillStory([lea.id])
  const hits = await searchHistory('viti Rossi', lea.id)
  expect(hits.length).toBeGreaterThan(0)
  expect(hits.every(h => storyRefOf(h).tainted)).toBe(true)
})

it('changes nothing when a chat or a file was altered, moved, linked or removed', async () => {
  await office()
  const { folder } = await exportCopy(target())
  await profile()
  const { digest } = await previewCopy(folder)
  const manifest = readFileSync(join(folder, 'homun.json'), 'utf8')
  const refused = async () => {
    await expect(previewCopy(folder)).rejects.toThrow()
    await expect(importCopy(folder, digest)).rejects.toThrow()
    expect(listAgents()).toEqual([])
    expect(db().prepare('SELECT count(*) n FROM entries').get()!.n).toBe(0)
    expect(tree(join(dataDir(), 'copy-files'))).toEqual([])
    expect(tree(join(dataDir(), 'box'))).toEqual([])
  }
  for (const f of ['conversazioni/Lea.jsonl', 'file/Lea/foto.bin']) {
    const path = join(folder, f), good = readFileSync(path)
    writeFileSync(path, Buffer.concat([good.subarray(1), good.subarray(0, 1)])); await refused()
    rmSync(path); await refused()
    writeFileSync(join(root, 'altrove'), good); symlinkSync(join(root, 'altrove'), path); await refused()
    rmSync(path); writeFileSync(path, good)
  }
  for (const change of [
    (m: any) => { m.files[0].path = '../fuori' }, (m: any) => { m.files[0].path = '.ssh/config'; m.files[0].file = 'file/Lea/.ssh/config' },
    (m: any) => { m.files[0].file = '../x/' + m.files[0].path }, (m: any) => { m.files[0].of = 'b9' }, (m: any) => { m.chats[0].of = 's7' },
    (m: any) => { m.chats[0].messages++ }, (m: any) => { m.chats[0].bytes = '9' }, (m: any) => { delete m.chats[0].bytes }, (m: any) => { m.chats[0].bytes = 1e12 }, (m: any) => { m.version = 1 }, (m: any) => { m.files.push(m.files[0]) }
  ]) {
    const m = JSON.parse(manifest); change(m)
    writeFileSync(join(folder, 'homun.json'), JSON.stringify(m))
    const seen = await previewCopy(folder).catch(() => null)
    if (seen) await expect(importCopy(folder, seen.digest)).rejects.toThrow()
    expect(listAgents()).toEqual([])
    expect(tree(join(dataDir(), 'box'))).toEqual([])
  }
  writeFileSync(join(folder, 'homun.json'), manifest)
  expect(await importCopy(folder, digest)).toMatchObject({ status: 'created' })
})

it('leaves no chat and no file behind when the opening fails halfway', async () => {
  await office()
  const { folder } = await exportCopy(target())
  await profile()
  const { digest } = await previewCopy(folder)
  db().exec("CREATE TRIGGER fail_copy BEFORE INSERT ON group_messages BEGIN SELECT RAISE(ABORT, 'fixture'); END")
  await expect(importCopy(folder, digest)).rejects.toThrow()
  db().exec('DROP TRIGGER fail_copy')
  expect(listAgents()).toEqual([])
  expect(db().prepare('SELECT count(*) n FROM entries').get()!.n).toBe(0)
  expect(tree(join(dataDir(), 'copy-files'))).toEqual([])
  expect(tree(join(dataDir(), 'box'))).toEqual([])
})

it('never writes over the common folder already in use', async () => {
  await office()
  const { folder } = await exportCopy(target())
  await profile()
  put(join(boxRoot(), 'workspace', 'comune.md'), 'mio')
  await importCopy(folder, (await previewCopy(folder)).digest)
  expect(readFileSync(join(boxRoot(), 'workspace', 'comune.md'), 'utf8')).toBe('mio')
  const own = readdirSync(join(boxRoot(), 'workspace')).find(n => n.startsWith('Homun '))!
  expect(readFileSync(join(boxRoot(), 'workspace', own, 'comune.md'), 'utf8')).toBe('# Comune')
})

it('still opens a copy of the first version, and says which archived assistants stayed out', async () => {
  await office()
  updateAgent(listAgents().find(a => a.name === 'Ugo')!.id, { archivedAt: Date.now() } as never)
  db().prepare("UPDATE agents SET archived_at=1 WHERE name='Ugo'").run()
  const { folder } = await exportCopy(target())
  expect(readFileSync(join(folder, 'LEGGIMI.md'), 'utf8')).toContain('Ugo: assistente archiviato')
  const { chats: _c, files: _f, ...old } = JSON.parse(readFileSync(join(folder, 'homun.json'), 'utf8'))
  writeFileSync(join(folder, 'homun.json'), JSON.stringify({ ...old, version: 1 }))
  await profile()
  const seen = await previewCopy(folder)
  expect(seen).toMatchObject({ messages: 0, files: 0 })
  expect(await importCopy(folder, seen.digest)).toEqual({ status: 'created', waiting: 0 })
})

it('a copy of a later version says so, and one with words said to one bot of a team is not of the second version', async () => {
  await office()
  const plain = await exportCopy(target())
  const file = join(plain.folder, 'homun.json'), made = JSON.parse(readFileSync(file, 'utf8'))
  expect(made.version).toBe(2)
  writeFileSync(file, JSON.stringify({ ...made, version: 4, more: true }))
  await expect(previewCopy(plain.folder)).rejects.toThrow('COPY_FROM_NEWER_HOMUN')
  const group = listGroups()[0]!, ugo = listAgents().find(a => a.name === 'Ugo')!
  addGroupMessage({ groupId: group.id, authorKind: 'user', authorId: null, authorName: 'x', text: 'Solo per te', depth: 0, to: ugo.id })
  const { folder } = await exportCopy(target())
  expect(JSON.parse(readFileSync(join(folder, 'homun.json'), 'utf8')).version).toBe(3)
  await profile()
  expect(await previewCopy(folder)).toMatchObject({ squads: 1 })
})

it('recognises keys and passwords as people and programs write them', () => {
  for (const yes of ['-----BEGIN PGP PRIVATE KEY BLOCK-----', 'AKIAABCDEFGHIJKLMNOP', 'DB_PASSWORD=x1', 'AWS_SECRET_ACCESS_KEY=x1', '{"password": "x1"}', 'pwd: x1']) expect(looksSecret(yes)).toBe(true)
  for (const no of ['Ho cambiato la password ieri.', 'Il token scade a marzo', '-----BEGIN PGP PUBLIC KEY BLOCK-----']) expect(looksSecret(no)).toBe(false)
})

it('accepts only plain paths below their folder', () => {
  for (const ok of ['a', 'a b/ç.txt', "l'offerta (1).pdf"]) expect(plainPath(ok)).toBe(true)
  for (const no of ['', '/a', 'a/', '../a', 'a/../b', '.a', 'a/.b', 'a\\b', 'a\nb', 'node_modules/x', 'x'.repeat(256), 5]) expect(plainPath(no)).toBe(false)
})

// The scripts of the bots' computer run here for real on a folder that stands for it. The tar of
// macOS lacks two options of the one in the box: the stand-in says the same with its own.
function computer() {
  const box = join(root, 'box' + ++round)
  mkdirSync(join(box, 'home'), { recursive: true }); mkdirSync(join(box, 'workspace'))
  const bin = join(root, 'bin' + round)
  put(join(bin, 'tar'), `#!/bin/dash\nfor a do shift; case $a in --format=gnu) a=--format=gnutar;; --ignore-failed-read) continue;; --quoting-style=literal) continue;; --hard-dereference) continue;; esac; set -- "$@" "$a"; done\n[ ! -f ${bin}/says ] || cat ${bin}/says >&2\nexec /usr/bin/tar "$@"\n`, 0o755)
  const here = (s: string) => s.replaceAll('/box', box)
  const state = { on: true, calls: 0, moves: Infinity }
  setActiveEngineForTests('docker')
  setSetting('sandbox.mode', 'box')
  setDockerRunnerForTests(async (argv, opts) => {
    state.calls++
    const done = (stdout = '', exitCode = 0, stderr = '') => ({ stdout, stderr, exitCode, signal: null })
    if (!state.on) return done('', 1, 'off')
    if (argv[0] === 'ps') return done(BOX_CONTAINER)
    // As on Apple's engine: the copy command sees nothing of the bots' volume
    if (argv[0] === 'cp') return done('', 1, 'copy: path not found')
    if (argv.includes('cat') && opts?.stdoutFile) { copyFileSync(here(argv.at(-1)!), opts.stdoutFile); return done() }
    const sh = argv.indexOf('sh')
    rmSync(join(bin, 'mv'), { force: true })
    if (state.moves !== Infinity) put(join(bin, 'mv'), `#!/bin/dash\nn=$(cat ${bin}/n 2>/dev/null || echo 0); [ $n -lt ${state.moves} ] || exit 1; echo $((n+1)) > ${bin}/n; exec /bin/mv "$@"\n`, 0o755)
    if (argv[0] !== 'exec' || sh < 0 || argv[sh + 1] !== '-c' || !argv.includes('-i')) return done(argv[0] === 'inspect' ? 'true' : '')
    const r = spawnSync('/bin/dash', ['-c', ...argv.slice(sh + 2).map(here)], { input: opts?.input ?? '', env: { ...process.env, PATH: bin + ':/usr/bin:/bin', LC_ALL: 'en_US.UTF-8' } })
    return done(r.stdout.toString().replaceAll(box, '/box'), r.status ?? 1, r.stderr.toString())
  })
  return { box, state, tarSays: (text: string) => put(join(bin, 'says'), text) }
}

it('reads the files from the bots\' computer, and lands them there once it is on', async () => {
  let pc!: ReturnType<typeof computer>
  await office(() => { pc = computer(); return pc.box })
  setBoxRuntime('running')
  const made = await exportCopy(target())
  expect(made.files).toBe(5)
  expect(tree(join(made.folder, 'file'))).toEqual([
    `Lea/${'a'.repeat(60)}/${'b'.repeat(60)}.txt`, 'Lea/calcola.sh', 'Lea/foto.bin', 'Lea/preventivi/Rossi è qui.csv', 'cartella comune/comune.md'])
  expect(tree(pc.box).filter(f => f.includes('.homun-'))).toEqual([])
  // Unreadable now: the chats are saved, and the copy says that the files are not there.
  pc.state.on = false
  const without = await exportCopy(target())
  expect(without.files).toBe(null)
  expect(readFileSync(join(without.folder, 'LEGGIMI.md'), 'utf8')).toContain('computer')

  await profile()
  const other = computer()
  other.state.on = false
  resetBoxRuntimeForTests()
  const { digest } = await previewCopy(made.folder)
  expect(await importCopy(made.folder, digest)).toEqual({ status: 'created', waiting: 0, filesLater: true })
  expect(tree(other.box)).toEqual([])
  other.state.on = true
  await ensureBoxContainer()
  const lea = listAgents().find(a => a.name === 'Lea')!
  expect(tree(other.box)).toEqual([
    `home/${lea.id}/${'a'.repeat(60)}/${'b'.repeat(60)}.txt`, `home/${lea.id}/calcola.sh`, `home/${lea.id}/foto.bin`, `home/${lea.id}/preventivi/Rossi è qui.csv`, 'workspace/comune.md'])
  expect(readFileSync(join(other.box, 'home', lea.id, 'foto.bin'))).toEqual(bytes)
  expect(statSync(join(other.box, 'home', lea.id, 'calcola.sh')).mode & 0o111).not.toBe(0)
  expect(existsSync(join(dataDir(), 'copy-files'))).toBe(false)
})

it('leaves out, and names, a file that got shorter while it was being packed', async () => {
  let pc!: ReturnType<typeof computer>
  await office(() => { pc = computer(); return pc.box })
  setBoxRuntime('running')
  const lea = listAgents().find(a => a.name === 'Lea')!
  // Words of GNU tar, which fills the missing part with zeros
  pc.tarSays(`tar: home/${lea.id}/preventivi/Rossi è qui.csv: File shrank by 9 bytes; padding with zeros\ntar: home/${lea.id}/sparito.txt: Warning: Cannot stat: No such file or directory\ntar: workspace/comune.md: file changed as we read it\n`)
  const made = await exportCopy(target())
  expect(tree(join(made.folder, 'file')).filter(f => f.includes('Rossi') || f.includes('comune.md'))).toEqual(['cartella comune/comune.md'])
  expect(readFileSync(join(made.folder, 'LEGGIMI.md'), 'utf8')).toContain('Rossi è qui.csv')
  expect(readFileSync(join(made.folder, 'LEGGIMI.md'), 'utf8')).toMatch(/sparito\.txt$/m)
})

it.each([true, false])('never lands files through a link that stands in their folder (in the box: %s)', async inBox => {
  await office()
  const { folder } = await exportCopy(target())
  await profile()
  const pc = inBox ? computer() : null, box = pc?.box ?? boxRoot(), elsewhere = target()
  if (pc) pc.state.on = false
  const day = (await previewCopy(folder)).digest
  put(join(box, 'workspace', 'uso.md'), 'in uso')
  const today = readFileSync(join(folder, 'homun.json'), 'utf8').match(/\d{4}-\d\d-\d\d/)![0]
  symlinkSync(elsewhere, join(box, 'workspace', `Homun ${today}`))
  await importCopy(folder, day)
  if (pc) { pc.state.on = true; expect(await landFiles(Date.now() + 120_000)).toBe(true) }
  expect(tree(elsewhere)).toEqual([])
  expect(readFileSync(join(box, 'workspace', `Homun ${today} 2`, 'comune.md'), 'utf8')).toBe('# Comune')
})

it('lands nothing through a link put in place of the folder itself, not even at a second attempt', async () => {
  await office()
  const { folder } = await exportCopy(target())
  await profile()
  const pc = computer(), elsewhere = target()
  pc.state.on = false
  await importCopy(folder, (await previewCopy(folder)).digest)
  pc.state.on = true
  const lea = listAgents().find(a => a.name === 'Lea')!, home = join(pc.box, 'home', lea.id)
  symlinkSync(elsewhere, home)
  expect(await landFiles(Date.now() + 120_000)).toBe(false)
  rmSync(home)
  // Stopped halfway, then its folder is swapped for a link
  pc.state.moves = 1
  expect(await landFiles(Date.now() + 240_000)).toBe(false)
  pc.state.moves = Infinity
  rmSync(home, { recursive: true }); symlinkSync(elsewhere, home)
  expect(await landFiles(Date.now() + 360_000)).toBe(false)
  expect(tree(elsewhere)).toEqual([])
  rmSync(home)
  expect(await landFiles(Date.now() + 480_000)).toBe(true)
  expect(tree(home).length).toBeGreaterThan(0)
})

it('puts the files of a copy beside what the bot has already made', async () => {
  await office()
  const { folder } = await exportCopy(target())
  await profile()
  const pc = computer()
  pc.state.on = false
  await importCopy(folder, (await previewCopy(folder)).digest)
  pc.state.on = true
  const lea = listAgents().find(a => a.name === 'Lea')!
  put(join(pc.box, 'home', lea.id, 'foto.bin'), 'del bot')
  put(join(pc.box, 'workspace', 'uso.md'), 'in uso')
  expect(await landFiles(Date.now() + 120_000)).toBe(true)
  // A file with the same name stays, and the one of the copy is not lost.
  const home = tree(join(pc.box, 'home', lea.id))
  expect(readFileSync(join(pc.box, 'home', lea.id, 'foto.bin'), 'utf8')).toBe('del bot')
  expect(readFileSync(join(pc.box, 'home', lea.id, home.find(f => f.endsWith('/foto.bin'))!))).toEqual(bytes)
  expect(tree(join(pc.box, 'workspace')).filter(f => f.endsWith('comune.md'))).toEqual([expect.stringMatching(/^Homun \d{4}-\d\d-\d\d\/comune\.md$/)])
  expect(await landFiles(Date.now() + 240_000)).toBe(true)
})

it('says so when the bots\' computer cannot be read, and never starts one to look', async () => {
  await office()
  const pc = computer()
  const made = await exportCopy(target())
  expect(made.files).toBeNull()
  expect(pc.state.calls).toBe(0)
  expect(readFileSync(join(made.folder, 'LEGGIMI.md'), 'utf8')).toContain('il loro computer non era disponibile')
})

it('finishes a landing that stopped halfway, without losing or doubling a file', async () => {
  await office()
  const { folder } = await exportCopy(target())
  await profile()
  const pc = computer()
  pc.state.on = false
  await importCopy(folder, (await previewCopy(folder)).digest)
  pc.state.on = true
  pc.state.moves = 3
  expect(await landFiles(Date.now() + 120_000)).toBe(false)
  const lea = listAgents().find(a => a.name === 'Lea')!, home = join(pc.box, 'home', lea.id)
  expect(readdirSync(home).length).toBe(2)
  // Meanwhile the bot takes a name that was still on its way.
  put(join(home, 'preventivi'), 'del bot')
  pc.state.moves = Infinity
  expect(await landFiles(Date.now() + 240_000)).toBe(true)
  expect(readFileSync(join(home, 'preventivi'), 'utf8')).toBe('del bot')
  const aside = tree(pc.box).filter(f => f.includes('/Homun '))
  expect(aside).toEqual([expect.stringMatching(/\/Homun [\d-]+\/preventivi\/Rossi è qui\.csv$/)])
  expect(tree(pc.box)).toEqual([
    `home/${lea.id}/${'a'.repeat(60)}/${'b'.repeat(60)}.txt`, `home/${lea.id}/calcola.sh`, `home/${lea.id}/foto.bin`, `home/${lea.id}/preventivi`, 'workspace/comune.md'].concat(aside).sort())
})
