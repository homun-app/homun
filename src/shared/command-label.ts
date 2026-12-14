// C2 (fase comandi leggibili): etichetta di ripiego PURA per i comandi
// senza descrizione (vecchi comandi in shell_jobs o chiamate senza description).
// Salta wrapper e preamboli (cd … &&, VAR=…, sudo, timeout N, env), prende
// il primo comando «vero» tra pipe / ; / && e restituisce `programma · oggetto`
// (host del primo URL senza www., oppure basename dell'ultimo percorso, oppure
// solo il programma), al massimo 40 caratteri.

export const COMMAND_LABEL_MAX_CHARS = 40

interface Token {
  value: string
  quoted: boolean
  envAssign: boolean
}

/** Divide la riga in segmenti su `;`, `&&`, `||`, `|`, `|&`, `&`, `\n` fuori virgolette. */
function splitSegments(command: string): string[] {
  const segments: string[] = []
  let cur = ''
  let quote: '"' | "'" | null = null
  let i = 0
  const flush = () => {
    const t = cur.trim()
    if (t) segments.push(t)
    cur = ''
  }
  while (i < command.length) {
    const ch = command[i]
    if (quote) {
      cur += ch
      if (ch === '\\' && quote === '"' && i + 1 < command.length) {
        cur += command[i + 1]
        i += 2
        continue
      }
      if (ch === quote) quote = null
      i++
      continue
    }
    if (ch === '\\' && i + 1 < command.length) {
      cur += ch + command[i + 1]
      i += 2
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      cur += ch
      i++
      continue
    }
    // commento fino a fine riga
    if (ch === '#' && (cur.length === 0 || /\s$/.test(cur))) {
      while (i < command.length && command[i] !== '\n') i++
      continue
    }
    if (ch === ';' || ch === '\n') {
      flush()
      i++
      continue
    }
    if (ch === '|') {
      flush()
      if (command[i + 1] === '|' || command[i + 1] === '&') i += 2
      else i++
      continue
    }
    if (ch === '&') {
      const prev = i > 0 ? command[i - 1] : ''
      const next = command[i + 1] ?? ''
      // non spezzare su redirections >&, <&, &>
      if (prev === '>' || prev === '<' || next === '>') {
        cur += ch
        i++
        continue
      }
      flush()
      if (next === '&') i += 2
      else i++
      continue
    }
    cur += ch
    i++
  }
  flush()
  return segments
}

/** Tokenizza un singolo segmento rispettando virgolette e escape. */
function tokenizeSegment(segment: string): Token[] {
  const tokens: Token[] = []
  let i = 0
  while (i < segment.length) {
    while (i < segment.length && /\s/.test(segment[i])) i++
    if (i >= segment.length) break
    let value = ''
    let quoted = false
    let startsWithQuote = segment[i] === '"' || segment[i] === "'"
    let unquotedPrefix = ''
    let seenQuote = false
    let quote: '"' | "'" | null = null
    while (i < segment.length) {
      const ch = segment[i]
      if (quote) {
        if (ch === '\\' && quote === '"' && i + 1 < segment.length) {
          value += segment[i + 1]
          i += 2
          continue
        }
        if (ch === quote) {
          quote = null
          i++
          continue
        }
        value += ch
        i++
        continue
      }
      if (/\s/.test(ch)) break
      if (ch === '\\' && i + 1 < segment.length) {
        value += segment[i + 1]
        if (!seenQuote) unquotedPrefix += segment[i + 1]
        i += 2
        continue
      }
      if (ch === '"' || ch === "'") {
        quote = ch
        quoted = true
        seenQuote = true
        i++
        continue
      }
      value += ch
      if (!seenQuote) unquotedPrefix += ch
      i++
    }
    // rimuove parentesi/graffe di raggruppamento isolate o attaccate a bordo
    if (!quoted && (value === '(' || value === ')' || value === '{' || value === '}')) continue
    if (!quoted && value.startsWith('(')) value = value.replace(/^\(+/, '')
    if (!quoted && value.endsWith(')')) value = value.replace(/\)+$/, '')
    if (!value) continue
    const envAssign = !startsWithQuote && /^[A-Za-z_][A-Za-z0-9_]*=/.test(unquotedPrefix)
    tokens.push({ value, quoted, envAssign })
  }
  return tokens
}

const STANDALONE_REDIR = /^(?:\d*|&)(?:>>?|<<?-?|<>|>&|<&)$/
const ATTACHED_REDIR = /^(?:\d*|&)(?:>>?|<<?-?|<>|>&|<&).+$/

/** Rimuove le redirezioni (`2>/dev/null`, `> out`, `2>&1`, …) dai token. */
function stripRedirections(tokens: Token[]): Token[] {
  const out: Token[] = []
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (!t.quoted && STANDALONE_REDIR.test(t.value)) {
      i++ // salta anche il bersaglio della redirezione
      continue
    }
    if (!t.quoted && ATTACHED_REDIR.test(t.value)) {
      continue
    }
    out.push(t)
  }
  return out
}

const SUDO_ARG_FLAGS = new Set(['-u', '-g', '-C', '-p', '-h', '-r', '-t', '-D', '-T', '-U'])
const TIMEOUT_ARG_FLAGS = new Set(['-k', '-s', '--kill-after', '--signal'])
const ENV_ARG_FLAGS = new Set(['-u', '-C', '-S', '--unset', '--chdir', '--split-string'])
const SKIP_SEGMENTS = new Set(['cd', 'pushd', 'popd'])

/**
 * Salta assegnazioni `VAR=…` e wrapper (`sudo`, `timeout N`, `env`, `nohup`, `command`)
 * all'inizio dei token di un segmento. Restituisce i token dal programma in poi,
 * oppure `null` se il segmento va saltato (es. `cd …` o nessun programma).
 */
function unwrapCommandTokens(tokens: Token[]): Token[] | null {
  let i = 0
  while (i < tokens.length) {
    const t = tokens[i]
    if (t.envAssign) {
      i++
      continue
    }
    if (!t.quoted && t.value === 'sudo') {
      i++
      while (i < tokens.length) {
        const cur = tokens[i]
        if (cur.envAssign) { i++; continue }
        if (!cur.quoted && cur.value === '--') { i++; break }
        if (!cur.quoted && cur.value.startsWith('-')) {
          i += SUDO_ARG_FLAGS.has(cur.value) ? 2 : 1
          continue
        }
        break
      }
      continue
    }
    if (!t.quoted && t.value === 'timeout') {
      i++
      while (i < tokens.length && !tokens[i].quoted && tokens[i].value.startsWith('-')) {
        const flag = tokens[i].value
        if (flag === '--') { i++; break }
        i += TIMEOUT_ARG_FLAGS.has(flag) ? 2 : 1
      }
      // salta la durata N (es. `30`, `10s`, `1.5m`)
      if (i < tokens.length) i++
      continue
    }
    if (!t.quoted && t.value === 'env') {
      i++
      while (i < tokens.length) {
        const cur = tokens[i]
        if (cur.envAssign) { i++; continue }
        if (!cur.quoted && cur.value === '--') { i++; break }
        if (!cur.quoted && cur.value.startsWith('-')) {
          i += ENV_ARG_FLAGS.has(cur.value) ? 2 : 1
          continue
        }
        break
      }
      continue
    }
    if (!t.quoted && (t.value === 'nohup' || t.value === 'command')) {
      i++
      if (t.value === 'command') {
        while (i < tokens.length && !tokens[i].quoted && tokens[i].value.startsWith('-')) i++
      }
      continue
    }
    break
  }
  if (i >= tokens.length) return null
  const head = tokens[i].value
  if (SKIP_SEGMENTS.has(head)) return null
  return tokens.slice(i)
}

function programName(raw: string): string | null {
  if (!raw || raw.startsWith('-')) return null
  const cleaned = raw.replace(/\/+$/, '')
  const base = cleaned.includes('/') ? cleaned.slice(cleaned.lastIndexOf('/') + 1) : cleaned
  if (!base || !/[A-Za-z0-9]/.test(base)) return null
  return base
}

/** Estrae l'host (senza `www.`) dal primo URL presente negli argomenti. */
function firstUrlHost(args: Token[]): string | null {
  for (const t of args) {
    const m = /https?:\/\/[^\s'"]+/i.exec(t.value)
    if (!m) continue
    let host = ''
    try {
      host = new URL(m[0]).hostname
    } catch {
      const hm = /^https?:\/\/([^/:?#]+)/i.exec(m[0])
      host = hm?.[1] ?? ''
    }
    host = host.toLowerCase().replace(/^www\./, '')
    if (host) return host
  }
  return null
}

/** Restituisce il basename se il token rappresenta un percorso/file, altrimenti null. */
function pathBasename(token: Token): string | null {
  const v = token.value
  if (!v || v.startsWith('-')) return null
  if (v === '.' || v === '..' || v === '…' || v === '...') return null
  // evita espressioni sed del tipo s/a/b/g
  if (/^s\/.*\/.*\/[a-z]*$/i.test(v)) return null
  if (v.includes('/')) {
    const trimmed = v.replace(/\/+$/, '')
    if (!trimmed) return null
    const base = trimmed.slice(trimmed.lastIndexOf('/') + 1)
    if (!base || base === '.' || base === '..' || base === '…' || base === '...') return null
    return base
  }
  // file senza slash ma con estensione riconoscibile (es. INDICE.md, v7.html),
  // escludendo numeri decimali / versioni brevi (3.14, 1.5s)
  if (/^[A-Za-z0-9_~-][A-Za-z0-9_@~.-]*\.[A-Za-z][A-Za-z0-9]{0,9}$/.test(v)) {
    return v
  }
  return null
}

function lastPathBasename(args: Token[]): string | null {
  let found: string | null = null
  for (const t of args) {
    const b = pathBasename(t)
    if (b) found = b
  }
  return found
}

function truncateLabel(label: string): string {
  const chars = Array.from(label)
  if (chars.length <= COMMAND_LABEL_MAX_CHARS) return label
  return chars.slice(0, COMMAND_LABEL_MAX_CHARS - 1).join('').trimEnd() + '…'
}

/**
 * Etichetta di ripiego PURA per un comando senza descrizione (C2).
 * Restituisce `programma · oggetto`, `programma`, oppure `''` se il comando
 * è vuoto o privo di un programma riconoscibile.
 */
export function commandLabel(command: string): string {
  if (typeof command !== 'string') return ''
  const segments = splitSegments(command)
  for (const seg of segments) {
    const tokens = stripRedirections(tokenizeSegment(seg))
    const unwrapped = unwrapCommandTokens(tokens)
    if (!unwrapped) continue
    const prog = programName(unwrapped[0].value)
    if (!prog) continue
    const args = unwrapped.slice(1)
    const obj = firstUrlHost(args) ?? lastPathBasename(args)
    return truncateLabel(obj ? `${prog} · ${obj}` : prog)
  }
  return ''
}
