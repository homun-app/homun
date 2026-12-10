// Connectors — COMPOSIO_MANAGE_CONNECTIONS: voci, parsing e account collegati.
// tool-batch.ts riesporta i nomi pubblici di tutti i moduli.

// ---- COMPOSIO_MANAGE_CONNECTIONS (C5) ----

/** Il modo di una voce di toolkits[] di COMPOSIO_MANAGE_CONNECTIONS. */
export type ComposioConnectionEntryKind = 'read' | 'connect' | 'write' | 'destructive'

/** Le voci di toolkits[] di una chiamata a COMPOSIO_MANAGE_CONNECTIONS (tolerante). */
export function manageConnectionsEntries(
  args: Record<string, unknown>
): Array<{ name: string; action: 'add' | 'rename' | 'list' | 'remove'; account_id?: string; alias?: string; named: boolean }> {
  const toolkits = args.toolkits
  if (!Array.isArray(toolkits)) return []
  return toolkits.map((raw) => {
    const entry = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
    const name = entry.name
    const action = entry.action
    const account = entry.account_id
    const alias = entry.alias
    return {
      name: typeof name === 'string' && name.trim() ? name.trim() : '',
      action: action === 'rename' || action === 'list' || action === 'remove' ? action : 'add',
      ...(typeof account === 'string' && account.trim() ? { account_id: account.trim() } : {}),
      ...(typeof alias === 'string' && alias.trim() ? { alias: alias.trim() } : {}),
      named: typeof name === 'string' && !!name.trim()
    }
  })
}

/** Il modo di una voce di toolkits[] (C5 punto 1: list lettura, add card di collegamento, rename card, remove distruttiva). */
export function manageConnectionsEntryKind(action: 'add' | 'rename' | 'list' | 'remove'): ComposioConnectionEntryKind {
  switch (action) {
    case 'list':
      return 'read'
    case 'add':
      return 'connect'
    case 'rename':
      return 'write'
    case 'remove':
      return 'destructive'
  }
}

/**
 * Il risultato tollerante di COMPOSIO_MANAGE_CONNECTIONS (C5 punto 3). V8
 * (prova vera): la forma VERA — `data.results.<toolkit>.status` con
 * `accounts[].id/status/is_default` e `user_info.email`, stati in
 * minuscolo — si legge PER PRIMA; il walk ricorsivo resta come ripiego
 * tollerante per le altre forme.
 */
export interface ParsedConnectionsAccount {
  id?: string
  status?: string
  alias?: string
  toolkit?: string
  /** la forma vera lo dice: l'account da preferire per quel toolkit */
  isDefault?: boolean
  /** l'email dell'account quando `list` la dà (user_info.email) */
  email?: string
}

export interface ParsedConnectionsResult {
  /** i link di autorizzazione trovati (redirect_url), con il toolkit vicino se c'è */
  redirectUrls: Array<{ url: string; toolkit?: string }>
  /** gli account trovati: id, stato, alias, is_default ed email quando ci sono */
  accounts: ParsedConnectionsAccount[]
  /** il session_id che il server chiede di ripassare nelle chiamate successive */
  sessionId?: string
}

/** La forma VERA di `list` (V8): data.results.<toolkit> con status e accounts[]. */
function parseRealConnectionsShape(root: unknown, out: ParsedConnectionsResult): boolean {
  const data = (root as { data?: unknown } | null | undefined)?.data
  const results = (data as { results?: unknown } | null | undefined)?.results
  if (!results || typeof results !== 'object' || Array.isArray(results)) return false
  let any = false
  for (const [toolkit, raw] of Object.entries(results as Record<string, unknown>)) {
    if (!raw || typeof raw !== 'object') continue
    const v = raw as Record<string, unknown>
    const status = typeof v.status === 'string' ? v.status.toLowerCase() : undefined
    if (status !== undefined) any = true
    if (Array.isArray(v.accounts)) {
      for (const accRaw of v.accounts) {
        if (!accRaw || typeof accRaw !== 'object') continue
        const acc = accRaw as Record<string, unknown>
        out.accounts.push({
          toolkit,
          ...(typeof acc.id === 'string' && acc.id ? { id: acc.id } : {}),
          ...(typeof acc.status === 'string' && acc.status ? { status: acc.status.toLowerCase() } : {}),
          ...(acc.is_default === true ? { isDefault: true } : {}),
          // CA1 (fase composio-account): l'alias dell'account, quando `list` lo dà
          ...(typeof acc.alias === 'string' && acc.alias.trim() ? { alias: acc.alias.trim() } : {}),
          ...(typeof (acc.user_info as { email?: unknown } | null | undefined)?.email === 'string'
            ? { email: (acc.user_info as { email: string }).email }
            : {})
        })
        any = true
      }
    }
  }
  return any
}

/** Cerca ricorsivamente le chiavi note in un JSON qualsiasi (tollerante). */
export function parseConnectionsResult(output: string): ParsedConnectionsResult {
  let root: unknown
  try {
    root = JSON.parse(output)
  } catch {
    return { redirectUrls: [], accounts: [] }
  }
  const out: ParsedConnectionsResult = { redirectUrls: [], accounts: [] }
  // V8: il session_id del workflow (data.session.id) quando c'è
  const session = (root as { data?: { session?: { id?: unknown } } } | null | undefined)?.data?.session
  if (session && typeof session.id === 'string' && session.id) out.sessionId = session.id
  // V8: la forma VERA per prima — i suoi account stanno in testa (il chiamante
  // li preferisce: is_default, email, stato in minuscolo)
  if (parseRealConnectionsShape(root, out)) {
    walkTolerant(root, out, undefined)
    return out
  }
  walkTolerant(root, out, undefined)
  return out
}

function walkTolerant(node: unknown, out: ParsedConnectionsResult, toolkitHint?: string): void {
  if (Array.isArray(node)) {
    for (const item of node) walkTolerant(item, out, toolkitHint)
    return
  }
  if (!node || typeof node !== 'object') return
  const record = node as Record<string, unknown>
  const toolkit =
    typeof record.toolkit === 'string'
      ? record.toolkit
      : typeof record.toolkit_slug === 'string'
        ? record.toolkit_slug
        : typeof record.name === 'string' && !('redirect_url' in record)
          ? record.name
          : toolkitHint
  for (const [key, value] of Object.entries(record)) {
    if ((key === 'redirect_url' || key === 'redirectUrl' || key === 'auth_url') && typeof value === 'string' && /^https?:\/\//.test(value)) {
      out.redirectUrls.push({ url: value, ...(toolkit ? { toolkit } : {}) })
    }
  }
  const id = typeof record.account_id === 'string' ? record.account_id : typeof record.id === 'string' && record.status !== undefined ? record.id : undefined
  const status = typeof record.status === 'string' ? record.status : undefined
  const alias = typeof record.alias === 'string' ? record.alias : undefined
  if ((id !== undefined || status !== undefined) && (toolkit !== undefined || alias !== undefined || id !== undefined)) {
    out.accounts.push({ ...(id !== undefined ? { id } : {}), ...(status !== undefined ? { status } : {}), ...(alias !== undefined ? { alias } : {}), ...(toolkit !== undefined ? { toolkit } : {}) })
  }
  for (const value of Object.values(record)) {
    if (value && typeof value === 'object') walkTolerant(value, out, toolkit)
  }
}

/**
 * V8: gli account di un toolkit dal risultato di `list`, nell'ordine che
 * interessa al gateway: prima l'account is_default, poi gli attivi, poi il
 * resto (la forma vera li mette in testa; il ripiego tollerante segue).
 */
export function connectionsAccountsOf(parsed: ParsedConnectionsResult, toolkit: string): ParsedConnectionsAccount[] {
  const slug = toolkit.toLowerCase()
  const ofToolkit = parsed.accounts.filter((a) => (a.toolkit ?? '').toLowerCase() === slug)
  const rank = (a: ParsedConnectionsAccount): number => {
    if (a.isDefault) return 0
    if (String(a.status ?? '').toLowerCase() === 'active') return 1
    return 2
  }
  return ofToolkit.sort((a, b) => rank(a) - rank(b))
}

/**
 * CA1 (fase composio-account): la risposta di `add` dice che si è al MASSIMO
 * di account per il toolkit? («Always creates a new auth link. Enforces max
 * account limit» dello schema.) Tollerante sul testo: la forma dell'errore
 * del server non è documentata, si cercano le parole del limite.
 */
export function accountLimitReachedIn(output: string): boolean {
  return /max(?:imum)?\s+(?:number\s+of\s+)?(?:accounts?|connections?)\s*(?:\([^)]*\))?\s*(?:limit|reached|allowed)|too many accounts?|account\s*limit/i.test(output)
}

/**
 * Il risultato di COMPOSIO_MANAGE_CONNECTIONS `add` AL MODELLO: il link NON
 * passa nel testo libero (C5 punto 1) — sta nella card, il risultato dice
 * che è lì e di aspettare la conferma dell'utente.
 */
export function manageConnectionsAgentResult(output: string, links: Array<{ toolkit?: string }>): string {
  if (links.length === 0) return output
  const names = links.map((l) => l.toolkit ?? 'the app').join(', ')
  return [
    `The authorization link for ${names} has been shown to the user in a connection card: they must click it to finish the login in the browser.`,
    'Wait for the user confirmation; Homun checks the connection and updates the card. Do not print or repeat the link.'
  ].join(' ')
}
