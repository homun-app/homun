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
export type SignupCheck = 'open' | 'free' | 'clear' | 'optional' | 'uncheck' | 'unknown' | 'review' | 'closed'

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
    if (window !== top || location.origin !== ${JSON.stringify(origin)}) return 'unknown'
    if (el.matches('[role=option]') && (!el.isConnected || !el.getClientRects().length)) return 'closed'
    if (!el.isConnected || !el.getClientRects().length) return 'unknown'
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

const refusalText = /non (?:è |sono )?(?:valid|corrett|coincid|consentit|ammess)|obbligator|richiest|manca|compila|troppo|almeno|errat|invalid|not (?:valid|allowed|match)|incorrect|required|missing|must |too (?:short|long|weak)|at least/i
const acceptedText = /complet|creat|benvenut|welcome|success|inviat|sent\b|controlla|check your|codice|\bcode\b/i

// What the person approved, reduced to hashes: no text or value leaves the page.
export interface RegistrationForm {
  /** Destination, choices, terms, prices and every other word of the form. */
  base: string
  /** The button that sends the form, empty when none was given. */
  control: string
  /** Fields other than passwords. Fixed ones identify the account. */
  fields: { hash: string; fixed: boolean; reported: boolean }[]
  alerts: string
  /** A visible alert says that the data was refused, and nothing says it was accepted. */
  refusal: boolean
  /** The browser itself refused to send the form. */
  blocked: boolean
  /** The refusal concerns the password, or the site cleared it. */
  password: boolean
}

export function registrationFormProbe(origin: string): string {
  return String.raw`(el) => {
    if (window !== top || location.origin !== ${JSON.stringify(origin)}) return null
    const visible = e => e.getClientRects().length > 0 && getComputedStyle(e).visibility === 'visible'
    const secrets = Array.from(document.querySelectorAll('input[type=password]')).filter(visible)
    const forms = new Set(secrets.map(p => p.form))
    const form = secrets[0]?.form
    if (!form || forms.size !== 1 || (el && el.closest('form') !== form && el.form !== form)) return null
    const hash = text => {
      let a = 0xdeadbeef, b = 0x41c6ce57
      for (const c of text) { const n = c.codePointAt(0); a = Math.imul(a ^ n, 2654435761); b = Math.imul(b ^ n, 1597334677) }
      a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
      b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
      return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
    }
    const alertBox = '[role=alert],[aria-live=assertive],.error,.invalid-feedback,[data-error]'
    const context = form.closest('dialog,[role=dialog],main') || document.body
    const lines = (root, keep) => {
      const out = [], walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const p = n.parentElement, text = n.data.replace(/\s+/g, ' ').trim()
        if (text && p && !p.closest('script,style,option') && visible(p) && keep(p, text)) out.push(text)
      }
      return out
    }
    const alerts = lines(context, p => !!p.closest(alertBox)).join(' ')
    const terms = t => ${paid}.test(t) || ${contract}.test(t) || ${optionalPurpose}.test(t) || ${recurring}.test(t)
    const words = l => Array.from(l.childNodes, n => n.matches?.('select,textarea,button') ? '' : n.textContent).join(' ')
    const label = c => [...Array.from(c.labels || [], words), c.getAttribute('aria-label') || ''].join(' ').replace(/\s+/g, ' ').trim()
    const controls = Array.from(form.elements).filter(c => !c.matches('fieldset,output,object'))
    const isChoice = c => c.matches('input[type=checkbox],input[type=radio]')
    const isButton = c => c.matches('button,input[type=submit],input[type=button],input[type=reset],input[type=image]')
    const values = controls.filter(c => !isChoice(c) && !isButton(c) && !c.matches('input[type=password]'))
    const base = JSON.stringify([
      form.action, form.method, form.target, secrets.length,
      controls.filter(isButton).map(c => [c.name, c.value, c.innerText, c.getAttribute('formaction'), c.getAttribute('formmethod')]),
      controls.filter(isChoice).map(c => [c.name, c.value, c.checked, label(c)]),
      Array.from(form.querySelectorAll('[role=checkbox],[role=switch],[role=radio]'), c => [c.innerText, label(c), c.getAttribute('aria-checked')]),
      Array.from(form.querySelectorAll('iframe'), f => f.src),
      lines(form, p => !p.closest(alertBox)),
      lines(context, (p, t) => !form.contains(p) && !p.closest(alertBox) && terms(t)),
      ${paid}.test(alerts) ? alerts : ''
    ])
    const at = el ? controls.indexOf(el.closest('button,input') || el) : -1
    const button = controls[at]
    const control = button && isButton(button) ? hash(JSON.stringify([at, button.name, button.value, button.type,
      ...['formaction', 'formmethod', 'formtarget'].map(a => button.getAttribute(a))])) : ''
    // A choice from a list may carry a plan, a price or a consent.
    const binding = c => {
      const text = label(c) + ' ' + (c.matches('select') ? Array.from(c.options, o => o.text).join(' ') : '')
      return terms(text) || /\b(?:piano|plan|tariff\w*|premium|plus|pro)\b/i.test(text)
    }
    const invalid = c => c.getAttribute('aria-invalid') === 'true' || c.validity?.valid === false
    const said = alerts.toLowerCase()
    const reported = c => { const name = label(c).toLowerCase().replace(/[*:]/g, '').trim(); return invalid(c) || (name.length > 3 && said.includes(name)) }
    const headings = Array.from(document.querySelectorAll('h1,h2,[role=heading],[role=status]')).filter(visible).map(e => e.innerText).join(' ')
    const accepted = ${conflict}.test(alerts) || ${verifyEmail}.test(alerts + ' ' + headings) || ${acceptedText}.test(alerts) || ${success}.test(headings.trim())
    // After a success many pages reset the form, which leaves required fields invalid.
    const filled = values.some(c => c.type !== 'hidden' && !c.matches('select') && c.value)
    return JSON.stringify({
      base: hash(base), control, alerts: hash(alerts),
      fields: values.map(c => ({ hash: hash(JSON.stringify([c.name, c.type, c.value, c.matches('select') ? Array.from(c.options, o => [o.value, o.text]) : 0])),
        fixed: binding(c) || c.type === 'hidden' || c.type === 'email' || /email|username/.test(c.autocomplete || '') || /e-?mail|username|utente/i.test(c.name + ' ' + label(c)),
        reported: reported(c) })),
      refusal: filled && !accepted && ${refusalText}.test(alerts),
      blocked: filled && !accepted && !form.noValidate && !form.checkValidity(),
      password: /password/i.test(alerts) || secrets.some(p => !p.value || invalid(p))
    })
  }`
}

export function parseRegistrationForm(value: unknown): RegistrationForm | null {
  const form = typeof value === 'string' ? JSON.parse(value) as RegistrationForm | null : null
  return form && typeof form.base === 'string' && typeof form.alerts === 'string' && Array.isArray(form.fields) ? form : null
}

export function refusedForm(before: RegistrationForm | null, after: RegistrationForm | null): boolean {
  if (!before || !after) return false
  if (after.refusal === true && after.alerts !== before.alerts) return true
  return after.blocked === true && after.fields.length === before.fields.length && after.fields.every((f, i) => f.hash === before.fields[i]!.hash)
}

// An approval covers the form the person saw. Only passwords and the fields
// the site reported may differ, never the account, the choices or the terms.
export function sameRegistration(approved: RegistrationForm | null, refused: RegistrationForm | null, now: RegistrationForm | null): boolean {
  if (!approved || !refused || !now || !now.control || approved.control !== now.control || approved.base !== now.base || approved.fields.length !== now.fields.length) return false
  return now.fields.every((field, i) => {
    const seen = approved.fields[i]!
    return field.hash === seen.hash || (!field.fixed && !seen.fixed && refused.fields[i]?.reported === true)
  })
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
