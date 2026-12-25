// BR4 (fase barra-ritocchi): IL NOME DI CHI USA IL MAC. In fondo alla barra
// laterale c'è l'UTENTE, non il bot principale: il nome completo dell'account
// macOS — quello che il Mac mostra — letto qui, nel main, UNA volta
// all'avvio, e offerto al renderer sul canale locale app:account-name (la
// via di oggi per i dati del main: preload, IPC, SandbotApi). Niente di nuovo
// su disco: vive in memoria per la vita del processo.
//
// `id -F` dà il nome completo dalla rubrica del sistema. Parte con execFile:
// SENZA shell (file e argomenti passati come sono) e con un tetto di tempo.
// Se manca, fallisce o non risponde (un Mac fuori da un dominio può restare
// in attesa sul servizio directory) il nome completo è null e vince il
// RIPIEGO: lo username di sistema (os.userInfo().username), il nome breve
// dell'account. Le funzioni sono PURE rispetto ai loro strumenti — exec e
// userInfo entrano come argomenti — così un test può far fallire `id`.
import { execFile } from 'node:child_process'
import { userInfo as osUserInfo } from 'node:os'

/** Quanto può durare `id -F` prima di essere abbandonato (ms). */
export const ACCOUNT_NAME_TIMEOUT_MS = 2_000

/** Il programma e l'argomento: percorso ASSOLUTO (niente PATH), un solo argomento. */
export const ID_PATH = '/usr/bin/id'
export const ID_ARGS = ['-F'] as const

/**
 * In prova (SANDBOT_TEST_USER_DATA) il nome lo decide la sonda: l'account di
 * chi fa girare la prova è una persona VERA, e le catture della galleria
 * devono mostrare dati finti e uguali su ogni Mac.
 */
export const ENV_TEST_ACCOUNT_NAME = 'SANDBOT_TEST_ACCOUNT_NAME'

type ExecLike = (
  file: string,
  args: readonly string[],
  options: { timeout: number; encoding: 'utf8' },
  callback: (error: Error | null, stdout: string) => void
) => unknown

/** Gli strumenti del lettore, iniettabili: il default è il sistema vero. */
export interface AccountNameTools {
  exec?: ExecLike
  /** Lo username di sistema (il ripiego). */
  user?: () => { username: string }
  env?: NodeJS.ProcessEnv
  timeoutMs?: number
}

const clean = (v: string | null | undefined): string => (v ?? '').replace(/\s+/g, ' ').trim()

/**
 * PURA: il nome da mostrare. Un nome completo che non è vuoto vince, ripulito
 * alle estremità (e con gli spazi interni ridotti a uno); altrimenti il
 * ripiego, ripulito allo stesso modo; se manca anche lui, stringa vuota — e
 * la barra mostra solo il cerchio.
 */
export function resolveAccountName(full: string | null | undefined, fallback: string | null | undefined): string {
  return clean(full) || clean(fallback)
}

/**
 * Il nome completo da `id -F`, o null se il comando fallisce o scade. Non
 * rifiuta mai: un nome che non si può leggere NON è un errore dell'app.
 */
export function readFullName(tools: AccountNameTools = {}): Promise<string | null> {
  const exec: ExecLike = tools.exec ?? ((file, args, options, callback) => { execFile(file, [...args], options, callback) })
  return new Promise((resolve) => {
    try {
      exec(ID_PATH, ID_ARGS, { timeout: tools.timeoutMs ?? ACCOUNT_NAME_TIMEOUT_MS, encoding: 'utf8' }, (error, stdout) => {
        resolve(error ? null : String(stdout))
      })
    } catch {
      resolve(null)
    }
  })
}

/**
 * Il nome dell'utente, letto ADESSO: una lettura sola per chiamata (chi la
 * chiama una volta all'avvio e tiene il risultato non la chiama più).
 */
export async function readAccountName(tools: AccountNameTools = {}): Promise<string> {
  const fallback = (): string => {
    try {
      return (tools.user ?? osUserInfo)().username
    } catch {
      return ''
    }
  }
  const env = tools.env ?? process.env
  if (env.SANDBOT_TEST_USER_DATA) {
    // An isolated profile must never consult the host account, even without
    // a fixture. Only an explicitly injected test double can supply a short name.
    const fixture = env[ENV_TEST_ACCOUNT_NAME]
    if (fixture === undefined) return 'Alex Demo'
    return clean(fixture) || (tools.user ? clean(fallback()) : 'Alex Demo')
  }
  return clean(await readFullName(tools)) || clean(fallback())
}
