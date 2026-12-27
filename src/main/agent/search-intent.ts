// These constraints can stop an action or request a fresh read. They never grant permission.
export type Direction = { from: string; to: string }
const clean = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim()
// "da mandare a mia sorella": a lower-case infinitive after "da" is something to do. A place is written with a capital.
const errand = /^(?:far )?\p{Ll}+(?:[aei]re|r(?:[mtcvs]i|l[oaie]|gli(?:el[oaie])?|ne))(?= |$)/u
const person = /^(?:mi[oae]|miei|tu[oae]|tuoi|su[oae]|suoi|nostr[oaie]|vostr[oaie]|my|your|his|her|our|their)\b/
const period = /^(?:luned[iì]|marted[iì]|mercoled[iì]|gioved[iì]|venerd[iì]|sabato|domenica|gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre|(?:mon|tues|wednes|thurs|fri|satur|sun)day|january|february|march|april|may|june|july|august|september|october|november|december)(?= |$)/

export function direction(text: string): Direction | undefined {
  for (const match of text.trim().matchAll(/\b(?:da|from)\s+([\p{L}.'’ -]{2,52}?)\s+(?:a|to|verso)\s+([\p{L}.'’ -]{2,52}?)(?=\s+(?:intorno|ore|alle|dalle|entro|del|per|il|domani|oggi|su|con|in|around|at|on|by|tomorrow|today|for|without|senza|\d)\b|[,;!?.\n]|$)/giu)) {
    const from = clean(match[1]!), to = clean(match[2]!)
    // The first pair of places decides, as before. An errand or a period is not one.
    if (errand.test(match[1]!.trim()) || person.test(to) || period.test(from) || period.test(to)) continue
    if (!from || !to || from.includes(to) || to.includes(from)) return
    return { from, to }
  }
}

export function wrongField(goal: Direction, label: string, value: string) {
  const field = clean(label)
  const input = clean(value)
  const matches = (city: string) => input === city || input.startsWith(city+' ')
  if (/^(?:parti da|da|origine|partenza|departure|origin|from|leaving from|pickup)\b/.test(field)) return matches(goal.to)
  if (/^(?:arriva a|a|arrivo|destinazione|destination|arrival|going to|to|drop.off)\b/.test(field)) return matches(goal.from)
  return false
}

export function reversedResults(goal: Direction, snapshot: string) {
  const lines = snapshot.split('\n').filter(l => /\b(?:caption|heading|table ")/i.test(l)).concat(resultRows(snapshot))
  let backwards = 0, forwards = 0
  for (const line of lines) {
    const s = clean(line).replace(/[^\p{L}.'’ -]/gu,' ')
    const start = (' '+s+' ').indexOf(' '+goal.from+' ')
    const end = (' '+s+' ').indexOf(' '+goal.to+' ')
    if (start < 0 || end < 0) continue
    if (start < end) forwards++
    else backwards++
  }
  return backwards > 0 && !forwards
}

export function pendingAction(text: string) {
  const last = text.trim().split(/[.!;\n]+/).filter(s=>s.trim()).at(-1)?.trim() ?? ''
  return !text.includes('?') && /^(?:(?:ora|adesso|quindi|intanto|allora|now)[, ]+)?(?:(?:lo|la|li|le|ti|te lo|mi)\s+)?(?:seleziono|scelgo|controllo|verifico|cerco|apro|compilo|proseguo|procedo|clicco|applico|prenoto|continuo|vado a|i(?:'ll|’ll| will| am going to) (?:select|choose|check|verify|search|open|fill|continue|click|book|proceed))\b/i.test(last)
}

// The whole label must read as a search box: "Find an adviser, leave a message" is a form.
const searchField = /^(?:cerca|ricerca|search)(?: (?:(?:nel|in(?: the)?|this|su(?:l)?|our) )?(?:sito|site|store|shop|negozio|catalogo|catalog|prodott[oi]|products?|articoli|items|annunci|listings))?[ .…:]*$/i
const searchParam = /^(?:q|s|query|search|cerca|ricerca|k|kw|keywords?|term)$/i

/** A box that calls itself a search, and a text that is no address. It never grants anything: what follows is checked as always. */
export const isSearchBox = (field: { role?: string; name?: string } | null | undefined, typed: string) =>
  !!field && !!typed.trim() && !typed.includes('@') && (field.role === 'searchbox' || (['textbox', 'combobox'].includes(field.role ?? '') && searchField.test(field.name?.trim() ?? '')))

/**
 * True when submitting a field only looked something up: the browser moved, on
 * the same site, to an address that carries exactly the typed text, and both
 * the field and the parameter are those of a search. A native search box needs
 * no usual parameter, a field without a name needs one. Anything unclear keeps
 * its unknown outcome.
 */
export function searchLanded(field: { role?: string; name?: string } | null | undefined, typed: string, from: string | null, to: string | null) {
  const text = typed.trim().toLowerCase()
  if (!text || text.includes('@') || !from || !to || from === to) return false
  let a: URL, b: URL
  try { a = new URL(from); b = new URL(to) } catch { return false }
  if (a.origin !== b.origin) return false
  const native = field?.role === 'searchbox', name = field?.name?.trim() ?? ''
  if (!native && name && !searchField.test(name)) return false
  return [...b.searchParams].some(([key, value]) => value.trim().toLowerCase() === text && (native || searchParam.test(key)))
}

// Probe the specific control in the current document, without returning form data.
export function pickerProbe(page: string) {
  return String.raw`el => {
    if (window !== top || location.href !== ${JSON.stringify(page)} || !el.isConnected ||
        !el.getClientRects().length || !el.matches('button[type="button"]:enabled') ||
        el.closest('a, [inert], [aria-disabled="true"]') || el.hasAttribute('formaction') ||
        el.hasAttribute('onclick') || el.hasAttribute('form') || el.hasAttribute('aria-labelledby')) return false
    const exact = /^(conferma|confirm|apply|applica|done|fine)$/i
    if (!exact.test(el.innerText.trim()) || !exact.test((el.getAttribute('aria-label') || el.innerText).trim())) return false
    const danger = /€|[$£]|\b(pay\w*|pag\w*|order\w*|ordin\w*|purchas\w*|acquist\w*|buy|checkout|prenot\w*|book\w*|invi\w*|reserv\w*|riserv\w*|rsvp|richie\w*|request\w*|partecip\w*|attend\w*|modific\w*|chang\w*|edit\w*|manag\w*|gestisc\w*|gestion\w*|updat\w*|aggiorn\w*|salva\w*|save\w*|submit|send|delet\w*|elimin\w*|consens\w*|consent\w*|privacy|register|iscri\w*|accept|accett\w*|cancell\w*|abbon\w*|subscri\w*|total\w*|cart|carrello|card|carta)\b/i
    const apart = s => s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ')
    if (danger.test(apart([el.title,el.id,el.name,el.value,el.className].join(' ')))) return false
    // A search may live under /booking, but only when the address says it is one and names no booking
    const steps = decodeURIComponent(location.pathname).split('/').filter(Boolean)
    const seeking = /^(search|ricerca|cerca)(\.\w+)?$/i.test(steps[steps.length-1] || '') && !steps.some(p => /\d{3}/.test(p))
    if (danger.test(apart(steps.filter(p => !seeking || !/^(booking|bookings|prenotazione|prenotazioni)$/i.test(p)).join(' ')))) return false
    // The proof that nothing is committed: the counter is a field of a form whose only outcome is a search
    const name = b => (b.innerText || b.value || b.getAttribute('aria-label') || '').trim()
    const search = /^(cerca|search|trova|find)( (treni|treno|trains?|voli|flights?|hotels?|biglietti|tickets?))?$/i
    const visible = (from, what) => [...from.querySelectorAll(what)].filter(x => x.getClientRects().length)
    const searches = from => visible(from, 'button').some(b => search.test(name(b)))
    const dialog = el.closest('dialog,[role=dialog],[aria-modal=true]')
    let form = el.form
    // Some sites draw the form without one: the box that holds the search must then hold its fields too, and nothing else
    for (let up=el.parentElement, i=0; !form && up && !up.matches('body, main') && i<9; i++,up=up.parentElement) if (searches(up)) {
      const own = dialog || el.parentElement
      // A wrapper of the whole page, or one with its own titles, may join a search in the header to anything
      if (up.querySelector('header,nav,aside,footer,section,article,form,[role=banner],[role=navigation],[role=region]') ||
          [...up.querySelectorAll('h1,h2,h3,h4,h5,h6,[role=heading]')].some(h => h.getClientRects().length && !own.contains(h))) return false
      if (visible(up, 'input:not([type=checkbox]):not([type=radio])').filter(f => !own.contains(f)).length < 2 || danger.test(up.innerText)) return false
      form = up
    }
    if (!form || (el.form && form.method !== 'get') || form.querySelector('input[type=password],input[type=email],input[type=tel],textarea,input[autocomplete^="cc-"]')) return false
    const sends = el.form ? [...form.elements].filter(b => b.type === 'submit' && b.getClientRects().length) : visible(form, '[type=submit]')
    if (!searches(form) || !sends.every(b => search.test(name(b)))) return false
    if (visible(form, 'h1,h2,h3,h4,h5,h6,legend,[role=heading]').some(h => danger.test(h.innerText)) ||
        /€|[$£]/.test(form.innerText) || (dialog && danger.test(dialog.innerText))) return false
    for (let box=el.parentElement, i=0; box && box!==document.body && i<6; i++,box=box.parentElement) {
      if (box.matches('form, main') || danger.test(box.innerText+' '+(box.getAttribute('aria-label')||'')) ||
          box.querySelector('textarea,select,button[type=submit],input[type=submit],input[type=password],input[type=email],input[type=tel],input[autocomplete^="cc-"]') ||
          // A hidden count of people is part of the counter, any other hidden value is not
          [...box.querySelectorAll('input[type=hidden]')].some(f => { const key = apart(f.name+' '+f.id); return !/^\d{1,2}$/.test(f.value) || danger.test(key) || /\b(id|codes?|codice|type|tipo)\b/i.test(key) ||
            !/\b(tot|adult[ios]?|ragazz[io]|giovani|senior|bambini|neonati|child(ren)?|infants?|passeggeri|passengers?|guests?|ospiti|rooms?|camere)\b/i.test(key) })) return false
      const fields = [...box.querySelectorAll('input:not([type=checkbox]):not([type=hidden])')]
      // Some counters are plain text between a button that removes and one that adds
      const counts = [...box.querySelectorAll('p,span,div,output')].filter(x => !x.children.length && x.getClientRects().length && /^\d{1,2}$/.test(x.textContent.trim()) &&
        x.previousElementSibling?.matches('button') && x.nextElementSibling?.matches('button'))
      if (!fields.length && !counts.length) continue
      if (box.querySelector('input[type=radio]') || !fields.every(f=> f.getClientRects().length && /^(text|number)$/.test(f.type) && /^\d{1,2}$/.test(f.value || f.placeholder))) return false
      const label = box.innerText+' '+(box.getAttribute('aria-label')||'')
      return fields.length + counts.length <= 10 && /\b(adulti|bambini|giovani|ospiti|persone|camere|passeggeri|viaggiatori|adults?|children|guests?|rooms?|passengers?|travell?ers?)\b/i.test(label)
        && box.querySelectorAll('button').length >= 3 && !box.querySelector('input[type=checkbox]:checked')
    }
    return false
  }`
}

/** The button that starts a search, by its label. It only decides whether the form is read first. */
export const startsSearch = (label: string) => label.length <= 40 && /^(cerca|search|trova|find|andiamo|let.?s go|verifica (la )?disponibilit|check availability|mostra (i )?risultati|show results)/i.test(label.trim())

/**
 * What the form of a search button holds now, a label and a value per control. Null when it
 * is not a form with several fields. Values leave whole: a cut one would escape the redaction.
 */
export const formFactsProbe = String.raw`el => {
  const seen = x => x.getClientRects().length > 0
  const flat = s => (s || '').replace(/[\uE000-\uF8FF]/g, '').replace(/\s+/g, ' ').trim()
  const controls = box => [...box.querySelectorAll('input,select,textarea,button,[role=combobox],[role=button],[role=checkbox],[role=radio],[role=switch]')]
  const field = x => x.matches('input:not([type=hidden]):not([type=submit]):not([type=button]),input[role=combobox],select,textarea')
  let box = el.form || el.closest('form,[role=search]')
  for (let up = el.parentElement, i = 0; !box && up && up !== document.body && i < 8; i++, up = up.parentElement) if (controls(up).filter(x => field(x) && seen(x)).length > 1) box = up
  if (!box) return null
  const name = x => flat(x.getAttribute('aria-label') || (x.getAttribute('aria-labelledby') || '').split(/\s+/).map(i => document.getElementById(i)?.innerText || '').join(' ') || x.labels?.[0]?.innerText || x.placeholder || x.title || x.name)
  const out = []
  for (const x of controls(box)) {
    if (x === el || !seen(x) || x.type === 'password' || /^cc-/.test(x.autocomplete || '')) continue
    let line
    if (x.matches('select')) line = [name(x), flat(x.selectedOptions[0]?.innerText)]
    else if (x.matches('input[type=checkbox],input[type=radio],[role=checkbox],[role=radio],[role=switch]')) { if (x.checked || x.getAttribute('aria-checked') === 'true') line = [name(x), 'on'] }
    else if (field(x)) line = [name(x), !x.value.trim() ? 'empty' : x.value.length > 2000 ? 'long text' : x.value]
    else { const t = flat(x.innerText), n = name(x); if (t) line = [n === t ? '' : n, t] }
    if (line && !out.some(o => o[0] === line[0] && o[1] === line[1])) out.push(line)
  }
  return out.slice(0, 30)
}`

/**
 * Sent instead of pressing the search, once per page: the model compares, code
 * only shows. A form keeps its defaults silently and the results then look right.
 * What the page holds stays inside the evidence, apart from these words.
 */
export const compareForm = (request: string, time?: { set: string; asked: string }) => `Search not pressed yet. Compare the request with what the form holds now.${time ? `
The form is set to ${time.set} and the person asked for ${time.asked}. Change the time first: results would start from ${time.set}.` : ''}
The person asked: ${JSON.stringify(request.slice(0, 1000).replace(/</g, ' '))}
Fix what differs from the request or was left at a default that does not fit it: places, dates, time, number of people. Count the people in the form: remove anyone the person did not mention, and with neither number nor age in the request search for one adult. A fare, a budget or a preference adds no person and belongs to no other field: check it in the results. When the form agrees, press the search again without opening anything.`

// A clickable wrapper and the actual field can have different references.
// Only resolve a unique editable descendant. Never guess between two fields.
export function nestedField(snapshot: string, ref: string): string | undefined {
  if (!/^[a-zA-Z0-9]+$/.test(ref)) return
  const lines = snapshot.split('\n')
  const i = lines.findIndex(l => l.includes('[ref='+ref+']'))
  if (i < 0 || !/^\s*- (generic|group|label)\b/.test(lines[i]!)) return
  const level = lines[i]!.search(/\S/)
  let target: string | undefined
  for (const line of lines.slice(i+1)) {
    if (!line.trim()) continue
    if (line.search(/\S/) <= level) break
    if (!/^\s*- (combobox|textbox|searchbox|spinbutton)\b/.test(line)) continue
    const id = /\[ref=([a-zA-Z0-9]+)\]/.exec(line)?.[1]
    if (target || !id || /\[(disabled|readonly)\]/.test(line)) return
    target = id
  }
  return target
}

/**
 * What is written on a label and on every line under it, one entry per line, or
 * null when the label holds anything but words and its one field: a checkbox, a
 * button or a link there would make the click do something else.
 */
export function wordsUnder(snapshot: string, ref: string): string[] | null {
  const lines = snapshot.split('\n')
  const i = lines.findIndex(l => l.includes('[ref=' + ref + ']'))
  if (i < 0) return null
  const level = lines[i]!.search(/\S/)
  const end = lines.findIndex((l, j) => j > i && !!l.trim() && l.search(/\S/) <= level)
  const words: string[] = []
  for (const line of lines.slice(i, end < 0 ? undefined : end)) {
    if (!line.trim()) continue
    const m = /^\s*- (generic|group|label|text|paragraph|combobox|textbox|searchbox|spinbutton|img|\/placeholder)\b:?(.*)$/.exec(line)
    if (!m) return null
    // Only the marks of the snapshot itself go: brackets written by the page are words of the page
    words.push(m[2]!.replace(/ \[(?:ref=[A-Za-z0-9]+|cursor=pointer|active|expanded|disabled|readonly|required|level=\d+)\](?=[ :]|$)/g, '').replace(/^\s*:|"|:\s*$/g, ' ').trim())
  }
  return words.filter(Boolean)
}

/**
 * A label whose field cannot be addressed until the label is clicked: the only
 * field under `ref` is in the snapshot without a reference of its own.
 */
export function hidesField(snapshot: string, ref: string): boolean {
  const lines = snapshot.split('\n')
  const i = lines.findIndex(l => l.includes('[ref=' + ref + ']'))
  if (i < 0 || !/^\s*- (generic|group|label)\b/.test(lines[i]!)) return false
  const level = lines[i]!.search(/\S/)
  const end = lines.findIndex((l, j) => j > i && !!l.trim() && l.search(/\S/) <= level)
  const fields = lines.slice(i + 1, end < 0 ? undefined : end).filter(l => /^\s*- (combobox|textbox|searchbox|spinbutton)\b/.test(l))
  return fields.length === 1 && !/\[ref=/.test(fields[0]!)
}

// Snapshot rows can expose either an accessible name or a tree of cells.
// Never borrow a value from a sibling, an unselected tab or a link target.
export function resultRows(snapshot:string) {
  const rows:string[]=[]
  let depth=-1
  for (const line of snapshot.split('\n')) {
    if (!line.trim()) continue
    const indent=line.search(/\S/)
    if (indent<=depth) depth=-1
    const role=/^\s*- (row|listitem|option)\b/.exec(line)?.[1]
    const value=line.replace(/\[(?:ref|cursor)=[^\]]+\]/g,'').trim()
    if (/https?:|\/url:/.test(value)) continue
    if (role) {
      rows.push(value)
      depth=indent
    } else if (depth>=0) {
      rows[rows.length-1]+=' '+value
    }
  }
  return rows
}
