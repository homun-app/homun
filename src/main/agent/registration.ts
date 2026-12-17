// The authorizing text is the private user's own message, never a page,
// a summary, instructions from another agent or a model-supplied argument.
export function requestedSignup(text: string, page: string): boolean {
  let url: URL
  try { url = new URL(page) } catch { return false }
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return false
  const host = url.hostname.replace(/^www\./, '')
  if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(host)) return false
  const request = text.trim().toLowerCase().replace(/[.!?]$/, '')
  const match = /^(?:(?:per favore|please|puoi) )?(?:(?:iscrivimi|registrami|crea(?:mi)? (?:un |la )?(?:account|card|tessera)|fammi (?:la )?(?:card|tessera)|sign me up|register me|create (?:an |a )?(?:account|card))(?: gratis| gratuita| gratuito| for free)? (?:su |per |a |on |at |for )?)(?:https:\/\/)?(?:www\.)?([a-z0-9.-]+)\/?(?: gratis| for free)?$/.exec(request)
  return match?.[1] === host
}

export const signupLabel = /^(?:iscriviti|registrati|registrami|crea (?:un |il tuo )?account|sign up|register(?: me)?|create (?:an )?account)(?: adesso| ora| gratis| now| for free)?$/i
export const optionalPurpose = /newsletter|marketing|profilazion|profiling|pubblicit|promozional|offerte personalizzate|commerciali|third.part|terze parti|advertis|promotional|personalised offers|personalized offers/i
export type SignupCheck = 'open' | 'free' | 'clear' | 'optional' | 'uncheck' | 'unknown' | 'review'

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
        if (!/presa visione|ho letto|i have read|acknowledge/i.test(label(c)) ||
            !/privacy|informativa/i.test(label(c)) || /termini|condizioni|terms|consent|agree|accett/i.test(label(c))) return 'review'
      }
      return 'clear'
    }
    const form = c.form || c.closest('form')
    const root = form || c.closest('dialog,[role=dialog]') || document
    const risk = /checkout|payment|pagament|abbonament|subscription|acquist|purchase|ordine|buy now|fattur|billing|trial|rinnovo|renew|credit card|carta di credito|[€$£]|\b(?:eur|usd|gbp)\b/i
    if (optional.test(name) || optional.test(label(c))) return 'optional'
    if (!form && signup.test(name) && !risk.test(label(c)) && !c.closest('dialog,[role=dialog]') &&
        !document.querySelector('input[type=password]:not([disabled])')) {
      if (c.matches('a[href]') && c.origin === origin && !c.hasAttribute('download') && !c.search && /\/(register|signup|sign-up|registrati|iscriviti|registrazione)\/?$/i.test(c.pathname)) return 'open'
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
    if (risk.test(context) || risk.test(label(c)) || risk.test(form.action) || /automatic renewal|recurring|periodo di prova|prova gratuita|a pagamento/i.test(context)) return 'review'
    if (!/\b(?:iscrizione gratuita|registrazione gratuita|account gratuito|registrati gratis|iscriviti gratis|free registration|free account|register for free|sign up for free)\b/i.test(text) || risk.test(text) ||
        /termini|condizioni|terms|contratt|consent|accetto|i agree|autorizzo|non (?:è )?grat|not free/i.test(text)) return 'review'
    if (choices.some(x => (checked(x) || x.required) && !(x.required && checked(x) && x.matches('input[type=checkbox]') &&
        /presa visione|ho letto|i have read|acknowledge/i.test(label(x)) && /privacy|informativa/i.test(label(x)))) ||
        Array.from(form.elements).some(x =>
        !form.contains(x) || x.matches('input[type=file],input[type=hidden],input[autocomplete^=cc-]') || x.validity?.valid === false)) return 'review'
    if (passwords.length !== 1 || passwords[0].autocomplete !== 'new-password' || !passwords[0].value ||
        document.querySelectorAll('input[type=password]').length !== 1 ||
        document.querySelectorAll('input[type=email]').length !== 1 || !form.querySelector('input[type=email]')?.value ||
        !passwords[0].getClientRects().length || !form.querySelector('input[type=email]').getClientRects().length) return 'review'
    return 'free'
  }`
}
