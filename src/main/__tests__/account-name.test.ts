// BR4 (fase barra-ritocchi): in fondo alla barra CHI SEI — il nome completo
// dell'account macOS, letto nel main UNA volta all'avvio. Qui:
//   - la funzione PURA che sceglie il nome (pieno → pieno; vuoto → username;
//     errore → username);
//   - la lettura: `/usr/bin/id -F` con execFile (SENZA shell, col tetto di
//     tempo), il ripiego in os.userInfo().username, e il nome delle sonde;
//   - la via di oggi verso il renderer: preload, IPC e tipi condivisi, una
//     voce in più (guardie sul cablaggio, come primo-avvio-wiring).
import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  ACCOUNT_NAME_TIMEOUT_MS, ENV_TEST_ACCOUNT_NAME, ID_ARGS, ID_PATH,
  readAccountName, readFullName, resolveAccountName, type AccountNameTools
} from '../account-name'

/** Un exec finto: risponde come gli si dice e ricorda com'è stato chiamato. */
function fakeExec(reply: (call: { file: string; args: readonly string[]; options: { timeout: number; encoding: string } }) => [Error | null, string]) {
  const calls: Array<{ file: string; args: readonly string[]; options: Record<string, unknown> }> = []
  const exec: NonNullable<AccountNameTools['exec']> = (file, args, options, callback) => {
    calls.push({ file, args, options: { ...options } })
    const [error, stdout] = reply({ file, args, options })
    queueMicrotask(() => callback(error, stdout))
  }
  return { exec, calls }
}
const user = (username: string): { username: string } => ({ username })

describe('BR4: la funzione PURA che sceglie il nome', () => {
  it('pieno → pieno', () => {
    expect(resolveAccountName('Fabio Finto', 'fabiofinto')).toBe('Fabio Finto')
  })

  it('vuoto → username (stringa vuota, spazi, null, undefined)', () => {
    for (const vuoto of ['', '   ', null, undefined]) {
      expect(resolveAccountName(vuoto, 'fabiofinto'), String(vuoto)).toBe('fabiofinto')
    }
  })

  it('errore (id -F non ha risposto: null) → username', () => {
    expect(resolveAccountName(null, 'fabiofinto')).toBe('fabiofinto')
  })

  it('nemmeno lo username → stringa vuota (la barra mostra solo il cerchio)', () => {
    expect(resolveAccountName(null, null)).toBe('')
    expect(resolveAccountName('', '')).toBe('')
    expect(resolveAccountName(null, undefined)).toBe('')
  })

  it('il nome è ripulito: spazi alle estremità e andate a capo (id -F chiude con un a-capo), gli spazi interni ridotti a uno', () => {
    expect(resolveAccountName('  Fabio\n Finto \n', 'x')).toBe('Fabio Finto')
    expect(resolveAccountName(null, ' fabiofinto ')).toBe('fabiofinto')
  })
})

describe('BR4: la lettura — id -F con execFile, senza shell, col tetto di tempo; il ripiego', () => {
  it('chiama /usr/bin/id (percorso assoluto) col solo argomento -F e col tetto di tempo, e NON con una shell', async () => {
    const { exec, calls } = fakeExec(() => [null, 'Fabio Finto\n'])
    expect(await readAccountName({ exec, user: () => user('fabiofinto'), env: {} })).toBe('Fabio Finto')
    expect(calls).toHaveLength(1)
    expect(calls[0]!.file).toBe(ID_PATH)
    expect(calls[0]!.args).toEqual([...ID_ARGS])
    expect(calls[0]!.options.timeout).toBe(ACCOUNT_NAME_TIMEOUT_MS)
    expect(calls[0]!.options.shell).toBeUndefined()
    // e nel sorgente il default è execFile, senza l'opzione shell
    const src = readFileSync(fileURLToPath(new URL('../account-name.ts', import.meta.url)), 'utf8')
    expect(src).toMatch(/execFile\(file, \[\.\.\.args\], options, callback\)/)
    expect(src).not.toMatch(/shell:\s*true/)
    expect(ID_PATH).toBe('/usr/bin/id')
    expect(ACCOUNT_NAME_TIMEOUT_MS).toBeGreaterThan(0)
  })

  it('se `id -F` fallisce (errore) → lo username di sistema', async () => {
    const { exec, calls } = fakeExec(() => [new Error('id: cannot find name for uid'), ''])
    expect(await readAccountName({ exec, user: () => user('fabiofinto'), env: {} })).toBe('fabiofinto')
    expect(calls).toHaveLength(1)
  })

  it('se `id -F` non risponde nel tetto (exec lo interrompe: errore) → lo username di sistema', async () => {
    const { exec } = fakeExec(() => [Object.assign(new Error('Command failed: id -F'), { killed: true, signal: 'SIGTERM' }), ''])
    expect(await readAccountName({ exec, user: () => user('fabiofinto'), env: {} })).toBe('fabiofinto')
  })

  it('il tetto si può dare: è quello che arriva a execFile', async () => {
    const { exec, calls } = fakeExec(() => [null, ''])
    await readFullName({ exec, timeoutMs: 250 })
    expect(calls[0]!.options.timeout).toBe(250)
  })

  it('se `id` non parte proprio (exec lancia) → null, mai una rejection', async () => {
    const exec: NonNullable<AccountNameTools['exec']> = () => { throw new Error('spawn /usr/bin/id ENOENT') }
    await expect(readFullName({ exec })).resolves.toBeNull()
  })

  it('se anche os.userInfo() fallisce → stringa vuota, e non rifiuta mai', async () => {
    const { exec } = fakeExec(() => [new Error('boom'), ''])
    const user = (): { username: string } => { throw new Error('ENOENT: no such file or directory, open /etc/passwd') }
    await expect(readAccountName({ exec, user, env: {} })).resolves.toBe('')
  })

  it('in prova (SANDBOT_TEST_USER_DATA) il nome lo decide la sonda: l’account di chi gira è una persona vera, e `id` non si chiama', async () => {
    const { exec, calls } = fakeExec(() => [null, 'Persona Vera'])
    const env = { SANDBOT_TEST_USER_DATA: '/tmp/dati-di-prova', [ENV_TEST_ACCOUNT_NAME]: 'Fabio Finto' }
    expect(await readAccountName({ exec, user: () => user('persona'), env })).toBe('Fabio Finto')
    expect(calls).toEqual([])
    // nome di prova vuoto → il ripiego (lo username), mai `id`
    expect(await readAccountName({ exec, user: () => user('persona'), env: { SANDBOT_TEST_USER_DATA: '/x', [ENV_TEST_ACCOUNT_NAME]: '  ' } })).toBe('persona')
    expect(calls).toEqual([])
    expect(ENV_TEST_ACCOUNT_NAME).toBe('SANDBOT_TEST_ACCOUNT_NAME')
  })

  it('uses a synthetic account when a probe omits the name and never consults the Mac', async () => {
    const { exec, calls } = fakeExec(() => [null, 'Host Name'])
    let reads = 0
    const username = () => { reads++; return user('host') }
    const env = { SANDBOT_TEST_USER_DATA: '/fixture' }
    expect(await readAccountName({ exec, user: username, env })).toBe('Alex Demo')
    expect(await readAccountName({ exec, user: username, env: { ...env, [ENV_TEST_ACCOUNT_NAME]: ' Ada  Demo ' } })).toBe('Ada Demo')
    expect(calls).toEqual([])
    expect(reads).toBe(0)
  })

  it('does not request the short name when a complete display name is available', async () => {
    const { exec } = fakeExec(() => [null, 'Test Name'])
    let reads = 0
    expect(await readAccountName({ exec, user: () => { reads++; return user('short') }, env: {} })).toBe('Test Name')
    expect(reads).toBe(0)
  })

  it('fuori dalle prove la variabile delle sonde NON conta: il nome è quello del Mac', async () => {
    const { exec, calls } = fakeExec(() => [null, 'Persona Vera'])
    expect(await readAccountName({ exec, user: () => user('persona'), env: { [ENV_TEST_ACCOUNT_NAME]: 'Fabio Finto' } })).toBe('Persona Vera')
    expect(calls).toHaveLength(1)
  })
})

describe('BR4: la via di oggi verso il renderer — preload, IPC e tipi condivisi, una voce in più', () => {
  const read = (rel: string): string => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')

  it('il main legge il nome UNA volta all’avvio (alla registrazione degli handler) e il canale app:account-name risponde con quello', () => {
    const ipc = read('../ipc.ts')
    expect(ipc).toMatch(/import \{ readAccountName \} from '\.\/account-name'/)
    expect(ipc).toMatch(/const accountName = readAccountName\(\)\n\s+ipcMain\.handle\('app:account-name', \(\) => accountName\.then\(\(name\) => \(\{ name \}\)\)\)/)
    // una volta sola: nel main nessun altro punto legge il nome
    expect(ipc.match(/readAccountName\(\)/g)).toHaveLength(1)
    expect(read('../index.ts')).not.toMatch(/account-name/)
  })

  it('il preload espone accountName sul canale; i tipi condivisi (SandbotApi) ce l’hanno', () => {
    expect(read('../../preload/index.ts')).toMatch(/accountName: \(\) => ipcRenderer\.invoke\('app:account-name'\),/)
    const types = [
      read('../../shared/types.ts'),
      ...readdirSync(fileURLToPath(new URL('../../shared/types', import.meta.url)))
        .filter((f) => f.endsWith('.ts'))
        .map((f) => read('../../shared/types/' + f))
    ].join('\n')
    expect(types).toMatch(/accountName\(\): Promise<\{ name: string \}>/)
    expect(types.match(/accountName\(\): Promise/g)).toHaveLength(1)
  })
})
