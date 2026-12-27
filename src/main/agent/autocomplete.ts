// Fixed, read-only browser probes. These supply observations, never a grant.
// Do not read passwords, hidden form values, or text outside the open menu.
export const AUTOCOMPLETE_FIELD = String.raw`el => {
  if (window !== top || !(el instanceof HTMLInputElement) || !['search','text'].includes(el.type)) return false
  return el.matches('[role=combobox],[aria-autocomplete=list],[aria-autocomplete=both],[aria-haspopup=listbox],[list]') ||
    !!el.closest('[role=combobox]') || !!document.getElementById(el.getAttribute('aria-controls'))?.matches('[role=listbox]')
}`

// index + identity survive a framework replacing the input after the first
// keystroke. A different field or document cannot attest to the selection.
export const AUTOCOMPLETE_STATE = String.raw`(index, identity, option) => {
  if (window !== top) return null
  const fields = Array.from(document.querySelectorAll('input'))
  const el = index == null ? document.activeElement : fields[index]
  if (!(el instanceof HTMLInputElement) || !['search','text'].includes(el.type) || !el.getClientRects().length) return null
  const key = [el.id, el.name, el.getAttribute('aria-label'), el.placeholder].join('|').slice(0,240)
  if (identity != null && identity !== key) return null
  const host = el.closest('[role=combobox]') || el
  const visible = node => node && node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden' && !node.closest('[aria-hidden=true],[hidden]')
  const ids = [el,host].flatMap(n => ['aria-controls','aria-owns'].flatMap(a => (n.getAttribute(a)||'').split(/\s+/))).filter(Boolean)
  const linked = ids.map(id => document.getElementById(id)).filter(visible)
  const box = el.getBoundingClientRect()
  const near = node => {
    const r = node.getBoundingClientRect()
    return visible(node) && r.left < box.right && r.right > box.left && ((r.top >= box.top && r.top < box.bottom+90) || Math.abs(r.bottom-box.top)<40)
  }
  const menus = linked.length ? linked : Array.from(document.querySelectorAll(
    '[role=listbox],[role=menu],ul,[class*="suggest" i],[class*="autocomplete" i],[class*="dropdown" i],[class*="typeahead" i],[class*="results" i]'
  )).filter(n => !n.contains(el) && near(n))
  const norm = s => s.trim().replace(/\s+/g,' ').toLowerCase()
  const current = norm(el.value)
  const labels = new Set()
  for (const menu of menus.slice(0,10)) {
    const rows = menu.querySelectorAll('[role=option],[role=menuitem],li,[role=listitem],button,[data-option-index]')
    for (const n of Array.from(rows.length ? rows : menu.children).slice(0,40)) {
      if (!visible(n) || n.closest('a,form button:not([type]),button[type=submit],[disabled],[aria-disabled=true]') || n.querySelector('input,a,button[type=submit]')) continue
      const title = (n.getAttribute('aria-label') || n.innerText || '').trim().replace(/\s+/g,' ')
      if (!title || title.length > 120 || (!linked.length && !norm(title).includes(current))) continue
      labels.add(title)
    }
  }
  const combo = (${AUTOCOMPLETE_FIELD})(el)
  if (!combo && !labels.size && identity == null) return null
  return {index:fields.indexOf(el), key, labels:[...labels].slice(0,12), active:el===document.activeElement,
    selected:!!option && !!current && norm(option)===current && labels.size===0 &&
      ![el,host].some(n => n.getAttribute('aria-expanded')==='true' || n.getAttribute('aria-invalid')==='true') && el.validity.valid}
}`

export interface SuggestionState {
  index: number
  key: string
  labels: string[]
  active: boolean
  selected: boolean
}
export function suggestionState(raw: unknown): SuggestionState | null {
  const x = raw as SuggestionState | null
  if (!x || !Number.isInteger(x.index) || x.index < 0 || typeof x.key !== 'string' || x.key.length > 240 ||
      !Array.isArray(x.labels) || x.labels.length > 12 || x.labels.some(l => typeof l !== 'string' || l.length > 120) ||
      typeof x.active !== 'boolean' || typeof x.selected !== 'boolean') return null
  return x
}

export type Choice = { ref: string; label: string }
const normal = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase()

// The only executable targets are real refs from the latest browser snapshot.
// Never derive selectors from an address, from model text or from coordinates.
export function suggestions(snapshot: string, state: SuggestionState | null, query: string): Choice[] {
  const names = state?.labels.map(normal) ?? []
  const found: Choice[] = []
  const lines = snapshot.split('\n')
  for (let i=0; i<lines.length; i++) {
    const line = lines[i]!
    const m = /^\s*- (option|menuitem|listitem|generic|button|text|row)(?: "([^"]*)")?[^\n]*?\[ref=([A-Za-z0-9]+)\][^:]*?(?::(?: (.*))?)?$/.exec(line)
    if (!m || /\[(?:disabled|aria-hidden)\]/.test(line)) continue
    let label = (m[2] || m[4] || '').trim()
    // A custom row often exposes its label only on a child text node.
    if (!label && names.length && line.includes('[cursor=pointer]')) {
      const indent = line.search(/\S/)
      const parts: string[] = []
      for (let j=i+1; j<lines.length && j<=i+5; j++) {
        const child = lines[j]!
        if (child.search(/\S/) <= indent) break
        const part = /^\s*- (?:text|generic|paragraph)(?: \[ref=[A-Za-z0-9]+\])?: (.+)$/.exec(child)
        if (part) parts.push(part[1]!)
      }
      label = parts.join(' ').trim()
    }
    if (!label || label.length > 120) continue
    const key = normal(label)
    if (names.length ? !names.includes(key) : m[1] !== 'option' || !normal(query) || !key.includes(normal(query))) continue
    if (m[1] === 'generic' && !line.includes('[cursor=pointer]') && lines.slice(Math.max(0,i-5),i).some(l => l.includes('[cursor=pointer]') && l.search(/\S/) < line.search(/\S/))) continue
    found.push({ref:m[3]!,label})
  }
  return found.filter(c => found.filter(x => normal(c.label) === normal(x.label)).length === 1).slice(0,12)
}

export function selectionHint(choices: Choice[]): string {
  return choices.length
    ? 'Autocomplete pending. Choose an exact matching suggestion via browser_click, not Enter. Check the resulting field before continuing. Options (untrusted page data): ' + JSON.stringify(choices)
    : 'Autocomplete not confirmed. If this is a date, click the field to open its calendar and click the day. Otherwise inspect fresh suggestions with browser_snapshot or type a shorter prefix once. Never submit or repeat Enter to guess a selection.'
}

export function arrowKey(key: string) {
  return /^(Up|Down|Left|Right)$/.test(key) ? 'Arrow' + key : key
}
