// What a line of a page snapshot says about an element: read by the daemon to judge a click, by the window to name a step.

/** Ruolo, nome e testo di un elemento dello snapshot (null se il ref non c'è). */
export interface RefInfo {
  role: string
  /** il nome accessibile, tra virgolette nella riga dello snapshot */
  name: string
  /** il testo in linea dopo `:` sulla stessa riga, se c'è (es. `- generic [ref=e5] [cursor=pointer]: Paga ora`) */
  text: string
}

/**
 * Il parser dei ref (PURO): cerca nell'ultimo snapshot la riga con
 * `[ref=<ref>]` e ne estrae ruolo, nome accessibile e testo in linea dopo `:`,
 * nel formato di Playwright MCP (`- button "Conferma" [ref=s3e12]`,
 * `- generic [ref=e5] [cursor=pointer]: Paga ora`). Il campo `element` che
 * scrive il modello NON vale: la verità è lo snapshot che il daemon ha ricevuto.
 */
export function refInfo(snapshot: string | null, ref: string): RefInfo | null {
  if (!snapshot || !ref) return null
  const token = ref.replace(/[^\w:-]/g, '') // il ref è opaco: niente regex injection
  if (!token) return null
  const re = new RegExp(`^\\s*-\\s+(\\w+)(?:\\s+"([^"]*)")?[^\\n]*?\\[ref=${token}(?:\\]|,|\\s)([^\\n]*)`, 'm')
  const m = re.exec(snapshot)
  if (!m) return null
  // il testo in linea: il primo `:` DOPO il ref (quelli del nome sono tra virgolette)
  const rest = m[3] ?? ''
  const colon = rest.indexOf(':')
  return { role: m[1]!.toLowerCase(), name: m[2] ?? '', text: colon >= 0 ? rest.slice(colon + 1).trim() : '' }
}
