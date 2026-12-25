// Il FLUSSO di fill_credential (fase 14, punto 7d + correzioni P3) — i
// controlli in CODICE e in quest'ordine, con TUTTE le dipendenze iniettabili
// (i test lo girano col Playwright MCP finto, senza browser vero):
// 1. ORIGINE: la pagina è https e la sua origine è ESATTAMENTE una delle
//    origins del login (niente sottodomini, porte diverse, http);
// 2. REF: formato valido e presenti nell'ultimo snapshot; il tipo del
//    campo verificato col probe interno (password→password, username→testo
//    non password, totp→testo non password); P3: il probe porta anche
//    l'ORIGINE del frame del campo e il fatto che stia nel documento TOP —
//    l'origine confrontata è quella del CAMPO, non l'ultima URL nota della
//    sessione (per browser_open è l'URL richiesta, non quella dopo i redirect).
//    Q2 (fase 14 correzioni 2): un campo in un iframe si rifiuta SOLO dal
//    probe (`top`): il prefisso `f<n>` del ref non è un segnale affidabile,
//    dalla seconda navigazione nella scheda lo hanno anche i campi del
//    documento principale;
// 3. APPROVAZIONE: concessione "Sempre per questo sito" o grant del turno →
//    si compila; altrimenti la card (mai auto-review);
// 4. COMPILAZIONE: P3 — il TOTP si verifica PRIMA di scrivere qualunque
//    campo (niente segreto → niente fill, nemmeno utente e password); poi,
//    subito prima di OGNI browser_type, un NUOVO probe del campo: origine
//    uguale a quella approvata, documento TOP e tipo ancora valido, altrimenti
//    ci si ferma (la pagina può cambiare durante l'attesa della card, che
//    dura anche minuti). Il daemon chiama browser_type col valore; il result
//    grezzo (che contiene il codice Playwright col valore) SI BUTTA; il TOTP
//    si calcola al momento (RFC 6238).
// Il result per il modello non contiene MAI i valori.
import {
  httpsOriginOf, checkFillOrigin, checkFillRef, checkFieldKind, checkFieldFrame, checkFieldForWrite,
  totpCode, fillResultText, filledFieldsLabel
} from './credentials'
import type { RefInfo, FieldProbeInfo } from './browser-guard'
import type { VaultLogin } from '../vault'

/** L'esito dell'attesa della card di approvazione. */
export type FillApproval = 'allow-turn' | 'allow-always' | 'deny' | 'timeout'

/** Le dipendenze del flusso (browser, vault, approvazione): tutte iniettabili. */
export interface FillDeps {
  registration?: {
    label: string
    username(ref: string, origin: string): Promise<string | null>
    create(origin: string, username: string, options?: { maxLength?: number }): Promise<string>
    /** The login created in this turn, when the site refused the form that used it. */
    refused?(origin: string, username: string): string | null
    /** Prepares that login for another attempt. False when it must not be used. */
    replace?(origin: string, username: string, maxLength?: number): Promise<boolean>
    retry?(origin: string, username: string): Promise<{ id: string; label: string } | null>
    exists(origin: string, username: string): Promise<boolean>
  }
  getLogin(id: string): Promise<VaultLogin>
  lastUrl(): string | null
  refInfo(ref: string): RefInfo | null
  probe(ref: string): Promise<{ ok: true; info: FieldProbeInfo } | { ok: false }>
  typeInto(ref: string, value: string): Promise<{ ok: true } | { ok: false; error: string }>
  hasStandingGrant(loginId: string, origin: string): boolean
  hasTurnAllow(loginId: string, origin: string): boolean
  /** La card: "Compilo il login «label» su origin?" (l'attesa la fa il loop) */
  requestApproval(login: { id: string; label: string }, origin: string, fields: string[], retry?: boolean): Promise<FillApproval>
}

export interface FillOutcome {
  reused?: boolean
  output: string
  /** rifiutato DAI CONTROLLI (nessuna card): l'origine o i ref non vanno bene */
  denied?: boolean
  /** errore di esecuzione (MCP) */
  error?: boolean
  /** la compilazione è partita (per i test: esito dopo l'approvazione) */
  filled?: { username?: boolean; password?: boolean; totp?: boolean }
}

/**
 * Il flusso completo di fill_credential (punto 7d). Il valore NON entra mai
 * nell'output: solo label, origine e quali campi sono stati compilati.
 */
export async function runFillCredential(
  input: Record<string, unknown>,
  deps: FillDeps
): Promise<FillOutcome> {
  if (input.id === 'new') return register(input, deps)
  let login: VaultLogin
  try {
    login = await deps.getLogin(String(input.id ?? ''))
  } catch (e) {
    return { output: `Login not found: ${e instanceof Error ? e.message : String(e)} (find the ids with list-credentials)`, error: true }
  }
  // 1. ORIGINE
  const originCheck = checkFillOrigin(login, deps.lastUrl())
  if (!originCheck.ok) return { output: originCheck.error, denied: true }
  const origin = originCheck.origin
  // 2. REF
  const wanted = ([
    { kind: 'username' as const, ref: input.username_ref },
    { kind: 'password' as const, ref: input.password_ref },
    { kind: 'totp' as const, ref: input.totp_ref }
  ] as Array<{ kind: 'username' | 'password' | 'totp'; ref: unknown }>).filter(
    (w) => w.ref !== undefined && w.ref !== null && String(w.ref).trim() !== ''
  )
  if (!wanted.length) {
    return { output: 'at least one ref among username_ref, password_ref and totp_ref is required (the field refs from the snapshot of the open page)', denied: true }
  }
  for (const w of wanted) {
    const rc = checkFillRef(w.ref, w.kind)
    if (!rc.ok) return { output: rc.error, denied: true }
    if (!deps.refInfo(rc.ref)) {
      return { output: `ref "${rc.ref}" not present in the last snapshot received: reload the page with browser_snapshot before filling`, denied: true }
    }
  }
  for (const w of wanted) {
    const probe = await deps.probe(String(w.ref))
    const info = probe.ok ? probe.info : null
    const check = checkFieldKind(w.kind, info)
    if (!check.ok) return { output: check.error, denied: true }
    if (w.kind === 'password' && info?.autocomplete.includes('new-password')) {
      return { denied: true, output: 'Never reuse a saved password on a new account. Use id=new for registration.' }
    }
    if (w.kind === 'username' && info?.type === 'email' && !/^[^\s@]+@[^\s@]+$/.test(login.username)) {
      return { denied: true, output: 'The saved username is not an email address. Do not retry or submit. Check which account the user wants.' }
    }
    // P3: l'origine del FRAME del campo (non l'ultima URL nota della sessione)
    // è una delle origini del login, e il campo sta nel documento TOP
    const frame = checkFieldFrame(info, login.origins)
    if (!frame.ok) return { output: frame.error, denied: true }
  }
  // 3. APPROVAZIONE
  if (!deps.hasStandingGrant(login.id, origin) && !deps.hasTurnAllow(login.id, origin)) {
    // fase 17c correzioni (D3): i campi sono CODICI ('username' | 'password' |
    // 'totp') — li traduce la card nel renderer; una eventuale parola italiana
    // delle entry vecchie resta com'è (codice sconosciuto → invariato)
    const fields = wanted.map((w) => w.kind)
    const decision = await deps.requestApproval(login, origin, fields)
    if (decision === 'deny') {
      return { output: 'Login fill cancelled by the user: do not retry it without their ok.', denied: true }
    }
    if (decision === 'timeout') {
      return { output: 'Approval expired or interrupted: login not filled.', denied: true }
    }
    // allow-turn / allow-always: si prosegue (la concessione la registra il loop)
  }
  // 4. COMPILAZIONE (P3): prima OGNI controllo che può fallire, POI le
  // scritture — il TOTP si verifica PRIMA di scrivere qualunque campo (niente
  // segreto → niente fill, nemmeno utente e password) e il codice si calcola
  // ADESSO (un segreto non valido lancerebbe QUI, prima di ogni scrittura)
  if (wanted.some((w) => w.kind === 'totp') && !login.totp) {
    return { output: 'the login has no saved TOTP secret: totp_ref cannot be filled', error: true }
  }
  const totpValue = login.totp && wanted.some((w) => w.kind === 'totp') ? totpCode(login.totp) : null
  const done: { username?: boolean; password?: boolean; totp?: boolean } = {}
  for (const w of wanted) {
    // P3: nuovo probe subito prima di OGNI browser_type — l'attesa della card
    // può durare minuti e la pagina può essere cambiata (navigazione, redirect,
    // DOM sostituito): origine uguale a quella APPROVATA, documento TOP e tipo
    // ancora valido, altrimenti ci si ferma senza compilare gli altri campi
    const probe = await deps.probe(String(w.ref))
    const recheck = checkFieldForWrite(w.kind, probe.ok ? probe.info : null, origin)
    if (!recheck.ok || (w.kind === 'password' && probe.ok && probe.info.autocomplete.includes('new-password'))) {
      const part = Object.keys(done).length
        ? `login only partially filled: ${filledFieldsLabel(done)}`
        : 'login not filled'
      return { output: `the page changed during the approval: ${part}`, error: true }
    }
    const value = w.kind === 'username' ? login.username : w.kind === 'password' ? login.password : totpValue!
    const r = await deps.typeInto(String(w.ref), value)
    if (!r.ok) return { output: `Fill failed: ${r.error}`, error: true }
    done[w.kind] = true
  }
  return { output: fillResultText(login.label, origin, done), filled: done }
}

// A generated password never becomes a tool argument or a model response.
// Creation is one-shot. The existing fill path rechecks the page before typing.
async function register(input: Record<string, unknown>, deps: FillDeps): Promise<FillOutcome> {
  const page = deps.lastUrl()
  const origin = httpsOriginOf(page ?? '')
  const reg = deps.registration
  const user = checkFillRef(input.username_ref, 'username')
  const pass = checkFillRef(input.password_ref, 'password')
  const denied = { denied: true, output: 'Use a filled username and a new password field on the current HTTPS registration page.' }
  if (!reg || !origin || !user.ok || !pass.ok || user.ref === pass.ref || input.totp_ref != null) return denied
  const passwords = [pass.ref]
  if (input.confirm_password_ref != null) {
    const confirm = checkFillRef(input.confirm_password_ref, 'password')
    if (!confirm.ok || confirm.ref === user.ref || confirm.ref === pass.ref) return denied
    passwords.push(confirm.ref)
  }
  let maxLength = 0
  const valid = async () => {
    if (deps.lastUrl() !== page) return false
    for (const ref of [user.ref, ...passwords]) {
      const kind = ref === user.ref ? 'username' : 'password'
      if (!deps.refInfo(ref)) return false
      const probe = await deps.probe(ref)
      if (!probe.ok || !checkFieldForWrite(kind, probe.info, origin).ok) return false
      if (kind === 'password' && probe.info.autocomplete.includes('current-password')) return false
      if (kind === 'password' && probe.info.maxLength) maxLength = Math.min(maxLength || Infinity, probe.info.maxLength)
    }
    return true
  }
  let saved = false
  try {
    if (!await valid()) return denied
    const username = await reg.username(user.ref, origin)
    if (!username) return denied
    // Already approved for this account: the site refused the form, not the person.
    const replaced = reg.refused?.(origin, username) ?? null
    const existing = !replaced && await reg.exists(origin, username)
    const retry = existing ? await reg.retry?.(origin, username) : null
    if (existing && !retry) return {
      denied: true,
      output: 'This account already has a saved login. Do not overwrite it or request a new secret. A saved login is not proof of registration. Check the site for account status. If unclear, ask once whether to sign in or register with another email.'
    }
    const decision = replaced ? 'allow-turn' : await deps.requestApproval({ id: 'new', label: retry?.label ?? reg.label }, origin, ['password'], !!retry)
    if (decision !== 'allow-turn') return { denied: true, output: 'Registration password not approved. Do not retry.' }
    if (!await valid() || await reg.username(user.ref, origin) !== username) return denied
    if (retry && (await reg.retry?.(origin, username))?.id !== retry.id) return denied
    if (replaced && !await reg.replace?.(origin, username, maxLength)) return denied
    const id = replaced ?? retry?.id ?? await reg.create(origin, username, { maxLength })
    saved = true
    const login = await deps.getLogin(id)
    if (login.id !== id || login.username !== username || !login.origins.includes(origin)) throw Error()
    for (const ref of passwords) {
      if (deps.lastUrl() !== page || !deps.refInfo(ref)) throw Error()
      const current = await deps.probe(ref)
      if (!current.ok || !checkFieldForWrite('password', current.info, origin).ok ||
          current.info.autocomplete.includes('current-password')) throw Error()
      if (!(await deps.typeInto(ref, login.password)).ok) throw Error()
    }
    if (replaced) return { filled: { password: true }, output: 'Password for the refused registration saved in the vault and filled. Not submitted yet.' }
    if (retry) return { reused: true, filled: { password: true }, output: 'Previous registration password filled from vault. No submission yet.' }
    return { filled: { password: true }, output: 'New password saved in the vault and filled. Registration has not been submitted.' }
  } catch {
    return { error: true, output: saved ? 'Login saved but fill unconfirmed. Do not submit.' : 'Login not created. Do not submit.' }
  }
}
