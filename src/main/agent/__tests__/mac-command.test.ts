// fase cartelle-mac (CM6): comando_mac — i comandi veri sul Mac DENTRO la
// sandbox. SandboxManager (la libreria come libreria) e il lancio del processo
// sono INIETTATI: qui sono finti e registrano profilo, argv e ambiente; mai
// un comando vero sotto sandbox sulla casa (la prova vera è del revisore).
// ROSSI prima (la spec): il profilo contiene le zone segrete e le cartelle in
// scrittura di QUESTO bot e non di un altro; una pipeline di sola lettura
// passa senza approvazione dopo la concessione; `echo x > file` chiede;
// `mdfind` chiede; sandbox che non parte → nessuno spawn fuori.
import { describe, expect, it, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../../test-tmp'
import type { MacSpawner } from '../mac-command'
import { setDataDir } from '../../store/db'
import { addAgentFolder, removeAgentFolder, setAgentFolderMode } from '../../store/agent-folders'

const TMP = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-mac-command-'))
// la base dei vincoli è un symlink (/var → /private/var): la casa finta è QUELLA REALE
const BASE = realpathSync.native(TMP)
const HOME = join(BASE, 'macHome')
const DATA = join(BASE, 'data')
const SCARTIRAPIDE = join(BASE, 'tmp-comandi')
const A = join(HOME, 'Projects', 'alpha') // di bot-a, in scrittura
const R = join(HOME, 'Documenti') // di bot-a, in lettura
const B = join(HOME, 'Projects', 'beta') // di bot-b, in scrittura
const IDRA = join(HOME, 'Projects', 'competitoor', 'idra') // il caso eBay: di nessuno
const IDRA_SPAZIO = join(HOME, 'Projects', 'competitoor', 'idra ebay') // con uno spazio nel nome
const ctx = { home: HOME, dataDir: DATA, realpath: (p: string): string => realpathSync.native(p) }

const mac = await import('../mac-command')
const { analyzeCommand } = await import('../shell-ast')
const { folderToProposeOf } = await import('../folder-ask')
const { macSandboxEngine, hostSandboxEngine, MacSandboxUnavailableError, argvRunsSandboxExec } = await import('../host-engines')

/** Come shell-quote della libreria (macos-sandbox-utils.js: quote): la parola tra apici singoli, un apice dentro diventa '"'"' */
const quoteOne = (s: string): string => `'${s.replace(/'/g, `'"'"'`)}'`

/** Il SandboxManager finto: registra initialize e wrapWithSandboxArgv; può rifiutare. La riga avvolta è quella VERA della libreria: env … /usr/bin/sandbox-exec -p <profilo> <shell> -c <comando> */
interface FakeManager {
  initialized: unknown[]
  wraps: Array<{ command: string; config: unknown; cwd: string | undefined; commandId: string | undefined }>
  failInitialize?: Error
  failWrap?: Error
  supported?: boolean
  wrapWithSandboxArgv?: (command: string, shell: unknown, config: unknown, signal: unknown, cwd: string | undefined, options: { commandId?: string } | undefined) => Promise<{ argv: string[]; env: NodeJS.ProcessEnv }>
}
const fakeManager = (): FakeManager => {
  const fake = { initialized: [], wraps: [], supported: true } as FakeManager & Record<string, unknown>
  fake.initialize = async (cfg: unknown) => { if (fake.failInitialize) throw fake.failInitialize; fake.initialized.push(cfg) }
  fake.isSupportedPlatform = () => fake.supported !== false
  fake.wrapWithSandboxArgv = async (command: string, _shell: unknown, config: unknown, _signal: unknown, cwd: string | undefined, options: { commandId?: string } | undefined) => {
    if (fake.failWrap) throw fake.failWrap
    fake.wraps.push({ command, config, cwd, commandId: options?.commandId })
    return { argv: ['/bin/bash', '-c', `env /usr/bin/sandbox-exec -p '(profilo)' /bin/bash -c ${quoteOne(command)}`], env: { PATH: '/usr/bin:/bin' } }
  }
  return fake
}
interface Spawned { argv: string[]; env: NodeJS.ProcessEnv; cwd?: string; timeoutMs: number }
const SPAWNED: Spawned[] = []
let answer: { stdout: string; stderr: string; exitCode: number; timedOut?: boolean } = { stdout: '', stderr: '', exitCode: 0 }
const fakeSpawn: MacSpawner = async (argv, opts) => {
  SPAWNED.push({ argv, ...opts })
  return answer
}
const isDir = (p: string): boolean => existsSync(p) && !p.includes('.')
const sandboxWith = (m: FakeManager) => macSandboxEngine({ manager: m as never, sandboxExecExists: () => true })
const deps = (m: FakeManager, extra: Record<string, unknown> = {}) => ({ ctx, sandbox: sandboxWith(m), spawn: fakeSpawn, tmpBase: SCARTIRAPIDE, isDir, ...extra })

beforeAll(() => {
  setDataDir(DATA)
  for (const d of [A, R, B, IDRA, IDRA_SPAZIO, join(HOME, '.ssh'), join(HOME, 'Library', 'Keychains'), SCARTIRAPIDE]) mkdirSync(d, { recursive: true })
  writeFileSync(join(A, 'vecchio.txt'), 'vecchio')
})
afterAll(() => rmSync(TMP, { recursive: true, force: true }))
beforeEach(() => {
  SPAWNED.length = 0
  answer = { stdout: '', stderr: '', exitCode: 0 }
})

describe('CM6: il profilo della sandbox — le zone segrete e le cartelle in scrittura di QUESTO bot', () => {
  it('denyRead viene da sensitiveZones di CM1 (la lista unica, non una copia): la cartella dati, .ssh, i portachiavi, più i file .env', async () => {
    const { sensitiveZones } = await import('../folder-boundary')
    const p = mac.macSandboxProfile({ ctx, writeFolders: [A], tmpDir: '/x/tmp' })
    const deny = p.filesystem.denyRead.map((e) => String(e))
    for (const z of sensitiveZones(ctx)) expect(deny, z).toContain(z)
    expect(deny).toEqual(expect.arrayContaining([DATA, join(HOME, '.ssh'), join(HOME, 'Library', 'Keychains'), '/**/.env', '/**/.env.*']))
    // la validazione della libreria accetta il profilo
    const { SandboxRuntimeConfigSchema } = await import('@anthropic-ai/sandbox-runtime')
    expect(() => SandboxRuntimeConfigSchema.parse(p)).not.toThrow()
  })

  it('scrittura SOLO nelle cartelle in write del bot e nella temporanea del comando; la rete nessuna e i socket nessuno', () => {
    const p = mac.macSandboxProfile({ ctx, writeFolders: [A], tmpDir: '/x/tmp' })
    expect(p.filesystem.allowWrite).toEqual([A, '/x/tmp'])
    expect(p.network).toMatchObject({ allowedDomains: [], deniedDomains: [], allowUnixSockets: [], allowLocalBinding: false })
    // le scritture di cortesia della libreria (/tmp/claude, i log) sono chiuse
    expect(p.filesystem.denyWrite).toEqual(expect.arrayContaining(['/tmp/claude', '~/.npm/_logs']))
  })

  it('dal bot: il profilo porta le cartelle in SCRITTURA di questo bot (non quelle in lettura, non quelle di un altro bot)', async () => {
    addAgentFolder('bot-a', A, 'write')
    addAgentFolder('bot-a', R, 'read')
    addAgentFolder('bot-b', B, 'write')
    const m = fakeManager()
    await mac.runMacCommand('bot-a', { command: 'ls ~' }, deps(m))
    const cfg = m.wraps[0]!.config as { filesystem: { allowWrite: string[] } }
    const allow = cfg.filesystem.allowWrite.map((p) => (String(p).startsWith(SCARTIRAPIDE) ? '<tmp>' : String(p)))
    expect(allow).toEqual([A, '<tmp>'])
    expect(cfg.filesystem.allowWrite).not.toContain(R)
    expect(cfg.filesystem.allowWrite).not.toContain(B)
  })
})

describe('CM6: i due livelli di approvazione (macCommandClass e macCommandVerdict, PURI)', () => {
  const cls = async (command: string) => mac.macCommandClass(await analyzeCommand(command))

  it('una pipeline di sola lettura (ls | grep) è di sola lettura; senza concessione chiede con le chiavi, con le concessioni passa', async () => {
    const c = await cls('ls -la ~/Projects | grep -i idra')
    expect(c.readOnly).toBe(true)
    expect(c.keys).toEqual(['ls', 'grep'])
    const a = await analyzeCommand('ls -la ~/Projects | grep -i idra')
    expect(mac.macCommandVerdict(a, [])).toMatchObject({ kind: 'ask', keys: ['ls', 'grep'], readOnly: true })
    expect(mac.macCommandVerdict(a, ['ls'])).toMatchObject({ kind: 'ask' }) // manca grep
    expect(mac.macCommandVerdict(a, ['ls', 'grep'])).toMatchObject({ kind: 'allow', via: 'grant' })
  })

  it('`echo x > file` NON è di sola lettura (scrive): chiede, e la card dice che scrive e quale chiave concede (fase comandi-mac, CM-B: con la concessione di `echo` passa)', async () => {
    const a = await analyzeCommand('echo x > file')
    expect((await cls('echo x > file')).readOnly).toBe(false)
    const d = mac.macCommandVerdict(a, [])
    expect(d).toMatchObject({ kind: 'ask', keys: ['echo'], readOnly: false, always: { offered: true } })
    expect(d.reasons.join(' ')).toMatch(/writes to a file/)
    expect(mac.macCommandVerdict(a, ['echo'])).toMatchObject({ kind: 'allow', via: 'grant' })
  })

  it('`ls > elenco.txt` (redirezione in scrittura su un comando dell’elenco) chiede; `ls 2>/dev/null` è di sola lettura', async () => {
    expect((await cls('ls > elenco.txt')).readOnly).toBe(false)
    expect((await cls('ls 2>/dev/null')).readOnly).toBe(true)
  })

  it('mdfind NON è nell’elenco: chiede sempre', async () => {
    const c = await cls('mdfind -onlyin ~/Projects idra')
    expect(c.readOnly).toBe(false)
    expect(c.reasons[0]).toMatch(/mdfind is not in the read-only list/)
    expect(c.uis[0]).toMatchObject({ id: 'approval.macNotReadOnly', values: { key: 'mdfind' } })
  })

  it('nell’elenco ma con un’opzione che scrive o esegue (sort -o, rg --pre, find -exec) NON è sola lettura; le sostituzioni di comando nemmeno', async () => {
    for (const cmd of ['sort -o out.txt elenco.txt', 'sort --output=out.txt elenco.txt', 'rg --pre ./converti x ~/Projects', 'find ~/Projects -name x -exec rm {} \\;', 'ls $(echo ~)', 'cat ~/x | mdfind idra']) {
      expect((await cls(cmd)).readOnly, cmd).toBe(false)
    }
    expect((await cls('sort elenco.txt | uniq -c | head -5')).readOnly).toBe(true)
  })
})

describe('fase comandi-mac (CM-A): cd, pwd, echo, printf, basename, dirname, true sono di sola lettura', () => {
  const cls = async (command: string) => mac.macCommandClass(await analyzeCommand(command))
  const IDRA = '~/Projects/competitoor/idra'

  it('le righe del 5/12 (il bot legge la cartella locale delle idra) sono di sola lettura: niente card per cd ed echo', async () => {
    const righe = [
      `ls ${IDRA} | head -50; echo ---; ls ${IDRA} | wc -l`,
      `cd ${IDRA} && ls ${IDRA} | head -20`
    ]
    for (const riga of righe) {
      const c = await cls(riga)
      expect(c.readOnly, riga).toBe(true)
      expect(c.reasons, riga).toEqual([])
    }
    expect((await cls(righe[0]!)).keys).toEqual(['ls', 'head', 'echo', 'wc'])
    expect((await cls(righe[1]!)).keys).toEqual(['cd', 'ls', 'head'])
    // col verdetto: dopo le concessioni delle chiavi la riga passa
    expect(mac.macCommandVerdict(await analyzeCommand(righe[1]!), ['cd', 'ls', 'head'])).toMatchObject({ kind: 'allow', via: 'grant' })
  })

  it('nell’elenco CHIUSO entrano SOLO cd, pwd, echo, printf, basename, dirname, true (nessun altro)', async () => {
    expect([...mac.READ_ONLY_MAC_COMMANDS]).toEqual([
      'ls', 'find', 'rg', 'grep', 'cat', 'head', 'tail', 'wc', 'file', 'stat', 'du', 'sort', 'uniq', 'cut',
      'cd', 'pwd', 'echo', 'printf', 'basename', 'dirname', 'true'
    ])
    for (const riga of ['cd ~/Projects', 'pwd', 'echo ---', "printf '%s\\n' a b", 'basename ~/x/y.txt', 'dirname ~/x/y.txt', 'true']) {
      expect((await cls(riga)).readOnly, riga).toBe(true)
    }
  })

  it('le redirezioni in scrittura restano bloccate dal controllo che c’è: `echo x > /tmp/f` NON è sola lettura', async () => {
    for (const riga of ['echo x > /tmp/f', 'cd /tmp && echo ok >> log.txt', 'printf ok > out.txt']) {
      const c = await cls(riga)
      expect(c.readOnly, riga).toBe(false)
      expect(c.reasons[0], riga).toMatch(/writes to a file/)
    }
  })

  it('`printf -v x y` assegna una variabile: NON è sola lettura (NOT_READ_ONLY_FLAGS)', async () => {
    for (const riga of ['printf -v x y', 'printf -v x']) {
      const c = await cls(riga)
      expect(c.readOnly, riga).toBe(false)
      expect(c.reasons[0], riga).toMatch(/printf -v writes a file or runs a command/)
    }
    expect((await cls("printf '%s\\n' a b")).readOnly).toBe(true)
  })
})

describe('fase comandi-mac (CM-B): MAC_NEVER_ALWAYS e il «Consenti sempre» della card (PURO)', () => {
  const always = async (command: string) => mac.macAlwaysOf(await analyzeCommand(command))

  it('la lista CHIUSA dei comandi che parlano coi SERVIZI del sistema: quella della spec, più quelli che il profilo della sandbox NON chiude', () => {
    expect([...mac.MAC_NEVER_ALWAYS]).toEqual([
      'mdfind', 'open', 'osascript', 'security', 'launchctl', 'defaults', 'kill', 'pkill', 'killall', 'shortcuts', 'automator', 'pbcopy', 'pbpaste', 'screencapture',
      'mdls', 'log', 'lsappinfo', 'codesign', 'productsign', 'pmset'
    ])
  })

  it('offerto per una riga di sola lettura e per una di livello 2 (scrive, non è nell’elenco); spento col motivo per le esclusioni', async () => {
    for (const riga of ['ls ~ | head -5', 'cd x && ls | head -20']) {
      expect(await always(riga), riga).toEqual({ offered: true, readOnly: true })
    }
    for (const riga of ['echo x > file', 'git status', 'mkdir -p out', 'sort -o out.txt in.txt']) {
      expect(await always(riga), riga).toEqual({ offered: true, readOnly: false })
    }
    const spento: Array<[string, string, string | undefined, string | undefined]> = [
      // [riga, motivo, il comando del motivo, l'UiText del motivo (i servizi: lo compone il renderer)]
      ['ls $(echo ~)', 'substitution', undefined, 'approval.rcSubstitution'],
      ['cat {{secret:TOKEN}}', 'credentials', undefined, 'approval.rcCredentials'],
      ['FOO=1 ls ~', 'env', 'ls', 'approval.rcEnv'],
      ['bash -c "ls ~"', 'neverAuto', 'bash', 'approval.rcRunsCommands'],
      ['find ~ -name x -delete', 'neverAuto', 'find', 'approval.rcRunsCommands'],
      ['rg --pre ./converti x ~', 'neverAuto', 'rg', 'approval.rcRunsCommands'],
      ['npx -c "ls ~"', 'neverAuto', 'npx', 'approval.rcRunsCommands'],
      ['caffeinate -i npm test', 'neverAuto', 'caffeinate', 'approval.rcRunsCommands'],
      ['mdfind -onlyin ~ idra', 'service', 'mdfind', undefined],
      ['/usr/bin/security find-generic-password -w x', 'service', 'security', undefined],
      ['osascript -e "beep"', 'neverAuto', 'osascript', 'approval.rcRunsCommands'],
      ['git credential fill', 'service', 'git credential', undefined],
      ['git credential-osxkeychain get', 'service', 'git credential-osxkeychain', undefined]
    ]
    for (const [riga, reason, key, ui] of spento) {
      const v = await always(riga)
      expect(v, riga).toMatchObject({ offered: false, reason, ...(key ? { key } : {}) })
      expect(v.ui?.id, riga).toBe(ui)
    }
  })

  it('il verdetto: una riga esclusa chiede anche con tutte le concessioni; una concessione vale per TUTTE le chiavi della riga, di sola lettura o no', async () => {
    expect(mac.macCommandVerdict(await analyzeCommand('mdfind -onlyin ~ idra'), ['mdfind'])).toMatchObject({ kind: 'ask', keys: [], always: { offered: false, reason: 'service', key: 'mdfind' } })
    const b = await analyzeCommand('cd x && ls | head -20')
    expect(mac.macCommandVerdict(b, ['cd', 'ls'])).toMatchObject({ kind: 'ask', keys: ['cd', 'ls', 'head'], always: { offered: true } })
    expect(mac.macCommandVerdict(b, ['cd', 'ls', 'head'])).toMatchObject({ kind: 'allow', via: 'grant' })
    const c = await analyzeCommand('echo x > file')
    expect(mac.macCommandVerdict(c, [])).toMatchObject({ kind: 'ask', keys: ['echo'], reasons: ['writes to a file (redirection)', 'echo requires approval'] })
    expect(mac.macCommandVerdict(c, ['echo'])).toMatchObject({ kind: 'allow', via: 'grant' })
  })
})

describe('fase comandi-mac (CM-D): le cartelle restano separate — una concessione «sempre» non apre nessuna cartella', () => {
  it('il profilo della sandbox è lo stesso con o senza concessioni di mkdir e cp: la scrittura resta SOLO nelle cartelle in write del bot', async () => {
    const { addGrant, listGrants, removeGrant } = await import('../../store/db')
    addAgentFolder('bot-a', A, 'write')
    addAgentFolder('bot-b', B, 'write')
    // la temporanea del comando cambia a ogni corsa: nel confronto è «<tmp>»
    const tmpRe = new RegExp(`${SCARTIRAPIDE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/sandbot-mac-[\\w]+`, 'g')
    const normPath = (p: string): string => p.replace(tmpRe, '<tmp>')
    const norm = (cfg: unknown): string => JSON.stringify(cfg).replace(tmpRe, '<tmp>')
    const senza = fakeManager()
    await mac.runMacCommand('bot-a', { command: 'mkdir -p sotto' }, deps(senza))
    const profiloPrima = norm(senza.wraps[0]!.config)
    expect((senza.wraps[0]!.config as { filesystem: { allowWrite: string[] } }).filesystem.allowWrite.map(normPath)).toEqual([A, '<tmp>'])
    // le concessioni «sempre» di mkdir e cp: una del bot e una di tutti i bot
    const idPrima = listGrants().length
    try {
      addGrant('comando_mac', 'mkdir', undefined, undefined, 'bot-a')
      addGrant('comando_mac', 'cp', undefined, undefined, null)
      expect(listGrants().slice(idPrima).map((g) => [g.tool, g.target, g.agentId])).toEqual([['comando_mac', 'mkdir', 'bot-a'], ['comando_mac', 'cp', null]])
      const con = fakeManager()
      await mac.runMacCommand('bot-a', { command: 'mkdir -p sotto && cp vecchio.txt copia.txt' }, deps(con))
      expect(norm(con.wraps[0]!.config)).toBe(profiloPrima)
    } finally {
      for (const g of listGrants().slice(idPrima)) removeGrant(g.id)
    }
  })
})

describe('CM6: l’esecuzione — dentro la sandbox, con il profilo del bot', () => {
  it('il comando parte con l’argv della libreria, dalla home, con la temporanea del comando come TMPDIR (in scrittura nel profilo) e rg nel PATH; la temporanea si cancella', async () => {
    const m = fakeManager()
    answer = { stdout: 'alpha\nbeta\n', stderr: '', exitCode: 0 }
    const r = await mac.runMacCommand('bot-a', { command: 'ls ~/Projects' }, deps(m))
    expect(m.initialized).toHaveLength(1)
    expect(m.wraps[0]).toMatchObject({ command: 'ls ~/Projects', cwd: HOME })
    expect(SPAWNED).toHaveLength(1)
    expect(SPAWNED[0]!.argv[0]).toBe('/bin/bash')
    expect(SPAWNED[0]!.cwd).toBe(HOME)
    const { TMPDIR } = SPAWNED[0]!.env // la temporanea del comando, come la riceve il processo
    const tmp = String(TMPDIR)
    expect(tmp.startsWith(realpathSync.native(SCARTIRAPIDE))).toBe(true)
    expect(existsSync(tmp)).toBe(false)
    expect((m.wraps[0]!.config as { filesystem: { allowWrite: string[] } }).filesystem.allowWrite).toContain(tmp)
    expect(SPAWNED[0]!.env.PATH!.startsWith('/usr/bin:/bin')).toBe(false) // rg (il binario di @vscode/ripgrep) viene prima
    expect(SPAWNED[0]!.timeoutMs).toBe(mac.MAC_COMMAND_TIMEOUT_MS)
    expect(r.ok).toBe(true)
    expect(r.output).toContain('<dato_esterno origine="comando" comando="ls ~/Projects">')
    expect(r.output).toMatch(/alpha\nbeta/)
    expect(r.output).toContain('</dato_esterno>')
    expect(r.output).toContain('Exit code: 0.')
    expect(r.meta).toMatchObject({ macCommand: true, readOnly: true, exitCode: 0 })
  })

  it('ogni invocazione ha il suo commandId (mai lo stesso due volte) e la libreria si inizializza UNA volta', async () => {
    const m = fakeManager()
    const engine = sandboxWith(m)
    await mac.runMacCommand('bot-a', { command: 'ls ~' }, { ctx, sandbox: engine, spawn: fakeSpawn, tmpBase: SCARTIRAPIDE, isDir })
    await mac.runMacCommand('bot-a', { command: 'ls ~' }, { ctx, sandbox: engine, spawn: fakeSpawn, tmpBase: SCARTIRAPIDE, isDir })
    expect(m.initialized).toHaveLength(1)
    expect(new Set(m.wraps.map((w) => w.commandId)).size).toBe(2)
  })

  it('l’uscita oltre 30.000 caratteri si taglia e lo dice; il tempo scaduto lo dice', async () => {
    const m = fakeManager()
    answer = { stdout: 'x'.repeat(40_000), stderr: 'errore finale', exitCode: 0 }
    const r = await mac.runMacCommand('bot-a', { command: 'cat ~/grande.txt' }, deps(m))
    expect(r.output).toContain('cut at 30000 characters')
    expect(r.output).toContain('errore finale')
    expect(r.meta).toMatchObject({ truncated: true })
    answer = { stdout: 'inizio', stderr: '', exitCode: -1, timedOut: true }
    const t = await mac.runMacCommand('bot-a', { command: 'tail -f ~/log.txt' }, deps(m))
    expect(t.output).toMatch(/did not finish within 120 s and was stopped/)
    expect(t.meta).toMatchObject({ timedOut: true })
  })

  it('la sandbox NON parte (errore della libreria, sandbox-exec mancante, piattaforma senza): NESSUN spawn, l’errore in parole dice di usare cerca_file e leggi_file', async () => {
    const m = fakeManager()
    m.failWrap = new Error('proxy did not start')
    const r = await mac.runMacCommand('bot-a', { command: 'ls ~' }, deps(m))
    expect(SPAWNED).toEqual([])
    expect(r.ok).toBe(false)
    expect(r.output).toMatch(/commands on the Mac are not available/)
    expect(r.output).toMatch(/cerca_file and leggi_file/)
    expect(r.meta).toMatchObject({ unavailable: true, error: true })

    const m2 = fakeManager()
    m2.failInitialize = new Error('boom')
    expect((await mac.runMacCommand('bot-a', { command: 'ls ~' }, deps(m2))).ok).toBe(false)
    const noExec = macSandboxEngine({ manager: fakeManager() as never, sandboxExecExists: () => false })
    expect((await mac.runMacCommand('bot-a', { command: 'ls ~' }, { ctx, sandbox: noExec, spawn: fakeSpawn, tmpBase: SCARTIRAPIDE })).ok).toBe(false)
    expect((await mac.runMacCommand('bot-a', { command: 'ls ~' }, { ctx, sandbox: null, spawn: fakeSpawn, tmpBase: SCARTIRAPIDE })).output).toMatch(/not available/)
    expect(SPAWNED).toEqual([])
    expect(readdirSync(SCARTIRAPIDE)).toEqual([]) // nemmeno la temporanea resta
  })

  it('la libreria restituisce il comando NUDO (profilo senza restrizioni: `return command`): l’argv non passa da sandbox-exec → NESSUNO spawn, l’errore in parole', async () => {
    const m = fakeManager()
    m.wrapWithSandboxArgv = async (command: string) => ({ argv: ['/bin/bash', '-c', command], env: { PATH: '/usr/bin:/bin' } }) // nudo, come `return command`
    const r = await mac.runMacCommand('bot-a', { command: 'ls ~' }, deps(m))
    expect(SPAWNED).toEqual([])
    expect(r.ok).toBe(false)
    expect(r.output).toMatch(/commands on the Mac are not available/)
    expect(r.output).toMatch(/cerca_file and leggi_file/)
    expect(r.meta).toMatchObject({ unavailable: true, error: true })
    expect(readdirSync(SCARTIRAPIDE)).toEqual([]) // nemmeno la temporanea resta

    // PURA: passa da sandbox-exec solo con le forme della libreria
    const f = argvRunsSandboxExec
    // [shell, -c, "env … /usr/bin/sandbox-exec -p <profilo> <shell> -c <comando>"], le parole di shell-quote (nude o tra apici)
    expect(f(['/bin/bash', '-c', "env HTTP_PROXY=http://127.0.0.1:1 /usr/bin/sandbox-exec -p '(version 1) (allow default)' /bin/bash -c 'ls ~'"], 'ls ~')).toBe(true)
    expect(f(['/bin/bash', '-c', `env -u AWS_SECRET_ACCESS_KEY /usr/bin/sandbox-exec -p '(profilo)' /bin/bash -c 'echo '"'"'ciao'"'"''`], "echo 'ciao'")).toBe(true)
    expect(f(['/bin/bash', '-c', 'env /usr/bin/sandbox-exec -p \'(profilo)\' /bin/bash -c ls'], 'ls')).toBe(true)
    // sandbox-exec in testa (profilo non vuoto)
    expect(f(['/usr/bin/sandbox-exec', '-p', '(profilo)', '/bin/bash', '-c', 'ls'], 'ls')).toBe(true)
    expect(f(['/usr/bin/sandbox-exec', '-p', '', '/bin/bash', '-c', 'ls'], 'ls')).toBe(false)
    // il comando NUDO, anche quando nomina sandbox-exec
    expect(f(['/bin/bash', '-c', 'ls ~'], 'ls ~')).toBe(false)
    expect(f(['/bin/bash', '-c', 'ls'], 'ls')).toBe(false)
    expect(f(['/bin/bash', '-c', '/usr/bin/sandbox-exec -p p ls'], '/usr/bin/sandbox-exec -p p ls')).toBe(false)
    // un’avvolgimento senza sandbox-exec, o con un profilo vuoto, o un’altra forma
    expect(f(['/bin/bash', '-c', 'env X=1 /bin/bash -c ls'], 'ls')).toBe(false)
    expect(f(['/bin/bash', '-c', `env /usr/bin/sandbox-exec -p '' /bin/bash -c 'ls'`], 'ls')).toBe(false)
    expect(f(['/bin/bash', '-c', `env /usr/bin/sandbox-exec -p '(profilo)' /bin/bash -c 'altro'`], 'ls')).toBe(false)
    expect(f([], 'ls')).toBe(false)
    expect(f(['/bin/bash', '-c', ''], '')).toBe(false)
  })

  it('l’interfaccia per OS: su macOS c’è la sandbox, sugli altri OS no (null); il motore è uno per processo', () => {
    expect(hostSandboxEngine('darwin', { manager: fakeManager() as never, sandboxExecExists: () => true })?.os).toBe('macos')
    expect(hostSandboxEngine('linux')).toBeNull()
    expect(hostSandboxEngine('win32')).toBeNull()
    expect(new MacSandboxUnavailableError('x').code).toBe('mac_sandbox_unavailable')
  })

  it('senza la libreria iniettata il motore rifiuta una piattaforma non supportata PRIMA di inizializzare', async () => {
    const m = fakeManager()
    m.supported = false
    await expect(sandboxWith(m).wrap('ls', mac.macSandboxProfile({ ctx, writeFolders: [], tmpDir: '/x' }), { commandId: 'c1' })).rejects.toBeInstanceOf(MacSandboxUnavailableError)
    expect(m.initialized).toEqual([])
  })
})

describe('CM6: il caso eBay — una cartella fuori da quelle collegate nell’uscita', () => {
  it('le cartelle fuori da quelle del bot si segnalano SOLO se passano da folderBoundary (mai una zona segreta, la casa, un file, una cartella del bot)', () => {
    const out = [
      IDRA,
      join(HOME, '.ssh', 'id_rsa'), // zona segreta
      '~', // la casa
      join(A, 'vecchio.txt'), // un file
      A, // cartella del bot
      B, // di un altro bot: fuori da quelle collegate a bot-a → si segnala
      join(HOME, 'Projects', 'competitoor', 'idra', 'ebay') // dentro la prima: un'altra cartella
    ].join('\n')
    const found = mac.foldersOutsideOf(out, { ctx, linked: [A, R], isDir })
    expect(found.map((f) => f.path)).toEqual([IDRA, B])
    expect(found[0]!.shortPath).toBe('~/Projects/competitoor/idra')
  })

  it('i nomi con spazi si leggono (ls li stampa con «\\ »); fuori dalla casa non si propone', () => {
    const found = mac.foldersOutsideOf([`${IDRA_SPAZIO.replace(/ /g, '\\ ')}:`, '/opt/homebrew/bin', '/usr/bin'].join('\n'), { ctx, linked: [], isDir: (p) => p === IDRA_SPAZIO || p === '/opt/homebrew/bin' })
    expect(found.map((f) => f.path)).toEqual([IDRA_SPAZIO])
  })

  it('dal comando: una sola cartella fuori → meta.foldersOutside con quella e la nota; folderToProposeOf la dà al loop (mai con error o con più di una)', async () => {
    const m = fakeManager()
    answer = { stdout: `${IDRA}\n${A}\n`, stderr: '', exitCode: 0 }
    const r = await mac.runMacCommand('bot-a', { command: `find ~/Projects -type d -name idra` }, deps(m, { folders: [{ path: A, mode: 'read' }] }))
    expect(r.meta.foldersOutside).toEqual([{ path: IDRA, shortPath: '~/Projects/competitoor/idra' }])
    expect(r.output).toMatch(/1 folder in this output is outside the folders linked to this bot: ~\/Projects\/competitoor\/idra/)
    expect(folderToProposeOf(r.meta)).toMatchObject({ path: IDRA, shortPath: '~/Projects/competitoor/idra', purpose: 'cerca' })
    expect(folderToProposeOf({ foldersOutside: [{ path: IDRA }, { path: B }] })).toBeNull()
    expect(folderToProposeOf({ foldersOutside: [{ path: IDRA }], error: true })).toBeNull()
    expect(folderToProposeOf({})).toBeNull()
  })

  it('più di una: la nota elenca (prime 5) e dice di chiedere all’utente; nessuna: niente nota', async () => {
    const m = fakeManager()
    answer = { stdout: `${IDRA}\n${B}\n`, stderr: '', exitCode: 0 }
    const r = await mac.runMacCommand('bot-a', { command: 'find ~/Projects -maxdepth 2 -type d' }, deps(m, { folders: [] }))
    expect(r.output).toMatch(/2 folders in this output are outside/)
    expect(folderToProposeOf(r.meta)).toBeNull()
    answer = { stdout: `${A}\n`, stderr: '', exitCode: 0 }
    const none = await mac.runMacCommand('bot-a', { command: 'ls ~/Projects/alpha' }, deps(m, { folders: [{ path: A, mode: 'read' }] }))
    expect(none.output).not.toMatch(/outside the folders/)
    expect(none.meta).not.toMatchObject({ foldersOutside: true })
  })
})

describe('folder permissions during command preparation', () => {
  it.each(['unlink', 'read', 'other bot', 'added'])('checks the prepared write access before launch: %s', async change => {
    const id = 'pending-' + change
    addAgentFolder(id, A, 'write')
    addAgentFolder(id, R, 'read')
    addAgentFolder(id + '-other', A, 'write')
    const manager = fakeManager()
    const wrap = manager.wrapWithSandboxArgv!
    manager.wrapWithSandboxArgv = async (...args) => {
      const prepared = await wrap(...args)
      if (change === 'unlink') removeAgentFolder(id, A)
      if (change === 'read') setAgentFolderMode(id, A, 'read')
      if (change === 'other bot') removeAgentFolder(id + '-other', A)
      if (change === 'added') setAgentFolderMode(id, R, 'write')
      return prepared
    }
    const result = await mac.runMacCommand(id, { command: 'ls ~' }, deps(manager))
    const profile = manager.wraps[0]!.config as { filesystem: { allowWrite: string[] } }
    expect(profile.filesystem.allowWrite).toContain(A)
    expect(profile.filesystem.allowWrite).not.toContain(R)
    const revoked = change === 'unlink' || change === 'read'
    expect(SPAWNED).toHaveLength(revoked ? 0 : 1)
    expect(result.ok).toBe(!revoked)
    if (revoked) expect(result.meta).toMatchObject({ error: true, foldersChanged: true })
    expect(readdirSync(SCARTIRAPIDE)).toEqual([])
  })
})

it('stops a compound local command when the second grant changes before launch', async () => {
  const { addGrant, listGrants, removeGrant } = await import('../../store/db')
  const { check, localGrantCheck } = await import('../permissions')
  const id = 'compound'
  const input = { command: 'ls ~ | grep report' }
  for (const key of ['ls', 'grep']) addGrant('comando_mac', key, undefined, undefined, id)
  const checkGrant = localGrantCheck(await check('comando_mac', input, id))
  expect(checkGrant?.()).toBe(true)
  const manager = fakeManager()
  const wrap = manager.wrapWithSandboxArgv!
  manager.wrapWithSandboxArgv = async (...args) => {
    const prepared = await wrap(...args)
    const grant = listGrants().find(g => g.agentId === id && g.target === 'grep')!
    removeGrant(grant.id)
    addGrant('comando_mac', 'grep', undefined, undefined, id)
    return prepared
  }
  const result = await mac.runMacCommand(id, input, { ...deps(manager), grantCurrent: checkGrant })
  expect(result.ok).toBe(false)
  expect(checkGrant?.()).toBe(false)
  expect(SPAWNED).toHaveLength(0)
})

it('a routine loses its consent when the person switches it off before launch, the chat keeps it', async () => {
  const { addGrant, listGrants } = await import('../../store/db')
  const { check, localGrantCheck } = await import('../permissions')
  const { setRoutineConsent } = await import('../../../daemon/routine-consents')
  const id = 'switched-off'
  addGrant('comando_mac', 'ls', undefined, undefined, id, true)
  const [routine, chat] = await Promise.all([true, false].map(async unattended =>
    localGrantCheck(await check('comando_mac', { command: 'ls ~' }, id, { unattended }))))
  expect([routine?.(), chat?.()]).toEqual([true, true])
  setRoutineConsent(listGrants().find(g => g.agentId === id)!.id, false)
  expect([routine?.(), chat?.()]).toEqual([false, true])
})

it('signals the running sandbox and withholds output after a downgrade', async () => {
  const id = 'in-progress'
  addAgentFolder(id, A, 'write')
  let interrupted = false
  const result = await mac.runMacCommand(id, { command: 'ls ~' }, {
    ...deps(fakeManager()),
    spawn: async (_argv, { signal }) => {
      setAgentFolderMode(id, A, 'read')
      interrupted = signal?.aborted === true
      return { stdout: 'late result', stderr: '', exitCode: 0 }
    }
  })
  expect(interrupted).toBe(true)
  expect(result.ok).toBe(false)
  expect(result.output).not.toContain('late result')
})
