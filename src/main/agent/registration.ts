// The authorizing text is the private user's own message, never a page,
// a summary, instructions from another agent or a model-supplied argument.
export function requestedSignup(text: string, page: string): boolean {
  let url: URL
  try { url = new URL(page) } catch { return false }
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return false
  const host = url.hostname.replace(/^www\./, '')
  if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(host)) return false
  return signupHost(text) === host
}

export function signupHost(text: string): string | undefined {
  const request = text.trim().toLowerCase().replace(/[.!?]$/, '')
  const match = /^(?:(?:per favore|please|puoi) )?(?:(?:iscrivimi|registrami|crea(?:mi)? (?:un |la )?(?:account|card|tessera)|fammi (?:la )?(?:card|tessera)|sign me up|register me|create (?:an |a )?(?:account|card))(?: gratis| gratuita| gratuito| for free)? (?:su |per |a |on |at |for )?)(?:https:\/\/)?(?:www\.)?([a-z0-9.-]+)\/?(?: gratis| for free)?$/.exec(request)
  return match?.[1]
}

export const signupLabel = /^(?:iscriviti|registrati|registrami|crea (?:un |il tuo )?account|sign up|register(?: me)?|create (?:an )?account)(?: adesso| ora| gratis| now| for free)?$/i
export const optionalPurpose = /newsletter|marketing|profilazion|profiling|pubblicit|promozional|offerte personalizzate|commerciali|third.part|terze parti|advertis|promotional|personalised offers|personalized offers/i
export type SignupCheck = 'open' | 'free' | 'clear' | 'optional' | 'uncheck' | 'unknown' | 'review'

const acknowledged = /presa visione|ho letto|i have read|acknowledge/i
const notice = /privacy|informativa/i
const contract = /termini|condizioni|terms|consent|agree|accett/i
const paid = /checkout|payment|pagament|abbonament|subscription|acquist|purchase|ordine|buy now|fattur|billing|trial|rinnovo|renew|credit card|carta di credito|[€$£]|\b(?:eur|usd|gbp)\b/i
const signupPath = /\/(register|signup|sign-up|registrati|iscriviti|registrazione)\/?$/i
const recurring = /automatic renewal|recurring|periodo di prova|prova gratuita|a pagamento/i
const freeAccount = /\b(?:iscrizione gratuita|registrazione gratuita|account gratuito|registrati gratis|iscriviti gratis|free registration|free account|register for free|sign up for free)\b/i
const requiresConsent = /termini|condizioni|terms|contratt|consent|accetto|i agree|autorizzo|non (?:è )?grat|not free/i
const conflict = /\b(?:e-?mail|account|utente)\b.{0,24}\b(?:già (?:registrat[ao]|in uso|esistente)|already (?:exists|registered|in use))\b/i
const verifyEmail = /verifica (?:la )?(?:tua )?e-?mail|check your (?:inbox|e-?mail)|conferma (?:la )?(?:tua )?e-?mail/i
const confirmation = /confirm|repeat|conferma|ripeti/i
const success = /^(?:registrazione completata|iscrizione completata|account creato|registration complete|account created)[.! ]*$/i

// Serialized into the internal browser probe. Only a fixed classification
// returns to the daemon. Never send a password, account name or form data.
export function signupProbe(origin: string): string {
  return String.raw`el => {
    if (window !== top || location.origin !== ${JSON.stringify(origin)} || !el.isConnected || !el.getClientRects().length) return 'unknown'
    const optional = ${optionalPurpose}
    const signup = ${signupLabel}
    const label = c => [c.innerText, c.getAttribute('aria-label'), c.title, ...Array.from(c.labels || [], l => l.innerText),
      ...(c.getAttribute('aria-labelledby') || '').split(/\s+/).map(id => document.getElementById(id)?.innerText)].filter(Boolean).join(' ').trim()
    const control = el.closest('button,a,input,label,[role=button],[role=checkbox],[role=switch]') || el
    const c = control.control || control
    const name = (c.innerText || c.getAttribute('aria-label') || c.value || '').trim()
    const box = 'input[type=checkbox],input[type=radio],[role=checkbox],[role=switch]'
    const checked = x => x.checked || x.getAttribute('aria-checked') === 'true'
    if (c.matches(box)) {
      if (optional.test(label(c))) return checked(c) && !c.matches('input[type=radio]') ? 'uncheck' : 'optional'
      if (checked(c) && !c.matches('input[type=radio]')) return 'uncheck'
      if (c.matches('input[type=checkbox],[role=checkbox],[role=switch]') && c.closest('form,dialog,[role=dialog]')?.querySelector('input[type=password]')) {
        if (!c.required && c.getAttribute('aria-required') !== 'true') return 'optional'
        if (!${acknowledged}.test(label(c)) ||
            !${notice}.test(label(c)) || ${contract}.test(label(c))) return 'review'
      }
      return 'clear'
    }
    const form = c.form || c.closest('form')
    const root = form || c.closest('dialog,[role=dialog]') || document
    const risk = ${paid}
    if (optional.test(name) || optional.test(label(c))) return 'optional'
    if (!form && signup.test(name) && !risk.test(label(c)) && !c.closest('dialog,[role=dialog]') &&
        !document.querySelector('input[type=password]:not([disabled])')) {
      if (c.matches('a[href]') && c.origin === origin && !c.hasAttribute('download') && !c.search && ${signupPath}.test(c.pathname)) return 'open'
      if (c.matches('button[type=button]') && c.getAttribute('aria-haspopup') === 'dialog') return 'open'
    }
    const passwords = Array.from(root.querySelectorAll('input[type=password]'))
    if (!signup.test(name) && !(passwords.length && c.matches('button:not([type]),button[type=submit],input[type=submit]'))) return 'clear'
    const choices = Array.from(root.querySelectorAll(box))
    if (choices.some(x => optional.test(label(x)) && (x.required || x.getAttribute('aria-required') === 'true'))) return 'optional'
    if (choices.some(x => checked(x) && (optional.test(label(x)) || (!x.required && x.matches('input[type=checkbox],[role=checkbox],[role=switch]'))))) return 'optional'
    if (optional.test(root.innerText || '') && !choices.some(x => optional.test(label(x)))) return 'review'
    if (!form || !c.matches('button[type=submit],input[type=submit],button:not([type])') || !signup.test(name) ||
        c.disabled || c.formNoValidate || form.noValidate || form.method !== 'post' || new URL(form.action).origin !== origin ||
        c.hasAttribute('formaction') || c.hasAttribute('formmethod') || c.hasAttribute('formtarget') ||
        (form.target && form.target !== '_self') || form.querySelector('iframe,[role=switch],[role=checkbox]')) return 'review'
    // innerText joins adjacent inline controls without any delimiter.
    const text = [form.innerText, ...Array.from(form.childNodes, node =>
      node.nodeType === 3 ? node.textContent : node.innerText)].join(' ')
    const context = (form.closest('dialog,[role=dialog],main') || document.body).innerText
    if (risk.test(context) || risk.test(label(c)) || risk.test(form.action) || ${recurring}.test(context)) return 'review'
    if (!${freeAccount}.test(text) || risk.test(text) ||
        ${requiresConsent}.test(text)) return 'review'
    if (choices.some(x => (checked(x) || x.required) && !(x.required && checked(x) && x.matches('input[type=checkbox]') &&
        ${acknowledged}.test(label(x)) && ${notice}.test(label(x)))) ||
        Array.from(form.elements).some(x =>
        !form.contains(x) || x.matches('input[type=file],input[type=hidden],input[autocomplete^=cc-]') || x.validity?.valid === false)) return 'review'
    if (![1, 2].includes(passwords.length) ||
        (passwords.length === 2 && !${confirmation}.test(label(passwords[1]) + ' ' + passwords[1].name)) ||
        passwords.some(x => x.autocomplete !== 'new-password' || x.value !== passwords[0].value || !x.getClientRects().length) ||
        !passwords[0].value ||
        document.querySelectorAll('input[type=password]').length !== passwords.length ||
        document.querySelectorAll('input[type=email]').length !== 1 || !form.querySelector('input[type=email]')?.value ||
        !passwords[0].getClientRects().length || !form.querySelector('input[type=email]').getClientRects().length) return 'review'
    return 'free'
  }`
}

// Resolve only an unambiguous set of visible controls. The vault independently
// checks each ref against the live document before authorizing or writing.
export function registrationRefs(snapshot: string | null) {
  const fields = [...(snapshot ?? '').matchAll(/^\s*- textbox "([^"]+)"[^\n]*?\[ref=([a-zA-Z0-9]+)\]/gm)]
  const users = fields.filter(m => /\b(e-?mail|username|nome utente)\b/i.test(m[1]!))
  const passes = fields.filter(m => /password/i.test(m[1]!))
  const confirm = passes.filter(m => confirmation.test(m[1]!))
  const first = passes.filter(m => !confirm.includes(m))
  if (users.length !== 1 || first.length !== 1 || confirm.length > 1 ||
      passes.some(m => /current|attuale|old|vecchia/i.test(m[1]!))) return
  return { id: 'new', username_ref: users[0]![2]!, password_ref: first[0]![2]!,
    ...(confirm.length ? { confirm_password_ref: confirm[0]![2]! } : {}) }
}

export const passwordQuestion = /\b(?:password|passphrase)\b/i
export const recoveryAction = /(?:recuper[ao]|reimpost[ao]|dimenticat[ao]|forgot|reset|recover).{0,30}password|password.{0,30}(?:dimenticat[ao]|reset|recovery)/i

export const formStates = ['invalid', 'challenge', 'conflict', 'error', 'verify-email', 'registered', 'present', 'unknown'] as const
export type FormState = typeof formStates[number]

// No page text or field values cross the browser boundary.
export function formStateProbe(origin: string): string {
  return String.raw`() => {
    if (window !== top || location.origin !== ${JSON.stringify(origin)}) return 'unknown'
    const visible = el => el.getClientRects().length && getComputedStyle(el).visibility === 'visible'
    const all = sel => Array.from(document.querySelectorAll(sel)).filter(visible)
    const alerts = all('[role=alert],[aria-live=assertive],.error,.invalid-feedback,[data-error]').map(e => e.innerText).join(' ').trim()
    const heading = all('h1,h2,[role=heading],[role=status]').map(e => e.innerText).join(' ')
    if (all('iframe[src*="captcha"],[data-sitekey],input[autocomplete=one-time-code]').length) return 'challenge'
    if (${conflict}.test(alerts)) return 'conflict'
    if (all('input:invalid,select:invalid,textarea:invalid,[aria-invalid=true]').length) return 'invalid'
    if (alerts) return 'error'
    if (all('input[type=password]').length) return 'present'
    if (${verifyEmail}.test(heading)) return 'verify-email'
    if (${success}.test(heading.trim())) return 'registered'
    return 'unknown'
  }`
}

export const signupGuide = 'Stay on the official form, one tab. Ask once for missing non-secret fields only. For new accounts generate inside the vault via fill_credential id=new with filled username_ref and password_ref. Only include confirm_password_ref if a distinct confirmation field exists. Never request a password. A vault entry, generic error or reset flow cannot prove an account exists. No recovery unless explicitly requested. Decline all marketing, sharing and profiling, including prechecked options. Only acknowledge mandatory privacy notices. Stop for contractual terms, payment or mandatory marketing. Inspect before and after the single explicit submit. No Enter, blind retry or alternate clicks. Distinguish account creation, email verification and card issuance. Report one verified result or the precise blocker.'

export const formAdvice: Record<FormState, string> = {
  invalid: 'Inspect invalid fields. No confirmed account.',
  challenge: 'Human verification required. Do not bypass it.',
  conflict: 'The site explicitly reports an existing account. Do not initiate recovery without a request.',
  error: 'Read the visible error. Do not infer an existing account.',
  present: 'Form still visible. Check once after waiting, then report uncertainty.',
  'verify-email': 'Email verification requested. No confirmed card yet.',
  registered: 'Account creation indicated. Verify the requested artifact separately.',
  unknown: 'No verified outcome. Inspect once and report uncertainty. Do not infer an existing account.'
}

export function unsupportedAccountClaim(text: string, state: FormState) {
  if (/non (?:è |ho |posso |risulta |so )|not confirmed|cannot confirm|could not/i.test(text) &&
      !/probabilmente|probably|conferma indiretta/i.test(text)) return false
  const existing = /(?:email|e-mail|account|utente|indirizzo).{0,55}(?:già (?:registrat[ao]|esiste|in uso)|already (?:exists|registered|in use))|(?:esiste|hai) (?:già )?(?:un )?account|account (?:già )?esistente|existing account|account exists/i
  const created = /(?:registrazione|iscrizione|account|registration).{0,20}(?:completat[ao]|riuscita|creato|successful|complete|created)|(?:ho creato|i created) (?:il tuo |un |the |your )?account/i
  return (state !== 'conflict' && existing.test(text)) || (state !== 'registered' && created.test(text))
}
