// W3 (runtime Windows): la risoluzione del server del bundle è PURA e
// portatile — su win32 si cerca `llama-server.exe`, su mac e linux resta
// `llama-server`; l'ordine delle cartelle (override → Resources → repo) e
// l'override SANDBOT_LLAMA_DIR non cambiano; una DIRECTORY con quel nome non
// vale. Tutto su una cartella temporanea, senza rete né processi: la
// piattaforma è un parametro, mai il process.platform dell'host.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../test-tmp'

const lm = await import('../local-model')

const TMP_ROOT = TEST_TMP_BASE + '/'
let tmp: string
beforeEach(() => {
  tmp = mkdtempSync(join(TMP_ROOT, 'sandbot-w3-llama-bin-'))
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(tmp, { recursive: true, force: true })
})

/** una cartella candidata SOTTO la temporanea (le parti possono avere spazi) */
const makeDir = (...parts: string[]): string => {
  const p = join(tmp, ...parts)
  mkdirSync(p, { recursive: true })
  return p
}
/** un file finto (basta che ESISTA: qui non si esegue niente) */
const makeFile = (inDir: string, name: string): string => {
  const p = join(inDir, name)
  writeFileSync(p, 'finto llama-server del test W3')
  return p
}
/** una DIRECTORY che si chiama come il server (archivio estratto male) */
const makeDirNamed = (inDir: string, name: string): string => {
  const p = join(inDir, name)
  mkdirSync(p, { recursive: true })
  return p
}
/** la cartella del bundle come la mette l'installer: «C:\Program Files\…» */
const programFiles = (): string => makeDir('Program Files', 'Homun', 'resources', 'vendor', 'llama')
const resources = (): string => makeDir('risorse', 'vendor', 'llama')
const repo = (): string => makeDir('repo', 'vendor', 'llama')

describe('W3: llamaServerFileName — il nome del file per piattaforma', () => {
  it('win32 → llama-server.exe', () => {
    expect(lm.llamaServerFileName('win32')).toBe('llama-server.exe')
  })

  it('mac e linux → llama-server, come prima (e anche le piattaforme non note)', () => {
    expect(lm.llamaServerFileName('darwin')).toBe('llama-server')
    expect(lm.llamaServerFileName('linux')).toBe('llama-server')
    expect(lm.llamaServerFileName('freebsd')).toBe('llama-server')
  })

  it('senza argomento vale la piattaforma dell\'host', () => {
    expect(lm.llamaServerFileName()).toBe(lm.llamaServerFileName(process.platform))
  })
})

describe('W3: resolveLlamaServerBin — risoluzione pura su filesystem temporaneo', () => {
  it('win32: trova llama-server.exe sotto «Program Files» (percorso con spazi, intatto)', () => {
    const d = programFiles()
    const exe = makeFile(d, 'llama-server.exe')
    expect(lm.resolveLlamaServerBin([d], 'win32')).toBe(exe)
    expect(exe).toBe(join(d, 'llama-server.exe'))
    expect(exe.includes('Program Files')).toBe(true)
  })

  it('win32: un `llama-server` senza .exe NON vale', () => {
    const d = programFiles()
    makeFile(d, 'llama-server')
    expect(lm.resolveLlamaServerBin([d], 'win32')).toBeNull()
  })

  it.each(['darwin', 'linux'])('%s: trova llama-server, e un .exe NON vale', (platform) => {
    const mac = makeDir('bundle', 'vendor', 'llama')
    makeFile(mac, 'llama-server.exe')
    expect(lm.resolveLlamaServerBin([mac], platform)).toBeNull()
    const bin = makeFile(mac, 'llama-server')
    expect(lm.resolveLlamaServerBin([mac], platform)).toBe(bin)
  })

  it('l\'ordine delle cartelle è quello che arriva: vince la PRIMA che ce l\'ha', () => {
    const [a, b] = [resources(), repo()]
    const second = makeFile(b, 'llama-server')
    expect(lm.resolveLlamaServerBin([a, b], 'linux')).toBe(second)
    const first = makeFile(a, 'llama-server')
    expect(lm.resolveLlamaServerBin([a, b], 'linux')).toBe(first)
    expect(lm.resolveLlamaServerBin([b, a], 'linux')).toBe(second)
  })

  it('una cartella senza il file si salta (assenza) e si passa alla dopo', () => {
    const d = makeDir('vuota', 'vendor', 'llama')
    const exe = makeFile(repo(), 'llama-server.exe')
    expect(lm.resolveLlamaServerBin([d, repo()], 'win32')).toBe(exe)
  })

  it('una DIRECTORY con quel nome NON vale: si salta e vince il file della cartella dopo', () => {
    const a = programFiles()
    makeDirNamed(a, 'llama-server.exe')
    makeDirNamed(a, 'llama-server')
    const exe = makeFile(repo(), 'llama-server.exe')
    expect(lm.resolveLlamaServerBin([a, repo()], 'win32')).toBe(exe)
    // e su mac/linux con la directory «llama-server»
    const m = resources()
    makeDirNamed(m, 'llama-server')
    const bin = makeFile(repo(), 'llama-server')
    expect(lm.resolveLlamaServerBin([m, repo()], 'darwin')).toBe(bin)
  })

  it('solo directory con quel nome → null (prima existsSync le prendeva per buone)', () => {
    const a = programFiles()
    makeDirNamed(a, 'llama-server.exe')
    makeDirNamed(a, 'llama-server')
    expect(lm.resolveLlamaServerBin([a], 'win32')).toBeNull()
    expect(lm.resolveLlamaServerBin([a], 'linux')).toBeNull()
  })

  it('assenza: niente da nessuna parte → null', () => {
    expect(lm.resolveLlamaServerBin([programFiles(), resources(), repo()], 'win32')).toBeNull()
    expect(lm.resolveLlamaServerBin([resources(), repo()], 'darwin')).toBeNull()
  })

  it('assenza: cartelle che non esistono, lista vuota o voci vuote → null (mai il cwd)', () => {
    const missing = join(tmp, 'non', 'esiste')
    expect(lm.resolveLlamaServerBin([missing], 'win32')).toBeNull()
    expect(lm.resolveLlamaServerBin([], 'linux')).toBeNull()
    expect(lm.resolveLlamaServerBin(['', missing], 'linux')).toBeNull()
  })

  it.skipIf(process.platform === 'win32')('un link simbolico rotto con quel nome è come se non ci fosse', () => {
    const d = resources()
    symlinkSync(join(tmp, 'sparito', 'llama-server'), join(d, 'llama-server'))
    const exe = makeFile(repo(), 'llama-server')
    expect(lm.resolveLlamaServerBin([d, repo()], 'linux')).toBe(exe)
  })
})

describe('W3: candidati e override SANDBOT_LLAMA_DIR — conservati su ogni piattaforma', () => {
  const REPO_TAIL = join('vendor', 'llama')

  it('override → SOLO quella cartella (niente Resources, niente repo), con il nome della piattaforma', () => {
    const o = programFiles()
    expect(lm.llamaDirCandidates({ SANDBOT_LLAMA_DIR: o }, '/non/usato/resources')).toEqual([o])
    const exe = makeFile(o, 'llama-server.exe')
    expect(lm.resolveLlamaServerBin(lm.llamaDirCandidates({ SANDBOT_LLAMA_DIR: o }, undefined), 'win32')).toBe(exe)
    expect(lm.resolveLlamaServerBin(lm.llamaDirCandidates({ SANDBOT_LLAMA_DIR: o }, undefined), 'linux')).toBeNull()
  })

  it('override a una cartella SENZA il server → null: NON ricade sulle altre', () => {
    const o = makeDir('override', 'vuota')
    makeFile(repo(), 'llama-server')
    expect(lm.resolveLlamaServerBin(lm.llamaDirCandidates({ SANDBOT_LLAMA_DIR: o }, undefined), 'linux')).toBeNull()
  })

  it('senza override: prima Resources/vendor/llama, poi il vendor/llama del repo (dev)', () => {
    const res = join(tmp, 'risorse', 'con spazi')
    const list = lm.llamaDirCandidates({}, res)
    expect(list[0]).toBe(join(res, 'vendor', 'llama'))
    expect(list.length).toBeGreaterThan(1)
    expect(list[list.length - 1]!.endsWith(REPO_TAIL)).toBe(true)
    // in dev (niente resourcesPath) resta il solo candidato del repo
    expect(lm.llamaDirCandidates({}, undefined)).toEqual([list[list.length - 1]])
    // e l'override vince sempre anche qui
    const o = makeDir('override', 'vendor', 'llama')
    expect(lm.llamaDirCandidates({ SANDBOT_LLAMA_DIR: o }, res)).toEqual([o])
  })

  it('llamaServerBin() VERO: segue l\'override e la piattaforma dell\'host, con gli spazi intatti', () => {
    const o = makeDir('Program Files', 'Homun', 'vendor', 'llama')
    vi.stubEnv('SANDBOT_LLAMA_DIR', o)
    // la piattaforma è quella dell'host: il file si chiama come dice la regola
    const bin = makeFile(o, lm.llamaServerFileName(process.platform))
    expect(lm.llamaServerBin()).toBe(bin)
    // e una directory con quel nome non vale nemmeno dall'entrata vera
    rmSync(bin)
    makeDirNamed(o, lm.llamaServerFileName(process.platform))
    expect(lm.llamaServerBin()).toBeNull()
  })
})
