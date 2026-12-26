// Freedom follows what a command can touch, not its name: inside the bot's own
// space it runs without a card, outside it asks. The last block runs the real
// macOS sandbox on synthetic files.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, truncateSync, unlinkSync, writeFileSync } from 'node:fs'
import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../../test-tmp'
import type { PermissionRule } from '../../../shared/types'

const root = realpathSync(mkdtempSync(join(TEST_TMP_BASE, 'homun-confined-')))
const BOX = join(root, 'data', 'box'), HOME = join(BOX, 'home', 'bot'), OTHER = join(BOX, 'home', 'other')
const LINKED = join(root, 'linked')
for (const d of [HOME, OTHER, LINKED, join(BOX, 'workspace')]) mkdirSync(d, { recursive: true })
afterAll(() => rmSync(root, { recursive: true, force: true }))

const state = { mode: 'host' as 'host' | 'box', rules: [] as PermissionRule[], grants: [] as string[], approvals: 'ask' }
vi.mock('../../store/db', () => ({
  dataDir: () => join(root, 'data'),
  getPermissions: () => ({ default: 'needs_approval', rules: state.rules }),
  listGrants: () => state.grants.map((target, i) => ({ id: i + 1, tool: 'run-command', target, createdAt: 0, expiresAt: null })),
  getRoutine: () => null, getAgent: () => null,
  getSetting: (key: string, fallback: unknown) => key === 'approvals.mode' ? state.approvals : fallback
}))
vi.mock('../../store/agent-folders', () => ({ listAgentFolders: () => [{ path: LINKED, mode: 'write', added_at: 0 }] }))
vi.mock('../../sandbox', () => ({
  workspaceNameForPrompt: () => '/workspace', sandboxMode: () => state.mode, boxShellEgressOf: () => 'direct',
  boxRoot: () => BOX, boxDir: (id: string) => join(BOX, 'home', id)
}))
const folders = await import('../linked-folders')
folders.setFolderBoundaryContextForTests({ home: join(root, 'user'), dataDir: join(root, 'data'), realpath: realpathSync })
const { check } = await import('../permissions')
const FACTORY: PermissionRule[] = [{ tool: 'write-file', pattern: '*', mode: 'needs_approval' }, { tool: 'run-command', pattern: '*', mode: 'needs_approval' }]
const c = await import('../confined-command')
const run = (command: string, more: Record<string, unknown> = {}, turn = {}) => check('run-command', { command, ...more }, 'bot', turn)

beforeEach(() => { state.mode = 'host'; state.rules = [...FACTORY]; state.grants = []; state.approvals = 'ask'; c.setConfinementForTests(true) })

describe('on the user computer', () => {
  it('work inside the bot space runs confined, in every approval mode', async () => {
    for (const approvals of ['ask', 'auto', 'never']) {
      state.approvals = approvals
      for (const command of ["awk 'BEGIN{print 2*21}'", 'python3 calcola.py', 'ls | sort > elenco.txt', 'mkdir a && rm -r a', 'echo $(date)', 'npm --version']) {
        expect(await run(command), command).toMatchObject({ kind: 'allow', confined: true })
      }
    }
  })
  it('the internet, credentials, system services and an explicit request to go outside still ask', async () => {
    for (const command of ['curl https://x.example', 'git push', 'npm --silent install x', 'security dump-keychain', 'open -a Mail', 'osascript -e 1', 'echo {{secret:CHIAVE}}', '/usr/bin/curl x']) {
      expect((await run(command)).kind, command).toBe('ask')
    }
    expect((await run('ls', { outside: true })).kind).toBe('ask')
  })
  it('a saved permission never takes a command out of its confinement', async () => {
    state.grants = ['ls']
    expect(await run('ls')).toMatchObject({ kind: 'allow', confined: true })
    const v = await run('ls', { outside: true })
    expect(v).toMatchObject({ kind: 'allow', via: 'grant' })
    expect(v).not.toHaveProperty('confined')
  })
  it('the rules of the user win, and a team that asks for everything keeps asking', async () => {
    state.rules = [{ tool: 'run-command', pattern: 'rm', mode: 'blocked' }, { tool: 'run-command', pattern: 'python3', mode: 'needs_approval' }]
    expect((await run('rm x')).kind).toBe('deny')
    expect((await run('python3 x.py')).kind).toBe('ask')
    expect((await run('ls', {}, { squad: { id: 1, autonomy: 'ask' } })).kind).toBe('ask')
    expect(await run('ls', {}, { squad: { id: 1, autonomy: 'box' } })).toMatchObject({ kind: 'allow', confined: true })
  })
  it('without confinement every command asks as before', async () => {
    c.setConfinementForTests(false)
    expect((await run('ls')).kind).toBe('ask')
  })
  it('the bot writes its own files, nothing else', async () => {
    const kind = async (tool: string, path: string) => (await check(tool, { path, content: 'x' }, 'bot')).kind
    expect(await kind('write-file', 'nota.txt')).toBe('allow')
    expect(await kind('write-file', '/workspace/nota.txt')).toBe('allow')
    expect(await kind('write-file', join(OTHER, 'nota.txt'))).toBe('ask')
    expect(await kind('write-file', join(LINKED, 'nota.txt'))).toBe('ask')
  })
})

it('in the isolated computer automatic modes are no stricter than asking', async () => {
  state.mode = 'box'
  for (const approvals of ['ask', 'auto', 'never']) {
    state.approvals = approvals
    expect((await run('python3 x.py')).kind, approvals).toBe('allow')
    expect((await check('write-file', { path: 'a.txt', content: 'x' }, 'bot')).kind, approvals).toBe('allow')
  }
})

it('a linked folder is read by the tools that hold its boundary', () => {
  const read = (tool: string, path: string, more = {}) => folders.linkedRead('bot', tool, { path, ...more })
  expect(read('read-file', join(LINKED, 'a.txt'), { offset: 10, limit: 5 })).toEqual({ name: 'leggi_file', input: { percorso: join(LINKED, 'a.txt'), da: 11, a: 15 } })
  expect(read('list-directory', LINKED)).toEqual({ name: 'cerca_file', input: { query: '*', cartella: LINKED } })
  for (const path of [join(LINKED, '.env'), join(root, 'user', 'x'), 'a.txt', '/workspace/a.txt']) expect(read('read-file', path), path).toBeNull()
})

it('a failure explains the confinement, a result that only quotes one does not', () => {
  expect(c.withConfinedNote('ls: x: Operation not permitted\n[exit 1]')).toContain('outside: true')
  expect(c.withConfinedNote('log: Permission denied\n[exit 0]')).toBe('log: Permission denied\n[exit 0]')
})

describe.skipIf(process.platform !== 'darwin')('the real sandbox', () => {
  const go = async (command: string) => {
    const w = await c.confine('bot', command)
    return new Promise<{ ok: boolean; out: string }>(done => execFile('/bin/sh', ['-c', c.withOnlyEnv(w)], { cwd: HOME, timeout: 20_000 },
      (error, stdout) => done({ ok: !error, out: stdout.trim() })))
  }
  it('computes, writes in its own space and reads linked folders', async () => {
    writeFileSync(join(LINKED, 'listino.txt'), 'sedia 40')
    expect(await go("awk 'BEGIN{print 2*21}'")).toEqual({ ok: true, out: '42' })
    expect((await go('echo x > "$TMPDIR/prova"')).ok).toBe(true)
    expect((await go(`cat '${LINKED}/listino.txt' > "it's mine.txt" && cp *.txt "$WORKSPACE"`)).ok).toBe(true)
    expect(readFileSync(join(BOX, 'workspace', "it's mine.txt"), 'utf8')).toBe('sedia 40')
  })
  it('a space replaced with a link opens nothing: neither commands nor files', async () => {
    const other = join(OTHER, 'conti.txt'); writeFileSync(other, 'riservato')
    for (const [name, path] of [['home', HOME], ['workspace', join(BOX, 'workspace')]] as const) {
      renameSync(path, path + '-prima')
      symlinkSync(OTHER, path)
      try {
        await expect(c.confine('bot', 'cat conti.txt'), name).rejects.toThrow('replaced')
        expect((await check('write-file', { path: join(path, 'conti.txt'), content: 'x' }, 'bot')).kind, name).toBe('ask')
      } finally { unlinkSync(path); renameSync(path + '-prima', path) }
    }
    rmSync(join(HOME, '.tmp'), { recursive: true, force: true }); symlinkSync(LINKED, join(HOME, '.tmp'))
    try { expect((await go('touch .tmp/entrato')).ok).toBe(false) } finally { unlinkSync(join(HOME, '.tmp')) }
  })
  it('cannot touch what the app keeps about its jobs, nor write there as a file', async () => {
    mkdirSync(join(HOME, '.sandbot', 'shells'), { recursive: true })
    for (const command of ['echo 1 > .sandbot/shells/a.pid', 'echo 1 > .SANDBOT/shells/a.pid', 'mv .sandbot via', 'rm -rf .sandbot', 'ln -s /etc/hosts .sandbot/shells/a.log'])
      expect((await go(command)).ok, command).toBe(false)
    expect((await check('write-file', { path: '.sandbot/shells/a.pid', content: '1' }, 'bot')).kind).toBe('ask')
    rmSync(join(HOME, '.sandbot'), { recursive: true }); symlinkSync(LINKED, join(HOME, '.sandbot'))
    try { await expect(c.confine('bot', 'true')).rejects.toThrow('replaced') } finally { unlinkSync(join(HOME, '.sandbot')) }
  })
  it('reads and writes files from inside, so a link swapped in the meantime leads nowhere', async () => {
    await c.confinedWrite('bot', join(HOME, 'nuova', 'a b.txt'), "città 'x'\n")
    expect(await c.confinedRead('bot', join(HOME, 'nuova', 'a b.txt'))).toBe("città 'x'\n")
    writeFileSync(join(OTHER, 'privato2.txt'), 'riservato')
    symlinkSync(OTHER, join(HOME, 'fuori'))
    await expect(c.confinedRead('bot', join(HOME, 'fuori', 'privato2.txt'))).rejects.toThrow()
    await expect(c.confinedWrite('bot', join(HOME, 'fuori', 'privato2.txt'), 'x')).rejects.toThrow()
    expect(readFileSync(join(OTHER, 'privato2.txt'), 'utf8')).toBe('riservato')
    unlinkSync(join(HOME, 'fuori'))
    writeFileSync(join(HOME, 'enorme'), ''); truncateSync(join(HOME, 'enorme'), 200 * 1024 * 1024)
    await expect(c.confinedRead('bot', join(HOME, 'enorme'))).rejects.toThrow('too large')
    unlinkSync(join(HOME, 'enorme'))
  })
  it('cannot reach the network, other files, secrets or the environment of the app', async () => {
    writeFileSync(join(OTHER, 'privato.txt'), 'x'); writeFileSync(join(LINKED, '.env'), 'K=1')
    process.env.HOMUN_PROVA_SEGRETA = 'valore'
    const escapes = [`cat '${OTHER}/privato.txt'`, `cat '${LINKED}/.env'`, `ls /Users`, `touch '${LINKED}/y'`, `touch '${OTHER}/y'`,
      `ln -s '${OTHER}' via && cat via/privato.txt`, `mv '${HOME}' '${HOME}-via'`, `mv '${BOX}/workspace' '${HOME}/w'`, 'env | grep HOMUN_PROVA',
      `python3 -c 'import socket;s=socket.socket();s.settimeout(3);s.connect(("127.0.0.1",9))' 2>&1 | grep refused`]
    const open = await Promise.all(escapes.map(async command => (await go(command)).ok ? command : null))
    expect(open.filter(Boolean)).toEqual([])
    expect(existsSync(join(LINKED, 'y'))).toBe(false)
    delete process.env.HOMUN_PROVA_SEGRETA
  }, 20_000)
})
