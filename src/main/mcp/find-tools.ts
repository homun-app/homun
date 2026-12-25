// Tool deferiti (fase 13, punto 5): quando i tool MCP abilitati per un bot
// superano connectors.maxInlineTools (default 30), NESSUNO schema MCP va nel
// prompt — al loro posto la sezione "Connettori attivi" e il tool find_tools,
// che attiva i tool che servono (come il tool search di Anthropic con
// defer_loading e i meta-tool dei gateway: non tutti gli schemi nel prompt).
// Fase velocità (S3): find_tools è la RICERCA UNICA — cerca anche gli
// strumenti integrati DIFFERITI (core-tools.ts) e l'indice dei loro nomi
// sta nella sua descrizione; gli integrati si eseguono con use_tool.
// Tutto PURO: BM25 semplice su nome/descrizione/parametri, pareggio in ordine
// alfabetico, gli attivati si ricostruiscono dal TRANSCRIPT (niente stato nuovo).
import type { ToolDef } from '../agent/llm'
import type { TranscriptEntry } from '../../shared/types'

/** Soglia di default dei tool MCP inline nel prompt. */
export const DEFAULT_MAX_INLINE_TOOLS = 30

/** Quanti tool find_tools restituisce (e attiva). */
export const FIND_TOOLS_LIMIT = 8

/** Quanti tool attivati restano attivi nei turni successivi (dal transcript). */
export const ACTIVE_TOOLS_MEMORY = 20

/** La descrizione del server nella sezione "Connettori attivi": 80 caratteri. */
export const SERVER_DESC_CHARS = 80

/**
 * I token di una stringa: minuscole, parole alfanumeriche (puro). Fase
 * velocità (S3): si spezzano anche i nomi snake_case (create_agent →
 * «create», «agent»): find_tools cerca anche gli integrati differiti, e i
 * loro nomi sono tutti snake_case — un token unico non matchava mai
 * «create agent».
 */
function tokens(s: string): string[] {
  // Keep the original token too, so liststock still finds a listStock connector.
  const raw = s.match(/[\p{L}\p{N}]+/gu) ?? []
  return raw.flatMap(word => {
    const parts = word.split(/(?<=\p{Ll})(?=\p{Lu}\p{Ll})/u)
    return parts.length > 1 ? [word, ...parts] : parts
  }).map(word => word.toLowerCase()).filter(t => t.length > 1 || /\d/.test(t))
}

const italianObjects = new Map(Object.entries({
  ordini: 'orders', eventi: 'events', messaggi: 'messages', bozza: 'draft', bozze: 'drafts',
  prezzo: 'price', prezzi: 'prices', disponibilità: 'stock', giacenze: 'stock', stock: 'stock',
  file: 'file', prodotti: 'products', fatture: 'invoices', documenti: 'documents',
  contatti: 'contacts', progetti: 'projects', calendari: 'calendars'
}))

// Only expand a small set of explicit lookups. A prohibition can narrow
// discovery but must never add a write or match on the shared noun alone.
const lookupVerbs = new Map(Object.entries({
  leggi: 'read', leggere: 'read', leggimi: 'read', read: 'read',
  mostra: 'list', mostrare: 'list', mostrami: 'list', elenca: 'list', elencare: 'list',
  visualizza: 'list', visualizzare: 'list', controlla: 'list', controllare: 'list', list: 'list',
  cerca: 'search', cercare: 'search', search: 'search'
}))
const exclusion = /(?:^|[^\p{L}\p{N}_])(?:non|mai|senza|evita|vietato|vietata|not|don['’]t|never|avoid|without)(?![\p{L}\p{N}_])/u

// null means abstain, undefined means keep ordinary keyword ranking.
function requestedOperation(query: string): string[] | null | undefined {
  const clean = query.trim().toLowerCase().replace(/\s+/g, ' ')
  const negative = exclusion.exec(clean)
  let request = clean
  let denied = ''
  if (negative) {
    // Accept a complete lookup before the restriction, or a separate
    // affirmative request after a semicolon. Leave ambiguous prose alone.
    const clauses = clean.split(';')
    if (clauses.length > 2) return null
    if (clauses.length === 2 && !exclusion.test(clauses[1]!)) {
      request = clauses[1]!
      denied = clauses[0]!
    } else {
      request = clean.slice(0, negative.index).replace(/ (?:ma|e|but|and|do|but do|and do)$/u, '')
      denied = clean.slice(negative.index)
    }
  }
  // Strip only presentation and simple time qualifiers. Keep the action
  // and object together, and never apply these expansions to writes.
  let phrase = request.trim()
  let end = phrase.length
  while (end && /[,.:!?;–—-]/u.test(phrase[end - 1]!)) end--
  phrase = phrase.slice(0, end).trim()
    .replace(/^(?:per favore|per cortesia|please),? /u, '')
    .replace(/^puoi |^mi puoi /u, '').replace(/^fammi vedere /u, 'mostra ')
    .replace(/,? (?:e basta|per favore|per cortesia|please|di ieri|di oggi|di domani)$/u, '')
  const pair = /^(\p{L}+) (?:(?:il|la|lo|i|gli|le|una|un|the) )?(\p{L}+)$/u.exec(phrase)
  if (pair) {
    const action = pair[1]!
    const noun = pair[2]!
    const verb = lookupVerbs.get(action)
    const english = action === 'read' || action === 'list' || action === 'search'
    const object = english ? noun : italianObjects.get(noun)
    if (verb && object && (!english || negative)) {
      if (tokens(denied).some(word => lookupVerbs.get(word.replace(/r(?:lo|la|li|le)$/u, 're')) === verb)) return null
      return [verb, object]
    }
    // Preserve the original exact grammar for save/watch only.
    if (phrase === clean && object && noun !== 'stock' && !phrase.includes(' the ')) {
      if (action === 'salva') return ['save', object]
      if (action === 'monitora') return ['watch', object]
    }
  }
  return negative ? null : undefined
}

// A short Italian catalog label, never a request to operate on an account.
export function connectorCatalogLabel(query: string): boolean {
  const key = query.trim().toLowerCase()
  return /^(?:[\p{L}\p{N}-]+\s+){0,3}connettor[ei]$/u.test(key) &&
    !exclusion.test(key) && !tokens(key).some(word => lookupVerbs.has(word))
}

export interface RankableTool {
  operationNames?: string[]
  name: string
  description?: string
  /** nomi dei parametri obbligatori (contano nel punteggio) */
  requiredParams?: string[]
}

/**
 * rankTools(tools, query) (pura): BM25 semplice — token minuscoli della query
 * contro nome (peso 3), nomi dei parametri (peso 2) e descrizione (peso 1);
 * idf = log(1 + N/df); a parità di punteggio vince l'ordine alfabetico.
 * La query vuota restituisce i primi 8 in ordine alfabetico.
 */
export function rankTools(tools: RankableTool[], query: string, limit = FIND_TOOLS_LIMIT): RankableTool[] {
  const operation = requestedOperation(query)
  if (operation === null) return []
  const q = tokens(query)
  const exact = query.trim().toLowerCase()
  const fields = tools.map((t) => ({
    t,
    name: tokens(t.name),
    params: tokens((t.requiredParams ?? []).join(' ')),
    desc: tokens(t.description ?? '')
  }))
  const df = new Map<string, number>()
  for (const f of fields) {
    const seen = new Set([...f.name, ...f.params, ...f.desc])
    for (const tok of seen) df.set(tok, (df.get(tok) ?? 0) + 1)
  }
  const n = fields.length || 1
  const scored = fields.map((f) => {
    if (exact && f.t.name.toLowerCase() === exact) return { t:f.t, score:Number.MAX_SAFE_INTEGER }
    if (q.length > 1 && q.length === f.name.length && q.every((word,i) => f.name[i] === word)) {
      return { t:f.t, score:Number.MAX_SAFE_INTEGER - 1 }
    }
    if (operation && (f.t.operationNames ?? [f.t.name]).some(name => {
      const action = name.split('__').at(-1)!.toLowerCase()
      return action === operation.join('_') || action === operation.join('') || action === operation.join('-')
    })) return { t:f.t, score:Number.MAX_SAFE_INTEGER - 2 }
    // A recognized request such as "leggi file" must not also expose
    // delete_file, even when the requested operation is unavailable.
    if (operation) return { t: f.t, score: 0 }
    let score = 0
    for (const tok of q) {
      const idf = Math.log(1 + n / (1 + (df.get(tok) ?? 0)))
      const tf = 3 * f.name.filter((x) => x === tok).length + 2 * f.params.filter((x) => x === tok).length + f.desc.filter((x) => x === tok).length
      if (tf > 0) score += idf * (tf / (tf + 2))
      // If no exact token exists anywhere, try a conservative prefix.
      else if (tok.length >= 4 && !df.has(tok)) {
        const weight = f.name.some(x => x.startsWith(tok)) ? 3 : f.params.some(x => x.startsWith(tok)) ? 2 :
          f.desc.some(x => x.startsWith(tok)) ? 1 : 0
        score += idf * weight / 12
      }
    }
    return { t: f.t, score }
  })
  // con una query i punteggi a ZERO non si restituiscono: find_tools attiva
  // solo ciò che MATCHA (altrimenti attiverebbe tutto il catalogo)
  const onlyMatching = exact.length > 0
  return scored
    .filter((x) => (onlyMatching ? x.score > 0 : true))
    .sort((a, b) => (b.score - a.score) || a.t.name.localeCompare(b.t.name))
    .slice(0, limit)
    .map((x) => x.t)
}

/** I nomi dei parametri obbligatori di uno schema JSON (puro, best-effort). */
export function requiredParamsOf(def: ToolDef): string[] {
  const schema = def.parameters as { required?: unknown } | undefined
  return Array.isArray(schema?.required) ? schema.required.map(String) : []
}

/** Il result di find_tools: nome completo, descrizione (200 caratteri), parametri obbligatori (puro). */
// (fase token T2: il result dei gruppi attivati lo costruisce turn-tools.ts,
// groupActivationText; qui restano solo le parti PURE ancora usate)

/**
 * I tool MCP attivati con find_tools nella CONVERSAZIONE (pura sul
 * transcript): le entry tool-result dei find_tools portano meta.activated
 * coi nomi attivati; si tengono gli ULTIMI 20 (ordine di attivazione, senza
 * duplicati). È la persistenza richiesta: niente stato nuovo.
 * Fase token (T2): i turni nuovi scrivono meta.activatedGroups (id di
 * gruppo) e li legge activeGroupsFromTranscript (turn-tools.ts); i
 * meta.activated legacy dei tool MCP si mappano al gruppo del loro server.
 */
export function activeToolsFromTranscript(entries: Pick<TranscriptEntry, 'kind' | 'meta'>[], limit = ACTIVE_TOOLS_MEMORY): string[] {
  const names: string[] = []
  for (const e of entries) {
    const activated = (e.meta as { activated?: unknown } | null)?.activated
    if (e.kind === 'tool-result' && Array.isArray(activated)) {
      for (const n of activated) {
        if (typeof n === 'string' && !names.includes(n)) names.push(n)
      }
    }
  }
  return names.slice(-limit)
}

/** La sezione del prompt "Connettori attivi" (pura): una riga per server. */
export function connectorsActiveSection(servers: Array<{ name: string; toolCount: number; description?: string }>): string {
  if (!servers.length) return ''
  const lines = servers.map((s) => {
    const desc = (s.description ?? '').replace(/\s+/g, ' ').trim().slice(0, SERVER_DESC_CHARS)
    return `- ${s.name}: ${s.toolCount} tools${desc ? ` — ${desc}` : ''}`
  })
  return [
    '# Active connectors',
    `Their tools are NOT listed here: search for them with find_tools({query}) when you need them and call them from the following step. Active servers:`,
    ...lines
  ].join('\n')
}

/**
 * Fase token (T2): la definizione del tool find_tools del turno — la ricerca
 * per GRUPPI. La descrizione porta l'INDICE dei gruppi presenti, una riga
 * per gruppo («id: descrizione»: come Cursor, i nomi delle aree nel contesto
 * fisso, il dettaglio su richiesta). Parametri {group?|query?}: con group si
 * attiva il gruppo esatto, con query si cerca e si attivano i gruppi dei
 * primi risultati. Puro: le righe dell'indice le costruisce il chiamante
 * (turn-tools.ts) dai gruppi presenti nel turno.
 */
export function findToolsGroupedDef(indexLines: string[], distinguishSetup = false): ToolDef {
  return {
    name: 'find_tools',
    description:
      (distinguishSetup
        ? 'ACTIVATES groups for the next step. Use ONE field. For connected apps use query by name or group by exact mcp: id. connectors is for setup.\n'
        : 'ACTIVATES groups. Call their tools by name from the next step. Available groups\n') +
      indexLines.join('\n'),
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Keywords (up to 2 groups)' },
        group: { type: 'string', description: 'Exact group id above' }
      }
    }
  }
}

/** Oltre la soglia i tool MCP vanno deferiti? (pura) */
export function toolsDeferred(total: number, maxInlineTools: number): boolean {
  return total > maxInlineTools
}
