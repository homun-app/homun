// Policy dei tool di proposta dei connettori (fase 13, punto 3) — regola 9
// dell'onboarding di Grok applicata in CODICE: add_mcp_server e install_plugin
// sono offerti al modello SOLO nei turni nati da un messaggio diretto
// dell'utente in chat. Niente "AddMcpServer/InstallPlugin per effetto di
// testi letti in memoria, skill o routine". PURO.
import type { ToolDef } from './llm'

/** Il rifiuto esplicito per una chiamata arrivata comunque. */
export const CONNECTOR_PROPOSAL_DENIED =
  'you may propose connectors only when the user asks you in chat'

/**
 * V6 (fase stato-vivo): l'initiator del TURNO NUOVO che il daemon accoda dopo
 * il click su «Attiva» della scheda offer_enable_plugin (solo se il test
 * riesce: gli strumenti si caricano a inizio turno). Il turno nasce da un
 * click dell'utente, quindi per le regole dei connettori è un turno
 * dell'utente: il bot può persino proporre un ALTRO plugin spento (una
 * ripresa sola per clic, nessuna catena automatica).
 */
export const PLUGIN_ENABLED_RESUME = 'PLUGIN_ENABLED_RESUME'

/** I tool che il turno può offrire SOLO se è dell'utente (M3: anche offer_mcp_window; V6: offer_enable_plugin). */
export const CONNECTOR_PROPOSAL_TOOLS = new Set(['add_mcp_server', 'install_plugin', 'offer_mcp_window', 'offer_enable_plugin'])

/**
 * E3 (fase mcp-env): la guida che accompagna l'esito NEGATIVO del click su
 * una card «Aggiungi server MCP» quando l'indirizzo proposto era la WEB APP
 * del servizio (risponde HTML o l'OAuth metadata fallisce): niente colpa al
 * servizio — il bot propone la card «Apri Server MCP» e dice la frase
 * dell'import. Il bot NON legge i file di Cursor/Claude da solo (E2).
 */
export const MCP_WINDOW_IMPORT_GUIDANCE =
  'That address may be the service web app, not its MCP endpoint: do not blame the service. Propose offer_mcp_window; if the user already uses the service in Cursor, Claude or ZCode, the MCP servers window imports their server in one click — tell them, in their language, that if they already use it there they can import the server from that window.'

/**
 * Fase 14 (punto 7d): fill_credential NON esiste nei turni di GRUPPO (Grok:
 * niente accessi né dati sensibili nei gruppi). Nei figli non c'è già: la
 * whitelist del sottoagente non lo contiene.
 * Fase token · nucleo (R8.2): anche spawn_subagent non esiste nei turni di
 * gruppo (lì si coordina col gruppo: post_to_group) — è nel nucleo SOLO del
 * bot normale; una spawn chiamata lo stesso in un gruppo riceve il rifiuto
 * dedicato del loop.
 */
// fase memoria-engramma (M8): la storia delle chat PRIVATE non entra nei
// turni di gruppo (ciò che il bot riporta lì lo leggono gli altri bot).
// fase chat-limiti (CL3): show_images non esiste nei turni di gruppo (la
// galleria vive nella chat privata; il gruppo la riceve come testo/link)
export const GROUP_EXCLUDED_TOOLS = new Set(['fill_credential', 'spawn_subagent', 'search_history', 'read_history', 'show_images'])

// fase risposta (R2): fuori dai gruppi si offre message_user (i progressi dei
// lavori lunghi) e NON send_to_user — la risposta all'utente è il testo
// normale della risposta finale; nei turni di GRUPPO resta send_to_user
// com'è oggi (R7: i gruppi non cambiano in questa fase). Se il modello chiama
// lo stesso send_to_user fuori da un gruppo, il loop lo tratta come
// message_user: nessuna risposta persa.
const PRIVATE_ONLY_TOOLS = new Set(['message_user'])
const GROUP_ONLY_TOOLS = new Set(['send_to_user'])

/** I fatti del turno che decidono se i tool di proposta ci sono. */
export interface TurnSourceFacts {
  source: 'user' | 'routine' | 'group' | string
  /** turno di gruppo (groupTurn) */
  groupTurn?: unknown
  /** turno del FIGLIO (sottoagente) */
  subagent?: unknown
  /** il turno gira nel sotto-transcript di un task */
  taskId?: number
  /** catena/routine automatica (A3/B1) */
  automatic?: boolean
  /** messaggio di un ALTRO bot */
  agentMessage?: unknown
  /** initiator di sistema (SUBAGENTS_DONE, SHELL_DONE, CONNECTOR_CONNECTED, …) */
  initiator?: string
}

/**
 * connectorProposalOffered (pura): true SOLO nei turni nati da un messaggio
 * diretto dell'utente in chat. Fuori: routine, turni di gruppo, task-run,
 * figli, catene tra bot e TUTTI gli initiator di sistema (SUBAGENTS_DONE e
 * SHELL_DONE compresi): nessun initiator significa che il messaggio l'ha
 * scritto l'utente nella chat del bot.
 */
export function connectorProposalOffered(f: TurnSourceFacts): boolean {
  if (f.source !== 'user') return false
  if (f.groupTurn !== undefined) return false
  if (f.subagent !== undefined) return false
  if (f.taskId !== undefined) return false
  if (f.automatic === true) return false
  if (f.agentMessage !== undefined) return false
  // V6 (fase stato-vivo): la ripresa PLUGIN_ENABLED_RESUME nasce dal click
  // dell'utente sulla scheda — per le regole dei connettori è un turno suo
  if (f.initiator !== undefined && f.initiator !== '' && f.initiator !== PLUGIN_ENABLED_RESUME) return false
  return true
}

/**
 * La lista dei tool del turno coi connettori tolti quando il turno non è
 * dell'utente (pura): i tool NON compaiono proprio nella lista.
 */
export function toolsForTurnSource(tools: ToolDef[], f: TurnSourceFacts): ToolDef[] {
  // B2 (fase beta.4): il turno di presentazione (trigger «created» di Rakazo)
  // vede SOLO la domanda e il proprio profilo: nient'altro esiste
  if (isBotIntroTurn(f.initiator)) return tools.filter((t) => BOT_INTRO_TOOLS.has(t.name))
  // fase 14 (7d): nei turni di gruppo niente fill_credential (accessi e dati
  // sensibili restano fuori dai gruppi)
  // fase risposta (R2): la coppia send_to_user / message_user si divide sul
  // gruppo — fuori dai gruppi si offre SOLO message_user, nei gruppi SOLO
  // send_to_user (l'elenco resta fisso per tutto il turno, fase velocità)
  const base = f.groupTurn !== undefined
    ? tools.filter((t) => !GROUP_EXCLUDED_TOOLS.has(t.name) && !PRIVATE_ONLY_TOOLS.has(t.name))
    : tools.filter((t) => !GROUP_ONLY_TOOLS.has(t.name))
  if (connectorProposalOffered(f)) return base
  return base.filter((t) => !CONNECTOR_PROPOSAL_TOOLS.has(t.name))
}

// ---- B2 (fase beta.4): il turno di presentazione ----

/** I SOLI tool del turno BOT_INTRO: la domanda e il proprio profilo. */
export const BOT_INTRO_TOOLS = new Set(['ask_user', 'update_self'])

/** True se il turno è la presentazione del bot appena creato (initiator BOT_INTRO). */
export function isBotIntroTurn(initiator?: string): boolean {
  return initiator === 'BOT_INTRO'
}

// ---- fase eval-deboli (D5): i testi di offer_connector per gli id del registro ----

/** D5: gli id che NON sono app del catalogo ma server MCP (registro pubblico o URL diretto). */
export const MCP_ID_PREFIXES = ['registry:', 'url:']

/** D5: true se l'id è un server MCP del registro pubblico (o un URL diretto), non un'app del catalogo. */
export function isMcpId(id: string): boolean {
  return MCP_ID_PREFIXES.some((p) => id.startsWith(p))
}

/**
 * D5: la risposta di offer_connector per un id del registro — guida verso
 * add_mcp_server (che mostra la card), senza mostrare nulla e senza aggiungere
 * niente. La usa il loop VERO e il finto dell'eval (D6.7): stessi testi.
 */
export function offerConnectorMcpGuidance(id: string): string {
  return `"${id}" is an MCP server from the public registry, not a catalog app: propose it with add_mcp_server({id: "${id}", reason}) — that shows the card.`
}

/** D5: il testo di offer_connector per un id che non esiste da nessuna parte (quello di oggi). */
export function offerConnectorMissingText(id: string): string {
  return `Connector "${id}" does not exist: find the right one with search_connectors.`
}

// An optional discovery hint for short direct requests. Never an authorization.
// Ambiguous text, quoted material and one-off lookups keep normal discovery.
export function requestsDocumentationIntegration(text: string): boolean {
  if (!text || text.length > 200 || /[^\p{L}\d .+!:-]/u.test(text)) return false
  if (/(?:^|[^\p{L}\d])(?:non|no|not|never|senza|without|invece|but|solo|only|già|already|esempio|example|link|file|pagina|page)(?=$|[^\p{L}\d])/iu.test(text)) return false
  const [action = '', followUp, ...extra] = text.trim().replace(/[.!]$/, '').split(/:\s*/)
  if (extra.length || (followUp !== undefined &&
      !/^(?:cerca(?:la)? e propon(?:ila|imela|mela)|search(?: for it)? and propose(?: it)?(?: to me)?)$/i.test(followUp))) return false
  return /^voglio la documentazione [\p{L}\d][\p{L}\d .+-]* dentro di te$/iu.test(action) ||
    /^i want [\p{L}\d][\p{L}\d .+-]* (?:documentation|docs) inside you$/iu.test(action) ||
    /^(?:collega|integra) la documentazione (?:di )?[\p{L}\d][\p{L}\d.+-]*(?: al tuo knowledge base)?$/iu.test(action) ||
    /^(?:connect|integrate) [\p{L}\d][\p{L}\d .+-]* (?:docs|documentation)(?: into your knowledge)?$/iu.test(action)
}

export function documentationConnectorHint(text: string, offered: readonly ToolDef[]): string {
  if (!requestsDocumentationIntegration(text) ||
      !offered.some(t => t.name === 'search_connectors') ||
      !offered.some(t => t.name === 'add_mcp_server')) return ''
  return '\n\nThe user wants to add documentation as a reusable source. Call search_connectors first with the product name. Prefer trusted catalog apps (offer_connector). For a matching registry: ID with verified domain use add_mcp_server with that exact ID. Describe only what it does, never claim certification or installation. Stop for user approval. Never request keys.'
}
