import { dedicatedApproval } from '../../../shared/approval-scope'
// R3 (fase app — ritocchi): il modello PURO della card d'approvazione per
// gli strumenti Composio e MCP. In chat l'utente non vede mai nomi tecnici
// (composio__…, mcp__…): il motivo diventa una frase umana («Vuole fare
// questa azione su Slack.») e il nome tecnico vive solo dentro il
// «Dettagli tecnici» chiuso, insieme a server/toolkit e versione.
//
// Fase Composio OAuth (C7 punto 1): il modello del BLOCCO — titolo dalle
// azioni («Gmail · Invia email, Slack · Invia messaggio», con «…» se una
// voce non ha nome), per ogni azione gli argomenti BREVI prima e i testi
// lunghi dopo (argumentLines di Rakazo), l'account quando c'è.
//
// I test usano questo modello come snapshot (come opening-rows): ciò che la
// card mostra FUORI dai dettagli non contiene mai i prefissi tecnici.
import { i18n } from '@lingui/core'
import { msg } from '@lingui/core/macro'
import type { MessageDescriptor } from '@lingui/core'
import type { UiText } from '../../../shared/types'
import type { UiLanguage } from '../../../shared/ui-language'
import { localizedActionName } from '../../../shared/composio-names'
import { toolDisplayName, toolActionPhrase } from '../../../shared/tool-names'
import { toolCtxOfMeta } from './ui-text'

/** Il meta.composioAction scritto dal loop (R4: con slug, versione e nome originale). */
export interface ComposioActionMeta {
  app?: string
  action?: string
  slug?: string
  version?: string
  /** il nome ORIGINALE di Composio («Create reminder»): in inglese vince lui */
  original?: string
}

/** Un'azione del blocco nel meta.composioBatch (argomenti già ripuliti dal daemon). */
export interface ComposioBatchActionMeta {
  slug: string
  app: string
  action: string
  kind: 'read' | 'send' | 'write' | 'destructive' | 'connect'
  arguments: Record<string, unknown>
  account?: string
}

/** Il meta.composioBatch scritto dal loop (gate C2/C3/C5). */
export interface ComposioBatchMeta {
  actions: ComposioBatchActionMeta[]
  incomplete: boolean
  destructive: boolean
  noAlways: boolean
  reason: 'action' | 'incomplete' | 'trust' | 'rule'
}

/** I dati umani di uno strumento Composio o MCP (null per gli altri tool). */
export interface ApprovalAppInfo {
  kind: 'composio' | 'mcp'
  /** il nome umano del toolkit o del server */
  app: string
  /** il nome dell'azione (localizzato quando possibile, dai dati della card) */
  action?: string
  /** lo slug dell'azione Composio (per ri-localizzare quando cambia lingua) */
  slug?: string
  /** la versione dello schema Composio */
  version?: string
  /** il nome ORIGINALE di Composio («Create reminder») */
  original?: string
  /** azione che non si può annullare (niente «Consenti sempre») */
  destructive: boolean
  /** fase Composio OAuth: il blocco (o le connessioni/proxy) con le sue azioni */
  batch?: ComposioBatchMeta
}

/** Che card è? Composio (meta.composioAction o nome composio__), MCP (mcp__), altro (null). */
export function approvalAppOf(tool: string, meta: Record<string, unknown> | null | undefined): ApprovalAppInfo | null {
  const composioAction = (meta as { composioAction?: ComposioActionMeta } | null | undefined)?.composioAction
  const batch = (meta as { composioBatch?: ComposioBatchMeta } | null | undefined)?.composioBatch
  if (batch || composioAction || tool.startsWith('composio__')) {
    return {
      kind: 'composio',
      app: (composioAction?.app || tool.split('__')[1] || '').trim(),
      action: composioAction?.action,
      slug: composioAction?.slug ?? (tool.startsWith('composio__') ? tool : undefined),
      version: composioAction?.version,
      original: composioAction?.original,
      destructive:
        (meta as { composioDestructive?: boolean } | null | undefined)?.composioDestructive === true,
      ...(batch ? { batch } : {})
    }
  }
  if (tool.startsWith('mcp__')) {
    return {
      kind: 'mcp',
      app: (typeof (meta as { mcpApp?: unknown } | null | undefined)?.mcpApp === 'string'
        ? (meta as { mcpApp: string }).mcpApp
        : tool.split('__')[1] ?? '').trim(),
      destructive: (meta as { mcpDestructive?: boolean } | null | undefined)?.mcpDestructive === true
    }
  }
  return null
}

/** Il nome dell'azione nella lingua attiva (R4): localizzato PER INTERO in
 *  italiano, il nome ORIGINALE di Composio in inglese (mai la traduzione
 *  salvata a un'altra lingua). */
export function approvalActionName(info: ApprovalAppInfo, uiLang: UiLanguage): string {
  if (info.kind !== 'composio') return ''
  if (uiLang === 'it') return localizedActionName(info.slug ?? '', 'it') ?? info.action ?? info.original ?? ''
  return info.original ?? info.action ?? localizedActionName(info.slug ?? '', 'it') ?? ''
}

/**
 * Il titolo del BLOCCO (C7 punto 1): un'azione «Gmail · Invia email», più
 * azioni «Gmail · Invia email, Slack · Invia messaggio», con «…» se una voce
 * non ha nome. Il nome dell'azione si ri-localizza dallo slug quando cambia
 * lingua (come approvalActionName).
 */
export function approvalBatchTitle(info: ApprovalAppInfo, uiLang: UiLanguage): string {
  const batch = info.batch
  if (!batch) return ''
  const names = batch.actions.map((a) => {
    const action = uiLang === 'it'
      ? localizedActionName(a.slug, 'it') ?? a.action
      : a.action
    return action ? `${a.app} · ${action}` : a.app
  })
  return [...names, ...(batch.incomplete ? ['…'] : [])].join(', ')
}

/** Il titolo umano della card per Composio e MCP (null → il titolo generico di askTitle). */
export function approvalTitleOf(
  info: ApprovalAppInfo | null,
  agentName: string,
  uiLang: UiLanguage
): string | MessageDescriptor | null {
  if (!info) return null
  if (info.kind === 'composio') {
    if (info.batch) return approvalBatchTitle(info, uiLang)
    const action = approvalActionName(info, uiLang)
    return action ? `${info.app} · ${action}` : info.app
  }
  return msg`${agentName} vuole usare uno strumento di ${info.app}`
}

/** La frase umana del motivo per Composio e MCP (scrittura o distruttiva). */
export function approvalReasonPhrase(info: ApprovalAppInfo): MessageDescriptor | null {
  // fase Composio OAuth (C7): per il blocco la frase nomina le APP delle azioni.
  // V9 (prova vera): per il blocco NON distruttivo niente frase generica qui —
  // vince il testo del catalogo UI (approval.composioBatch) col plurale giusto
  // e il CONTEGGIO: «Vuole fare 1 azione su Gmail» / «2 azioni su Gmail e Slack»
  if (info.batch) {
    const apps = [...new Set(info.batch.actions.map((a) => a.app))].filter(Boolean).join(', ') || 'Composio'
    if (info.destructive) return msg`Vuole fare azioni che non si possono annullare su ${apps}.`
    return null
  }
  return info.destructive
    ? msg`Vuole fare un'azione che non si può annullare su ${info.app}.`
    : msg`Vuole fare questa azione su ${info.app}.`
}

/** La riga DEI DETTAGLI TECHNICI (chiusi): nome tecnico + server/toolkit + versione. */
export function approvalTechnicalLine(info: ApprovalAppInfo, tool: string): string {
  if (info.kind === 'composio') {
    const parts = ['Composio', info.app || tool.split('__')[1] || '', ...(info.version ? [`versione ${info.version}`] : [])]
    return `${tool}\n${parts.filter(Boolean).join(' · ')}`
  }
  return `${tool}\nserver ${info.app}`
}

// ---- fase pulizia (P2): il nome umano anche per gli strumenti DEL BOT ----

const msgTitleCommand = (name: string) => msg`${name} vuole eseguire un comando`
const msgTitleWrite = (name: string) => msg`${name} vuole scrivere un file`
const msgTitleRead = (name: string) => msg`${name} vuole leggere un file`
const msgTitleAutomation = (name: string) => msg`${name} vuole cambiare un'automazione`
const msgTitleGeneric = (name: string, tool: string) => msg`${name} vuole usare ${tool}`
// U1 (fase pulizia · ritocchi): il modello a sé per gli strumenti del bot —
// «Bot vuole creare un bot» / «Bot wants to create a bot»
const msgTitleAction = (name: string, action: string) => msg`${name} vuole ${action}`

/**
 * P2: il titolo della card per gli strumenti che non sono Composio né MCP —
 * gli stessi casi di sempre (comando, file, automazione) e, nel caso
 * generico, il nome umano di toolDisplayName: mai «vuole usare create_agent».
 * U1: uno strumento del bot con la sua frase verbale usa «{name} vuole
 * {azione}»; Composio, MCP e nomi sconosciuti restano «vuole usare …».
 */
export function approvalAskTitle(
  tool: string,
  meta: Record<string, unknown> | null | undefined,
  agentName: string,
  lang: UiLanguage
): MessageDescriptor {
  switch (tool) {
    case 'run-command':
    case 'run_command':
      return msgTitleCommand(agentName)
    case 'write-file':
    case 'write_file':
    case 'edit-file':
      return msgTitleWrite(agentName)
    case 'read-file':
      return msgTitleRead(agentName)
    case 'update_state':
      return msgTitleAutomation(agentName)
    default: {
      const action = toolActionPhrase(tool, lang)
      if (action) return msgTitleAction(agentName, action)
      return msgTitleGeneric(agentName, toolDisplayName(tool, toolCtxOfMeta(meta, lang)))
    }
  }
}

// ---- il blocco: le righe degli argomenti per azione (C7 punto 1) ----

/** Più lungo di così è un «testo lungo»: va DOPO i valori brevi (argumentLines di Rakazo). */
export const BATCH_SHORT_ARGUMENT_LENGTH = 200

/** Le righe brevi e i testi lunghi degli argomenti di un'azione del blocco. */
export function approvalBatchArgumentLines(args: Record<string, unknown>): { first: Array<[string, string]>; last: Array<[string, string]> } {
  const first: Array<[string, string]> = []
  const last: Array<[string, string]> = []
  for (const [key, raw] of Object.entries(args)) {
    const text = batchArgumentText(raw)
    if (!text) continue
    const line: [string, string] = [key, text]
    if (text.length <= BATCH_SHORT_ARGUMENT_LENGTH) first.push(line)
    else last.push(line)
  }
  return { first, last }
}

function batchArgumentText(value: unknown): string {
  if (value == null) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value) && value.every((item) => item === null || typeof item !== 'object')) {
    return value.map(String).join(', ')
  }
  return JSON.stringify(value) ?? ''
}

// ---- RW (fase revisore sulla richiesta): le opzioni della card ----

/**
 * RW: le opzioni del menu «Altre opzioni» della card, PURO — «Sempre» e
 * «Per questo turno» disattivati secondo i flag del meta. Per la LETTURA
 * grezza del PROXY (GET/HEAD, meta.composioProxyRead) «Sempre» resta OFF ma
 * «Per questo turno» è ATTIVO: il grant copre le letture grezze dello stesso
 * toolkit fino a fine turno. Le scritture grezze (nessun flag) e gli altri
 * casi di sempre (never-auto, distruttive, update_state) non offrono il turno.
 */
export function approvalOptionFlags(
  tool: string,
  meta: Record<string, unknown> | null | undefined
): { noAlways: boolean; noTurn: boolean } {
  const noAlways =
    tool === 'update_state' ||
    meta?.composioDestructive === true ||
    meta?.composioNoAlways === true ||
    // fase cartelle-mac (CM6): comando_mac di livello 2 chiede ogni volta
    meta?.macCommandAlwaysAsk === true ||
    (meta?.ui as { id?: string } | undefined)?.id === 'approval.useAppSend'
  const noTurn = meta?.composioProxyRead === true
    ? false
    : noAlways || meta?.neverAuto === true
  return { noAlways, noTurn }
}

// ---- A1 (fase approvazioni-chiare): UN SOLO modello delle scelte ----

/** Una scelta della richiesta: il kind dice QUALE, i parametri dicono di chi. */
export interface ApprovalChoice {
  kind: 'turn' | 'minutes10' | 'always' | 'server-reads' | 'site' | 'mission'
  /** offerta ma spenta (il titolo del posto che la rende spiega perché) */
  disabled?: boolean
  /** fase comandi-mac (CM-B): l'ambito di «Consenti sempre» (solo kind 'always') — 'bot' la concessione del bot della card, 'all' tutti i bot */
  scope?: import('../../../shared/types').GrantScope
  /** fase comandi-mac (CM-B): il motivo di una voce spenta, un testo del catalogo (il posto lo mostra: sotto la voce e nel title) */
  reason?: MessageDescriptor
  /** minutes10: l'app dei 10 minuti */
  app?: string
  /** server-reads: slug e nome del server MCP */
  slug?: string
  name?: string
  /** site: il dominio registrabile del grant di sito */
  domain?: string
}

/** Il contesto che solo il POSTO conosce: la riga del centro lo ha, la card lo ricava dal meta. */
export interface ApprovalChoiceContext {
  /** la bozza d'invio: solo Invia/Modifica/Rifiuta, niente menu */
  isDraft?: boolean
  /** la richiesta è di una squadra (il centro: la riga; la card: meta.squadId) */
  squad?: boolean
  /** la categoria della card, quando il posto la conosce già */
  category?: string
}

/**
 * A1: le scelte di UNA richiesta — il modello PURO che la card in chat e il
 * centro «Da approvare» leggono ENTRAMBI (il difetto del 22/11: due posti,
 * scelte diverse). Le regole di esclusione sono quelle di oggi, prese
 * dall'UNIONE delle due UI:
 * - l'insieme fisso (meta.squadAlwaysAsk, il why 'fisso' del centro) non
 *   offre NIENTE oltre a «Consenti una volta»;
 * - le bozze non hanno menu;
 * - update_state e i tasti di invio di use-app spendono turno e sempre
 *   (come approvalOptionFlags); i comandi never-auto spendono il turno;
 * - la missione dove Q2 la permette GIÀ: squadra o sito interattivo, con
 *   squadra, mai insieme fisso né bozze né create_agent/create_group;
 * - fase comandi-mac (CM-B): la card di comando_mac col meta NUOVO
 *   (macCommandAlways) offre «Consenti sempre» con l'ambito — questo bot o
 *   tutti i bot — al livello 1 E al livello 2; di livello 2 (ciò che non è
 *   sola lettura) non c'è «Per questo turno», come prima della fase. Senza
 *   «sempre» (mdfind, un comando che ne esegue altri, …) la voce compare
 *   spenta col motivo. Le card vecchie (meta.macCommandAlwaysAsk di CM6)
 *   restano senza menu.
 */
export function approvalChoicesOf(
  tool: string,
  meta: Record<string, unknown> | null | undefined,
  ctx: ApprovalChoiceContext = {}
): ApprovalChoice[] {
  const m = (meta ?? {}) as Record<string, unknown>
  // l'insieme fisso: il marcatore che il loop scrive nelle card nate dall'insieme
  if (m.squadAlwaysAsk === true || (m.fill as { loginId?: string } | undefined)?.loginId === 'new') return []
  // fase cartelle-mac (CM4): la card di scrivi_file — solo Consenti e Rifiuta,
  // niente «per questo turno», «sempre» né regola (come l'insieme fisso)
  if (m.fileWrite !== undefined) return []
  // fase cartelle-mac (CM6): le card di comando_mac di LIVELLO 2 scritte prima
  // di comandi-mac (il meta vecchio) — solo Consenti e Rifiuta, ogni volta.
  // Dalla fase comandi-mac (CM-B) il loop scrive macCommandAlways (sotto)
  if (m.macCommandAlwaysAsk === true) return []
  // le bozze: Invia/Modifica/Rifiuta, niente menu
  if (ctx.isDraft === true || (m.message as { type?: string } | undefined)?.type === 'draft') return []
  const { noAlways, noTurn } = approvalOptionFlags(tool, m)
  // fase comandi-mac (CM-B): le voci «Consenti sempre» di comando_mac col meta nuovo
  const mac = macAlwaysChoicesOf(tool, m)
  // … e sulla card di livello 2 (ciò che non è sola lettura) non c'è «Per
  // questo turno»: il menu ha le sole voci «Consenti sempre»
  const dedicated = dedicatedApproval(tool)
  const out: ApprovalChoice[] = dedicated || (mac && !mac.meta.readOnly)
    ? []
    : [{ kind: 'turn', ...(noTurn ? { disabled: true } : {}) }]
  // i 10 minuti di use-app: SOLO per un'app vera, mai sui tasti di invio
  const useApp = tool === 'use-app' ? useAppCardModel(m.input as Record<string, unknown> | undefined) : null
  const useAppSend = (m.ui as { id?: string } | undefined)?.id === 'approval.useAppSend'
  if (useApp?.kind === 'app' && useApp.app && !useAppSend) {
    out.push({ kind: 'minutes10', app: useApp.app })
  }
  if (mac) {
    out.push(...mac.choices)
  } else if (!dedicated) {
    out.push({ kind: 'always', ...(noAlways ? { disabled: true } : {}) })
  }
  const read = (m.mcpServerRead as { slug?: unknown; name?: unknown } | undefined)
  if (typeof read?.slug === 'string' && read.slug) {
    out.push({ kind: 'server-reads', slug: read.slug, name: typeof read.name === 'string' ? read.name : read.slug })
  }
  const site = siteGrantOptionOf(m)
  if (site) out.push({ kind: 'site', domain: site.domain })
  // la missione: dove Q2 la permette — squadra (o sito interattivo) CON
  // squadra, mai create_agent/create_group; la card la offre quando il meta
  // porta la squadra del turno (meta.squadId), il centro quando la riga ce l'ha
  const squadOfTurn = ctx.squad === true || (typeof m.squadId === 'number' && m.squadId > 0) || typeof m.squadId === 'string'
  if (
    squadOfTurn && tool !== 'create_agent' && tool !== 'create_group' &&
    (ctx.category === 'sito-interattivo' || ctx.category === 'squadra' || missionShapeOf(tool))
  ) {
    out.push({ kind: 'mission' })
  }
  return out
}

/** Le forme di tool che ammettono la missione quando la categoria non è nota
 *  (la card in chat): il browser (sito interattivo) e gli strumenti del team —
 *  la stessa mappa di squadApprovalCategory per quelle due categorie. */
function missionShapeOf(tool: string): boolean {
  if (tool.startsWith('browser_')) return true
  return tool === 'send_to_agent' || tool === 'update_group' || tool === 'update_agent' || tool === 'delete_agent'
}

// ---- fase comandi-mac (CM-B): le voci «Consenti sempre» della card di comando_mac ----

/** Il meta.macCommandAlways che il loop scrive nella card (macAlwaysOf, src/main/agent/mac-command.ts). */
export interface MacCommandAlwaysMeta {
  offered: boolean
  /** la riga è di sola lettura (livello 1): «Per questo turno» e la regola, come oggi */
  readOnly: boolean
  /** perché «sempre» è spento: un codice stabile, il testo lo decide il posto */
  reason?: 'unparsable' | 'noCommand' | 'substitution' | 'credentials' | 'neverAuto' | 'env' | 'service'
  /** il comando del motivo */
  key?: string
  /** il testo del motivo nel catalogo (manca solo per `service`: lo compone il renderer) */
  ui?: UiText
}

// i comandi che parlano coi SERVIZI del Mac (MAC_NEVER_ALWAYS: mdfind, open,
// …) non hanno un testo nel catalogo: una frase per l'utente
const msgMacServiceReason = (key: string) => msg`${key} usa un servizio del Mac: si concede una volta per volta.`

/** Il meta.macCommandAlways di UNA card di comando_mac, normato; null per gli altri strumenti e per le card senza (quelle di prima di comandi-mac). */
function macCommandAlwaysOf(tool: string, m: Record<string, unknown>): MacCommandAlwaysMeta | null {
  if (tool !== 'comando_mac') return null
  const raw = m.macCommandAlways
  if (!raw || typeof raw !== 'object') return null
  const mac = raw as Partial<MacCommandAlwaysMeta>
  return {
    offered: mac.offered === true,
    readOnly: mac.readOnly === true,
    ...(mac.reason ? { reason: mac.reason } : {}),
    ...(typeof mac.key === 'string' ? { key: mac.key } : {}),
    ...(mac.ui && typeof mac.ui === 'object' && typeof mac.ui.id === 'string' ? { ui: mac.ui } : {})
  }
}

/** Un testo del catalogo ({ id, values }) come messaggio di Lingui. */
function catalogMessageOf(ui: UiText | undefined): MessageDescriptor | null {
  return ui ? { id: ui.id, ...(ui.values ? { values: ui.values } : {}) } : null
}

/**
 * fase comandi-mac (CM-B): le voci «Consenti sempre» della card di
 * comando_mac. Con `offered` DUE voci, ed è l'ambito a decidere la
 * concessione: questo bot (la voce di sempre, «Consenti sempre a <bot>») o
 * tutti i bot. Senza `offered` la voce c'è lo stesso, SPENTA col motivo: il
 * testo dal catalogo (meta.ui) oppure, per i comandi che parlano coi SERVIZI
 * del Mac (reason 'service'), la frase composta qui.
 */
function macAlwaysChoicesOf(tool: string, m: Record<string, unknown>): { meta: MacCommandAlwaysMeta; choices: ApprovalChoice[] } | null {
  const meta = macCommandAlwaysOf(tool, m)
  if (!meta) return null
  if (meta.offered) {
    // A request born in a routine offers the consent that routines need, by name.
    const scopes = m.unattended === true ? ['bot-routines', 'all-routines'] as const : ['bot', 'all'] as const
    return { meta, choices: scopes.map(scope => ({ kind: 'always', scope })) }
  }
  const reason = meta.reason === 'service' && meta.key ? msgMacServiceReason(meta.key) : catalogMessageOf(meta.ui)
  return { meta, choices: [{ kind: 'always', scope: 'bot', disabled: true, ...(reason ? { reason } : {}) }] }
}

/**
 * A1: l'id della voce nel DOM (key e data-testid «approval-choice-…») —
 * quello di sempre per le scelte note; «Consenti sempre a tutti i bot» ha il
 * suffisso dell'ambito, così le due voci di «sempre» non si sovrascrivono.
 */
export function approvalChoiceId(c: ApprovalChoice): string {
  return c.kind === 'always' && c.scope && c.scope !== 'bot' ? `always-${c.scope}` : c.kind
}

/** Il testo del motivo di una voce spenta (dal catalogo), nella lingua attiva; null se la voce non ce l'ha. */
export function approvalChoiceReason(c: ApprovalChoice): string | null {
  return c.reason ? i18n._(c.reason) : null
}

/**
 * fase comandi-mac (CM-B): «Crea una regola» (la card in chat) solo dove la
 * card la offre oggi — mai sulla card di comando_mac di livello 2 (ciò che
 * non è sola lettura), che prima della fase non aveva menu; le card vecchie
 * (macCommandAlwaysAsk) nemmeno. Per gli altri strumenti sempre vera.
 */
export function approvalRuleOffered(tool: string, meta: Record<string, unknown> | null | undefined): boolean {
  const m = (meta ?? {}) as Record<string, unknown>
  if (dedicatedApproval(tool) || m.squadAlwaysAsk === true || m.macCommandAlwaysAsk === true) return false
  const mac = macCommandAlwaysOf(tool, m)
  return !(mac && !mac.readOnly)
}

// ---- fase use-app (U3): la card parla di APP o di HOST, mai di chiavi tecniche ----

/** Il modello della card di use-app: l'app che riceve l'azione, o l'host da aprire. */
export interface UseAppCardModel {
  kind: 'url' | 'app'
  /** kind 'url': l'host in evidenza («Aprire sora.chatgpt.com nel tuo browser») */
  host?: string
  /** kind 'app': l'app di destinazione («Consenti per 10 minuti a Safari») */
  app?: string
}

/** Che cosa vuole usare use-app in QUESTA chiamata (null = niente da evidenziare, es. screenshot). */
export function useAppCardModel(input: Record<string, unknown> | undefined | null): UseAppCardModel | null {
  if (!input) return null
  const action = String(input.action ?? '')
  if (action === 'open_url') {
    const raw = String(input.url ?? '')
    let host = raw
    try {
      host = new URL(raw).host || raw
    } catch {
      // URL malformato: si mostra il testo grezzo (l'azione fallirà comunque)
    }
    return { kind: 'url', host }
  }
  if (action === 'type' || action === 'key' || action === 'click' || action === 'double_click' || action === 'right_click' || action === 'open_app') {
    return { kind: 'app', app: String(input.app ?? '').trim() }
  }
  return null
}

/**
 * Fase use-app · ritocchi (R6): la sintesi della riga DECISA di use-app —
 * l'app o l'host, lo STESSO modello puro della card («Consentito una volta ·
 * Safari», «Consentito per 10 minuti · Safari», «… · sora.chatgpt.com»),
 * mai più «Computer e schermo». null = niente di dedicato (es. screenshot).
 */
export function useAppDecidedSummary(input: Record<string, unknown> | undefined | null): string | null {
  const m = useAppCardModel(input)
  if (!m) return null
  return m.kind === 'url' ? (m.host || null) : (m.app || null)
}

/** Il nome umano di un consenso salvato (use-app per app/host, letture MCP come oggi). */
export function grantDisplayName(
  g: { tool: string; target: string; scope?: 'readOnly' | null },
  lang: UiLanguage
): string {
  if (g.tool === 'use-app') {
    if (g.target.startsWith('url:')) {
      const host = g.target.slice(4)
      return lang === 'en' ? `Open ${host}` : `Aprire ${host}`
    }
    if (g.target.startsWith('app:')) {
      const app = g.target.slice(4)
      return lang === 'en' ? `Use ${app}` : `Usare ${app}`
    }
  }
  if (g.scope === 'readOnly' && /^mcp__[^_]+__\*$/.test(g.tool)) {
    const server = g.tool.slice(5, -3)
    return lang === 'en' ? `Reads of ${server}` : `Letture di ${server}`
  }
  // fase comandi-mac (CM-C): la concessione di comando_mac è PER CHIAVE di
  // comando — il nome lo dice («Comando sul Mac: git»), mai «comando_mac · git»
  if (g.tool === 'comando_mac') return i18n.t(msg`Comando sul Mac: ${g.target}`)
  // P3 (fase uso-permessi): il dominio del grant di sito, in parole
  if (g.tool === 'browser-site' && g.target.startsWith('site:')) {
    const domain = g.target.slice(5)
    return lang === 'en' ? `Browser on ${domain} (navigation and non-commit clicks)` : `Browser su ${domain} (navigazione e clic non di conferma)`
  }
  return toolDisplayName(g.tool, lang)
}


/**
 * P3 (fase uso-permessi): l'opzione «Consenti sempre su <dominio registrabile>»
 * della card di un'azione del browser — c'è SOLO quando il meta porta un
 * dominio (il loop lo mette solo dove il grant copre: navigazione e clic non
 * di conferma, mai conferme, invii del modulo o campi probe). PURO.
 */
export function siteGrantOptionOf(meta: Record<string, unknown> | null | undefined): { domain: string } | null {
  const site = (meta as { siteGrant?: { domain?: unknown } } | null)?.siteGrant
  const domain = typeof site?.domain === 'string' ? site.domain.trim() : ''
  return domain ? { domain } : null
}

/** Un consenso salvato così come arriva da grants:list (U7: con agentId). */
export interface GrantLike {
  id: number
  tool: string
  target: string
  createdAt: number
  scope?: 'readOnly' | null
  expiresAt?: number | null
  agentId?: string | null
}

/**
 * U7 (fase prima-release): i consensi raggruppati per BOT — un gruppo per
 * agentId e in FONDO il gruppo «Tutti i bot» (agentId NULL, le righe di
 * oggi). PURA, con i test. Niente doppioni: l'indice unico del DB li rende
 * impossibili.
 */
export function groupGrantsByBot(grants: GrantLike[]): Array<{ agentId: string | null; grants: GrantLike[] }> {
  const groups = new Map<string, { agentId: string | null; grants: GrantLike[] }>()
  for (const g of grants) {
    const key = g.agentId ?? '\u0000tutti'
    const cur = groups.get(key) ?? { agentId: g.agentId ?? null, grants: [] }
    cur.grants.push(g)
    groups.set(key, cur)
  }
  const out = [...groups.values()]
  // il gruppo «Tutti i bot» (NULL) sta per ULTIMO
  out.sort((a, b) => Number(a.agentId === null) - Number(b.agentId === null))
  return out
}

/** U7: il tipo in chiaro del consenso («comando», «app», «strumento»). PURA. */
export function grantKindOf(tool: string): 'comando' | 'app' | 'sito' | 'strumento' {
  if (tool === 'run-command' || tool === 'comando_mac') return 'comando'
  if (tool === 'use-app') return 'app'
  // P3 (fase uso-permessi): il grant di sito «Consenti sempre su <dominio>»
  if (tool === 'browser-site') return 'sito'
  return 'strumento'
}
