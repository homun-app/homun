// Fase 16 (U4): filtro della ricerca della sidebar e anteprima dell'ultimo
// messaggio visibile. Funzioni pure, testate.
// Fase 17a (L3): le anteprime CON prefisso ("Tu: …", "Bozza per …") sono
// message descriptor (i prefissi si traducono, i contenuti no); le altre
// restano stringhe di dati.
import type { MessageDescriptor } from '@lingui/core'
import { msg } from '@lingui/core/macro'
import type { Agent, GroupInfo, TranscriptEntry } from '../../shared/types'
import type { BotState } from './bot/bot-state'

/** L'anteprima della sidebar: testo di dati oppure un descriptor da tradurre. */
export type SidebarPreview = string | MessageDescriptor

/**
 * La query della ricerca: maiuscole/minuscole irrilevanti, gli spazi separano
 * parole che devono esserci TUTTE (and), la stringa vuota matcha tutto.
 */
export function matchesQuery(name: string, query: string): boolean {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (tokens.length === 0) return true
  const n = name.toLowerCase()
  return tokens.every((t) => n.includes(t))
}

/** La lista dei bot e dei gruppi che passano la ricerca per nome. */
export function filterSidebar(agents: Agent[], groups: GroupInfo[], query: string): { agents: Agent[]; groups: GroupInfo[] } {
  if (!query.trim()) return { agents, groups }
  return {
    agents: agents.filter((a) => matchesQuery(a.name, query)),
    groups: groups.filter((g) => matchesQuery(g.name, query))
  }
}

// ---- fase 16b (S2): chi ti risponde — il modello della barra ----

/** Una squadra della barra: coordinatore in testa, membri sotto di lui. */
export interface SidebarTeam {
  group: GroupInfo
  coordinator: Agent | null
  /** i membri BOT senza il coordinatore, in ordine di ingresso */
  members: Agent[]
  /** un membro (coordinatore compreso) è in attesa dell'utente */
  waiting: boolean
  /** quanti membri aspettano l'utente (il contatore della barra stretta) */
  waitingCount: number
  /** l'attività recente: l'ultimo messaggio, o la creazione */
  lastAt: number
  /**
   * R1/R2 (fase barra-sobria): lo stato AGGREGATO della squadra — l'ordine
   * della priorità è «aspetta te» > «lavora» > «finito» > «fermo».
   */
  state: RowState
}

/** Un bot singolo della barra (né principale, né in squadra, né figlio). */
export interface SidebarBot {
  /** S3 (fase isolamento-suite): id e nome RIPETUTI in testa alla riga — li legge orderRows, per l'ordine fisso a parità */
  id: string
  name: string
  agent: Agent
  /** la sezione «progetto», se c'è */
  section: string | null
  /**
   * AH2 (fase aiutanti): un FIGLIO di questo bot ha una card aperta — la
   * barra lo segna «ti aspetta» anche se il suo turno è finito.
   */
  childWaiting: boolean
  /** R1 (fase barra-sobria): la riga lo mostra col pallino, non più con la mascotte */
  waiting: boolean
  /**
   * M4 (fase beta12-correzioni): lavora ADESSO (thinking/speaking/listening)
   * — per l'ordine conta come attività di adesso: sta subito dopo chi
   * aspetta te, sopra chi è fermo da poco.
   */
  works: boolean
  /** lo stato della mascotte, per il segno a destra (R2) e l'ordinamento */
  state: BotState
  /** l'ultima attività: lastSendAt, o la creazione (per «4m», «1g») */
  lastAt: number | null
}

/** fase barra-ordine (BO1): una riga dei Fissati — un bot o una squadra, con la sua chiave in `sidebar.pins`. */
export type SidebarPinnedItem =
  | { kind: 'agent'; key: string; bot: SidebarBot }
  | { kind: 'group'; key: string; team: SidebarTeam }

/** Il modello completo: i Fissati, le squadre (ordinate), i bot singoli. */
export interface SidebarModel {
  main: Agent | null
  /** AH2 (fase aiutanti): anche il principale può avere un figlio che aspetta */
  mainWaiting: boolean
  /**
   * fase barra-ordine (BO1): i Fissati, nell'ordine di `sidebar.pins` —
   * bot e squadre insieme. Senza l'impostazione è il solo principale.
   */
  pins: SidebarPinnedItem[]
  teams: SidebarTeam[]
  bots: SidebarBot[]
  /**
   * K2 (fase team-bot): chi NON sta più nella barra viva — gli archiviati e
   * gli eliminati (recuperabili 30 giorni) per la sezione «Archiviati».
   */
  removed: {
    archivedTeams: GroupInfo[]
    archivedBots: Agent[]
    deletedTeams: GroupInfo[]
    deletedBots: Agent[]
  }
}

/**
 * buildSidebarModel (fase 16b, S2 — pura, testata): la regola è «chi ti
 * risponde sta in fila; chi lavora per lui sta sotto, rientrato». Restituisce
 * 1. il bot principale (mainAgentId, altrimenti il primo bot, come
 *    effectiveMain);
 * 2. le squadre, ordinate: prima quelle con qualcuno che ti aspetta, poi per
 *    attività recente; coordinator e membri risolti;
 * 3. i bot che non sono il principale, non stanno in nessuna squadra e non
 *    sono FIGLI (i sottoagenti non vanno mai in barra), con la loro sezione.
 * La ricerca filtra per nome di bot e di squadra: una squadra resta se il
 * nome della squadra, del coordinatore o di un membro combacia. Il principale
 * resta sempre visibile (è il punto d'ingresso).
 */
export function buildSidebarModel(
  agents: Agent[],
  groups: GroupInfo[],
  mainAgentId: string | null,
  query = '',
  /** AH2 (fase aiutanti): bot con un FIGLIO fermo su una card («ti aspetta») */
  waitingOnChildren: ReadonlySet<string> = new Set(),
  /**
   * R1 (fase barra-sobria): gli stati della mascotte e i tempi dell'ultima
   * attività, già risolti da chi chiama (botStateFor/lastSendAt dello store).
   * Senza opzioni si torna alla sola lettura dello status, come prima.
   */
  opts: { states?: Readonly<Record<string, BotState>>; lastSendAt?: Readonly<Record<string, number>>; pins?: unknown } = {}
): SidebarModel {
  // i FIGLI (sottoagenti) non compaiono MAI nella barra; K2 (fase team-bot):
  // nemmeno gli archiviati e gli eliminati — stanno in «Archiviati»
  const bots = agents.filter((a) => !a.parentId)
  const live = (a: Agent): boolean => !a.archivedAt && !a.deletedAt
  const main = bots.find((a) => a.id === mainAgentId && live(a)) ?? bots.find(live) ?? null

  // K2: i team archiviati/eliminati non contano come squadre (i loro membri
  // tornano bot singoli finché il team dorme)
  const liveGroups = groups.filter((g) => !g.archivedAt && !g.deletedAt)
  const removed = {
    archivedTeams: groups.filter((g) => g.archivedAt && !g.deletedAt),
    archivedBots: bots.filter((a) => a.archivedAt && !a.deletedAt),
    deletedTeams: groups.filter((g) => !!g.deletedAt),
    deletedBots: bots.filter((a) => !!a.deletedAt)
  }

  const teams: SidebarTeam[] = []
  const inTeams = new Set<string>()
  for (const g of liveGroups) {
    const resolved: Agent[] = []
    for (const m of g.members) {
      const a = bots.find((x) => x.id === m.agentId)
      if (a) resolved.push(a)
    }
    for (const a of resolved) inTeams.add(a.id)
    const coordinator = resolved.find((a) => a.id === g.coordinatorId) ?? null
    const members = resolved.filter((a) => a.id !== coordinator?.id)
    const waitingCount = resolved.filter((a) => a.status === 'paused-for-approval').length
    teams.push({
      group: g, coordinator, members,
      waiting: waitingCount > 0, waitingCount,
      lastAt: g.lastMessageAt ?? g.createdAt,
      state: teamRowState(resolved.map((a) => stateOfAgent(a, opts.states)))
    })
  }
  // prima le squadre con qualcuno che ti aspetta, poi per attività recente
  teams.sort((a, b) => Number(b.waiting) - Number(a.waiting) || b.lastAt - a.lastAt)

  // fase barra-ordine (BO1): il principale SCESO dai fissati è una riga come
  // le altre — sta fra i bot anche se fa parte di una squadra (sotto la
  // squadra resta il suo rigo di membro, come oggi); fissato, non ci sta
  const free = bots.filter((a) => (!inTeams.has(a.id) || a.id === main?.id) && live(a))
  const allBots: SidebarBot[] = free.map((agent) => {
    const state = stateOfAgent(agent, opts.states)
    return {
      id: agent.id,
      name: agent.name,
      agent,
      section: agent.section || null,
      childWaiting: waitingOnChildren.has(agent.id),
      state,
      waiting: waitingOnChildren.has(agent.id) || state === 'waiting',
      // M4: lavora adesso conta come attività ADESSO per l'ordine
      works: state === 'thinking' || state === 'speaking' || state === 'listening',
      lastAt: opts.lastSendAt?.[agent.id] ?? agent.createdAt
    }
  })

  // fase barra-ordine (BO0/BO1): i FISSATI, nell'ordine di sidebar.pins. Si
  // possono fissare le righe che stanno da sole nella barra: il principale,
  // i bot fuori squadra, le squadre. Un fissato NON compare anche nella sua
  // sezione; senza sidebar.pins vale il solo principale (la barra di oggi)
  const pinKeys = resolvePins(
    opts.pins,
    [...liveGroups.map((g) => groupKey(g.id)), ...allBots.map((b) => agentKey(b.agent.id))],
    main !== null ? agentKey(main.id) : null
  )
  const pinned = new Set(pinKeys)
  const pins: SidebarPinnedItem[] = pinKeys.flatMap((key): SidebarPinnedItem[] => {
    const team = teams.find((t) => groupKey(t.group.id) === key)
    if (team) return [{ kind: 'group' as const, key, team }]
    const bot = allBots.find((b) => agentKey(b.agent.id) === key)
    return bot ? [{ kind: 'agent' as const, key, bot }] : []
  })
  const shownTeams = teams.filter((t) => !pinned.has(groupKey(t.group.id)))
  const shownBots = allBots.filter((b) => !pinned.has(agentKey(b.agent.id)))

  const q = query.trim()
  const mainWaiting = main !== null && waitingOnChildren.has(main.id)
  const matchTeam = (t: SidebarTeam): boolean =>
    matchesQuery(t.group.name, q) ||
    (t.coordinator !== null && matchesQuery(t.coordinator.name, q)) ||
    t.members.some((m) => matchesQuery(m.name, q))
  if (!q) return { main, mainWaiting, pins, teams: shownTeams, bots: shownBots, removed }
  return {
    main,
    mainWaiting,
    // la ricerca filtra anche i Fissati; il principale resta (è il punto d'ingresso)
    pins: pins.filter((p) => (p.kind === 'agent' ? p.bot.agent.id === main?.id || matchesQuery(p.bot.agent.name, q) : matchTeam(p.team))),
    teams: shownTeams.filter(matchTeam),
    bots: shownBots.filter((b) => matchesQuery(b.agent.name, q)),
    removed
  }
}

// ---- fase barra-sobria (R1): la barra per molti progetti (tavola 6) ----

/**
 * Lo stato della riga, PRESO DALLA MASCOTTE (R2): le animazioni sono quelle
 * che la mascotte usa già in styles.css — qui solo il nome del segno.
 */
export type RowState = 'lavora' | 'aspetta-te' | 'finito' | 'fermo'

/** Quante righe si vedono di ogni sezione prima di «Mostra tutti (N)». */
export const SIDEBAR_ROW_LIMIT = 4

/** Quanti membri di una squadra aperta prima di «Altri N». */
export const TEAM_MEMBER_LIMIT = 2

/** lo stato della riga dallo stato della mascotte (childWaiting: AH2). */
export function rowStateOf(state: BotState, childWaiting = false): RowState {
  if (childWaiting || state === 'waiting') return 'aspetta-te'
  if (state === 'thinking' || state === 'speaking' || state === 'listening') return 'lavora'
  if (state === 'happy') return 'finito'
  return 'fermo'
}

/** lo stato aggregato della squadra: aspetta te > lavora > finito > fermo. */
export function teamRowState(states: BotState[]): RowState {
  if (states.some((s) => s === 'waiting')) return 'aspetta-te'
  if (states.some((s) => s === 'thinking' || s === 'speaking' || s === 'listening')) return 'lavora'
  if (states.some((s) => s === 'happy')) return 'finito'
  return 'fermo'
}

/** lo stato di un agente: dalla mappa risolta, o dal solo status come prima. */
function stateOfAgent(a: Agent, states?: Readonly<Record<string, BotState>>): BotState {
  const s = states?.[a.id]
  if (s) return s
  if (a.status === 'paused-for-approval') return 'waiting'
  if (a.status === 'thinking') return 'thinking'
  if (a.status === 'running') return 'listening'
  return 'idle'
}

/** Una riga che orderRows sa ordinare: stato, attività e — a parità — nome e id. */
export interface OrderRow {
  waiting: boolean
  works: boolean
  lastAt: number | null
  /** S3 (fase isolamento-suite): il nome, l'ultimo criterio — fisso a parità */
  name: string
  /** S3: l'id, se anche il nome è uguale */
  id: string
}

/**
 * L'ordine dentro ogni sezione: prima chi aspetta te, poi chi lavora adesso,
 * poi ultima attività.
 * M4 (fase beta12-correzioni): un bot in thinking/speaking/listening conta
 * come attività ADESSO — sta subito dopo chi aspetta te, sopra un bot fermo
 * più recente (nella cattura «Ricerche» che lavorava non compariva in cima).
 * S3 (fase isolamento-suite): a PARITÀ l'ordine è fisso — il nome, poi l'id.
 * Prima valeva l'ordine d'arrivo, che orderRows non sceglie e nessuno gli
 * garantisce: dipende da chi passa la lista (per i membri aggiunti uno alla
 * volta, a parità di joined_at, conta l'id — casuale). I nomi si confrontano
 * per codice Unicode, non per lingua: lo stesso su ogni Mac, qualunque sia la
 * lingua di sistema.
 */
export function orderRows<T extends OrderRow>(rows: T[]): T[] {
  return [...rows].sort(
    (a, b) =>
      Number(b.waiting) - Number(a.waiting) ||
      Number(b.works) - Number(a.works) ||
      (b.lastAt ?? -Infinity) - (a.lastAt ?? -Infinity) ||
      (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  )
}

/** Il taglio a SIDEBAR_ROW_LIMIT con «Mostra tutti (N)». */
export function cutRows<T>(rows: T[], expanded: boolean): { visible: T[]; hidden: number } {
  if (expanded || rows.length <= SIDEBAR_ROW_LIMIT) return { visible: rows, hidden: 0 }
  return { visible: rows.slice(0, SIDEBAR_ROW_LIMIT), hidden: rows.length - SIDEBAR_ROW_LIMIT }
}

/** I membri della squadra aperta: al massimo TEAM_MEMBER_LIMIT più «Altri N». */
export function memberCut<T>(rows: T[], expanded: boolean): { visible: T[]; hidden: number } {
  if (expanded || rows.length <= TEAM_MEMBER_LIMIT) return { visible: rows, hidden: 0 }
  return { visible: rows.slice(0, TEAM_MEMBER_LIMIT), hidden: rows.length - TEAM_MEMBER_LIMIT }
}

/** Le squadre che si aprono DA SOLE: solo quella attiva o quella che aspetta te. */
export function teamAutoOpens(team: Pick<SidebarTeam, 'waiting'> & { group: { id: number } }, activeGroupId: number | null): boolean {
  return team.waiting || team.group.id === activeGroupId
}

/**
 * Il tempo dell'ultima attività, corto come nella tavola: «adesso», «4m»,
 * «2h», «1g». at null (mai usato) → «mai».
 */
export function timeAgoShort(at: number | null, now: number): MessageDescriptor {
  if (at == null) return msg`mai`
  const s = Math.max(0, Math.floor((now - at) / 1000))
  if (s < 60) return msg`adesso`
  const m = Math.floor(s / 60)
  if (m < 60) return msg`${m}m`
  const h = Math.floor(m / 60)
  if (h < 24) return msg`${h}h`
  const g = Math.floor(h / 24)
  return msg`${g}g`
}

// ---- fase 16b (S2): la barra STRETTA — solo mascotte, in quest'ordine ----

/** Una voce della barra stretta: principale, squadra (grappolo) o bot. */
export interface CollapsedVoice {
  kind: 'main' | 'team' | 'bot'
  key: string
  name: string
  /** R2 (fase barra-sobria): lo stato della riga, preso dalla mascotte */
  status: RowState
  /** il contatore nero: i non letti del bot, i membri che aspettano per la squadra */
  counter: number
  /** fase barra-ordine (BO1): sta nei Fissati — nella barra stretta viene prima del separatore */
  pinned: boolean
}

/**
 * Le voci della barra stretta, nello stesso ordine della barra larga:
 * principale, squadre, bot singoli. Pura — è ciò che il rendering mostra
 * (mascotte + tooltip + contatore), testata senza DOM.
 * Fase barra-ordine (BO1): PRIMA i Fissati nell'ordine di `sidebar.pins`
 * (il principale, quando è fissato, è il primo di oggi), poi il resto com'era.
 */
export function collapsedVoices(model: SidebarModel): CollapsedVoice[] {
  const out: CollapsedVoice[] = []
  const mainId = model.main?.id ?? null
  for (const p of model.pins ?? []) {
    if (p.kind === 'agent') {
      out.push({
        kind: p.bot.agent.id === mainId ? 'main' : 'bot',
        key: p.bot.agent.id,
        name: p.bot.agent.name,
        status: rowStateOf(p.bot.state, p.bot.childWaiting),
        counter: p.bot.agent.unread,
        pinned: true
      })
    } else {
      out.push({
        kind: 'team',
        key: `g${p.team.group.id}`,
        name: p.team.group.name,
        status: p.team.state,
        counter: p.team.waitingCount,
        pinned: true
      })
    }
  }
  for (const t of model.teams) {
    out.push({
      kind: 'team',
      key: `g${t.group.id}`,
      name: t.group.name,
      status: t.state,
      counter: t.waitingCount,
      pinned: false
    })
  }
  // M4 (fase beta12-correzioni): i bot della rotaia nello STESSO ordine della
  // barra larga — chi aspetta te, poi chi lavora adesso, poi ultima attività
  for (const b of orderRows(model.bots)) {
    out.push({
      // il principale sceso fra i bot resta «la tua chat»
      kind: b.agent.id === mainId ? 'main' : 'bot',
      key: b.agent.id,
      name: b.agent.name,
      status: rowStateOf(b.state, b.childWaiting),
      counter: b.agent.unread,
      pinned: false
    })
  }
  return out
}

// ---- fase barra-ordine (BC3): il gruppo di attenzione nella fascia in alto ----

/** Quante voci di attenzione si mostrano prima del «+N». */
export const ATTENTION_LIMIT = 3

/** Solo gli stati che chiedono attenzione: mai 'finito', mai 'fermo'. */
export type AttentionState = 'aspetta-te' | 'lavora'

/** Una voce del gruppo di attenzione nella fascia in alto (BC3). */
export interface AttentionVoice {
  kind: 'main' | 'team' | 'bot'
  /** Chiave univoca (`a:<agentId>` o `g:<groupId>`), confrontata con `openId`. */
  key: string
  name: string
  status: AttentionState
  /** Bot (per main/bot) o squadra (per team), per avatar e click. */
  agent?: Agent
  team?: SidebarTeam
}

export interface AttentionGroup {
  visible: AttentionVoice[]
  /** Quante voci restano oltre ATTENTION_LIMIT (per «+N»). */
  more: number
  /** Totale delle voci che chiedono attenzione (esclusa la chat aperta). */
  total: number
}

/**
 * BC3 (fase barra-ordine): le voci (bot, squadre, anche fissati) che chiedono
 * attenzione ADESSO — prima `'aspetta-te'` e poi `'lavora'`, nell'ordine di
 * `orderRows` dentro ciascun gruppo, esclusa la chat aperta (`openId`, chiave
 * `a:<id>` o `g:<id>`). Niente `'finito'`, niente non letti. Al massimo
 * `ATTENTION_LIMIT` (3) voci visibili; il resto conta in `more`.
 */
export function attentionVoices(model: SidebarModel, openId: string | null = null): AttentionGroup {
  const mainId = model.main?.id ?? null
  const seen = new Set<string>()
  const rows: Array<OrderRow & { voice: AttentionVoice }> = []

  const pushBot = (b: SidebarBot): void => {
    const key = agentKey(b.agent.id)
    if (key === openId || seen.has(key)) return
    const status = rowStateOf(b.state, b.childWaiting)
    if (status !== 'aspetta-te' && status !== 'lavora') return
    seen.add(key)
    rows.push({
      id: key,
      name: b.name,
      waiting: status === 'aspetta-te',
      works: status === 'lavora',
      lastAt: b.lastAt,
      voice: {
        kind: b.agent.id === mainId ? 'main' : 'bot',
        key,
        name: b.agent.name,
        status,
        agent: b.agent
      }
    })
  }

  const pushTeam = (t: SidebarTeam): void => {
    const key = groupKey(t.group.id)
    if (key === openId || seen.has(key)) return
    const status = t.state
    if (status !== 'aspetta-te' && status !== 'lavora') return
    seen.add(key)
    rows.push({
      id: key,
      name: t.group.name,
      waiting: status === 'aspetta-te',
      works: status === 'lavora',
      lastAt: t.lastAt,
      voice: {
        kind: 'team',
        key,
        name: t.group.name,
        status,
        team: t
      }
    })
  }

  for (const p of model.pins ?? []) {
    if (p.kind === 'agent') pushBot(p.bot)
    else pushTeam(p.team)
  }
  for (const t of model.teams) pushTeam(t)
  for (const b of model.bots) pushBot(b)

  const ordered = orderRows(rows).map((r) => r.voice)
  return {
    visible: ordered.slice(0, ATTENTION_LIMIT),
    more: Math.max(0, ordered.length - ATTENTION_LIMIT),
    total: ordered.length
  }
}

// ---- fase barra-ordine (BO0): i Fissati e l'ordine delle sezioni ----
//
// Niente migrazione del database: l'ordine vive in due impostazioni del
// daemon (settings:get/set, come mainAgentId), lette dallo store del
// renderer. Qui tutto è PURO: ciò che si vede si calcola da ciò che è
// salvato, e i test lo provano senza DOM.

/** La chiave di un bot nelle impostazioni della barra: `a:<agentId>`. */
export function agentKey(id: string): string {
  return `a:${id}`
}

/** La chiave di una squadra: `g:<groupId>`. */
export function groupKey(id: number): string {
  return `g:${id}`
}

/** La chiave di una sezione dei bot: `bots` per i bot senza sezione, `s:<nome>` per quelle con nome. */
export function sectionKey(section: string): string {
  return section ? `s:${section}` : 'bots'
}

/** La sezione di una chiave: '' per «Bot», il nome per `s:<nome>`; null per tutto il resto («Team» compreso). */
export function sectionOfKey(key: string): string | null {
  if (key === 'bots') return ''
  return key.startsWith('s:') ? key.slice(2) : null
}

/**
 * I Fissati, nell'ordine in cui mostrarli (BO0/BO1).
 * - `saved` è `sidebar.pins` così com'è: ASSENTE (null, o un valore che non
 *   è un array) vale `[a:<principale>]` — la barra di tutti gli utenti di
 *   oggi; un array VUOTO scritto resta vuoto (il principale l'ha tolto
 *   l'utente);
 * - le chiavi di bot e squadre che non esistono più (archiviati, eliminati,
 *   o che non sono più righe loro) si IGNORANO in lettura: chi chiama
 *   riscrive l'array risolto, e così alla prossima scrittura cadono;
 * - un doppione conta una volta sola, la prima.
 */
export function resolvePins(saved: unknown, live: Iterable<string>, mainKey: string | null): string[] {
  if (!Array.isArray(saved)) return mainKey ? [mainKey] : []
  const valid = new Set(live)
  const out: string[] = []
  for (const k of saved) {
    if (typeof k === 'string' && valid.has(k) && !out.includes(k)) out.push(k)
  }
  return out
}

/**
 * L'ordine delle sezioni (BO0/BO2). `saved` è `sidebar.sectionOrder`;
 * `existing` le chiavi delle sezioni che ADESSO hanno un contenuto
 * (`teams`, `bots`, `s:<nome>`).
 * - l'ordine salvato vince, per le sezioni che ci sono;
 * - `teams` e `bots` assenti dall'ordine valgono come oggi: prima `teams`,
 *   poi `bots`;
 * - una sezione con nome che non sta nell'ordine va in FONDO, in ordine
 *   alfabetico — stabile, MAI per attività: qui l'attività non entra.
 * L'alfabeto è quello del codice Unicode (come orderRows): lo stesso su
 * ogni Mac, qualunque sia la lingua di sistema.
 */
export function resolveSectionOrder(saved: unknown, existing: Iterable<string>): string[] {
  const present = new Set(existing)
  const list = Array.isArray(saved) ? saved.filter((k): k is string => typeof k === 'string') : []
  const out: string[] = []
  for (const k of ['teams', 'bots']) if (present.has(k) && !list.includes(k)) out.push(k)
  for (const k of list) if (present.has(k) && !out.includes(k)) out.push(k)
  const nuove = [...present].filter((k) => k !== 'teams' && k !== 'bots' && !list.includes(k))
  nuove.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  return [...out, ...nuove]
}

/**
 * Lo spostamento in una lista, con «prima/dopo» (BO0): `key` esce dal suo
 * posto ed entra prima o dopo `target`. Ai bordi non cambia niente (il
 * primo non sale, l'ultimo non scende), e nemmeno se `key` o `target` non
 * ci sono o sono la stessa chiave. Non muta mai la lista ricevuta.
 */
export function moveKey<T>(list: readonly T[], key: T, side: 'before' | 'after', target: T): T[] {
  const from = list.indexOf(key)
  const to = list.indexOf(target)
  if (from < 0 || to < 0 || key === target) return [...list]
  const rest = list.filter((_, i) => i !== from)
  const at = rest.indexOf(target)
  rest.splice(side === 'before' ? at : at + 1, 0, key)
  return rest
}

/**
 * La chiave di una sezione che cambia nome (BO2): prende il posto della
 * vecchia. Se il nome nuovo ESISTEVA già le due sezioni si uniscono, e
 * nell'ordine vince il posto di quella che resta. Se la vecchia chiave non
 * stava nell'ordine non si scrive niente.
 */
export function renameSectionKey(order: readonly string[], from: string, to: string): string[] {
  const i = order.indexOf(from)
  if (i < 0 || from === to) return [...order]
  const at = order.indexOf(to) >= 0 ? order.indexOf(to) : i
  const out = order.filter((k) => k !== from && k !== to)
  const prima = order.slice(0, at).filter((k) => k === from || k === to).length
  out.splice(at - prima, 0, to)
  return out
}

/**
 * Le sezioni che la barra MOSTRA adesso, nell'ordine risolto (BO2): `teams`
 * e `bots` ci sono solo con il loro contenuto (come i loro titoli), le
 * sezioni con nome vengono dai bot. È ciò che la vista rende e ciò che lo
 * store riscrive quando l'utente sposta un'intestazione.
 */
export function visibleSectionOrder(model: SidebarModel, saved: unknown): string[] {
  const named = [...new Set(model.bots.map((b) => b.section).filter((s): s is string => !!s))]
  const existing: string[] = []
  if (model.teams.length > 0) existing.push('teams')
  if (model.bots.length > 0 || named.length > 0) existing.push('bots')
  for (const s of named) existing.push(sectionKey(s))
  return resolveSectionOrder(saved, existing)
}

/** Una riga che si trascina o su cui si rilascia: un bot (fissato o no) o una squadra. */
export type SidebarRowItem =
  | { kind: 'agent'; id: string; pinned: boolean; section: string | null }
  | { kind: 'group'; id: number; pinned: boolean }
/** Un'intestazione di sezione: `teams`, `bots` o `s:<nome>`. */
export type SidebarSectionItem = { kind: 'section'; key: string }
export type SidebarDropItem = SidebarRowItem | SidebarSectionItem
/** Il bersaglio di un rilascio: una riga, un'intestazione, o l'intestazione/l'area dei Fissati. */
export type SidebarDropTarget = SidebarDropItem | { kind: 'pins' }

/**
 * Ciò che un rilascio fa (BO3). `pins` è il NUOVO array di `sidebar.pins`;
 * `section` è la sezione (`''` = «Bot») a cui va il bot, oltre ai Fissati o
 * da solo; `order` il NUOVO `sidebar.sectionOrder`.
 */
export type SidebarDropEffect =
  | { type: 'pins'; pins: string[]; section?: { agentId: string; section: string } }
  | { type: 'section'; agentId: string; section: string }
  | { type: 'sections'; order: string[] }

/**
 * Decide cosa fa un rilascio nella barra (BO3) — PURA, sul modello di
 * resolveRosterDrop di Rakazo; `null` = il rilascio è RIFIUTATO (la vista
 * non mostra niente e il cursore è `not-allowed`). `state` porta gli array
 * RISOLTI di adesso (resolvePins, visibleSectionOrder).
 *
 *   riga FISSATA su riga fissata            → riordina i Fissati
 *   riga NON fissata sui Fissati             → la fissa in quella posizione
 *   riga FISSATA su una sezione o sua riga   → la toglie dai fissati; se è un
 *                                               bot lo porta in quella sezione
 *   BOT su un'altra sezione (o sua riga)     → la sua section
 *   bot sulla SUA sezione, squadra su una    → null (dentro una sezione
 *   sezione dei bot, tutto il resto             l'ordine resta automatico)
 *   INTESTAZIONE su intestazione             → riordina le sezioni
 */
export function resolveSidebarDrop(
  drop: { dragged: SidebarDropItem; target: SidebarDropTarget; side: 'before' | 'after' },
  state: { pins: readonly string[]; sectionOrder: readonly string[] }
): SidebarDropEffect | null {
  const { dragged: d, target: t, side } = drop
  const rowKey = (r: SidebarRowItem): string => (r.kind === 'agent' ? agentKey(r.id) : groupKey(r.id))
  if (d.kind === 'section') {
    if (t.kind !== 'section' || t.key === d.key) return null
    return { type: 'sections', order: moveKey(state.sectionOrder, d.key, side, t.key) }
  }
  const dKey = rowKey(d)
  if (t.kind === 'pins') {
    // l'area dei Fissati, senza una posizione: si fissa in fondo (chi è già fissato non si muove)
    return d.pinned ? null : { type: 'pins', pins: [...state.pins, dKey] }
  }
  // il bersaglio è una riga o un'intestazione: una riga su se stessa non fa niente
  if (t.kind !== 'section' && rowKey(t) === dKey) return null
  // ...e una riga FISSATA è un bersaglio dei Fissati
  if (t.kind !== 'section' && t.pinned) {
    if (d.pinned) return { type: 'pins', pins: moveKey(state.pins, dKey, side, rowKey(t)) }
    return { type: 'pins', pins: moveKey([...state.pins, dKey], dKey, side, rowKey(t)) }
  }
  // qui il bersaglio è una sezione (la sua intestazione) o una riga non fissata di una sezione
  // il bersaglio è una sezione (la sua intestazione) o una riga non fissata di una sezione
  const tSection = t.kind === 'section' ? t.key : t.kind === 'group' ? 'teams' : sectionKey(t.section ?? '')
  if (d.pinned) {
    const pins = state.pins.filter((k) => k !== dKey)
    if (d.kind === 'group') return tSection === 'teams' ? { type: 'pins', pins } : null
    if (tSection === 'teams') return null
    const section = sectionOfKey(tSection)
    if (section === null) return null
    // la sezione si scrive solo se cambia (sulla SUA sezione: toglie soltanto)
    return { type: 'pins', pins, ...((d.section ?? '') !== section ? { section: { agentId: d.id, section } } : {}) }
  }
  if (d.kind === 'group') return null
  if (tSection === 'teams') return null
  const section = sectionOfKey(tSection)
  if (section === null || (d.section ?? '') === section) return null
  return { type: 'section', agentId: d.id, section }
}

/** Chiave unica di un bersaglio del trascinamento nella barra (BO3). */
export function dropTargetId(target: SidebarDropTarget): string {
  if (target.kind === 'pins') return 'pins'
  if (target.kind === 'section') return `sec:${target.key}`
  return target.kind === 'agent' ? agentKey(target.id) : groupKey(target.id)
}

/** Lo stato visivo del bersaglio durante un trascinamento (BO3). */
export interface SidebarDropVisual {
  /** 'before' | 'after' = linea di inserimento (2 px, bg-primary) prima o dopo l'elemento */
  line: 'before' | 'after' | null
  /** sfondo attenuato sull'intestazione bersaglio (sezione o Fissati) */
  head: boolean
  /** bersaglio rifiutato: niente linea né sfondo, cursore not-allowed */
  denied: boolean
}

const NO_DROP_VISUAL: SidebarDropVisual = { line: null, head: false, denied: false }

/**
 * Cosa disegna la barra su un elemento (riga, intestazione di sezione o
 * intestazione Fissati) mentre un altro è trascinato (BO3). PURA:
 * - riordino sezioni o posizione fra i Fissati → linea 2 px prima/dopo;
 * - spostamento in una sezione (anche passando su una sua riga) o sui Fissati
 *   senza posizione → sfondo attenuato sull'intestazione bersaglio;
 * - rilascio rifiutato su un elemento diverso da quello trascinato →
 *   niente linea né sfondo, `denied: true` (cursore not-allowed).
 */
export function sidebarDropVisual(
  elem: SidebarDropTarget,
  drag: { dragged: SidebarDropItem; target: SidebarDropTarget; side: 'before' | 'after'; effect: SidebarDropEffect | null } | null
): SidebarDropVisual {
  if (!drag) return NO_DROP_VISUAL
  const elemId = dropTargetId(elem)
  const targetId = dropTargetId(drag.target)
  const draggedId = dropTargetId(drag.dragged)
  if (drag.effect === null) {
    return elemId === targetId && elemId !== draggedId
      ? { line: null, head: false, denied: true }
      : NO_DROP_VISUAL
  }
  const hasLine =
    drag.effect.type === 'sections' ||
    (drag.effect.type === 'pins' && drag.target.kind !== 'pins' && drag.target.kind !== 'section' && drag.target.pinned)
  if (hasLine) {
    return elemId === targetId
      ? { line: drag.side, head: false, denied: false }
      : NO_DROP_VISUAL
  }
  if (drag.target.kind === 'pins') {
    return elem.kind === 'pins' ? { line: null, head: true, denied: false } : NO_DROP_VISUAL
  }
  const headKey = drag.target.kind === 'section'
    ? drag.target.key
    : drag.target.kind === 'group'
    ? 'teams'
    : sectionKey(drag.target.section ?? '')
  return elem.kind === 'section' && elem.key === headKey
    ? { line: null, head: true, denied: false }
    : NO_DROP_VISUAL
}

/**
 * Fase barra-sobria (R1): una squadra della barra è CHIUSA di default — si
 * apre da sola SOLO la squadra attiva o quella che aspetta te (auto, da
 * teamAutoOpens). L'utente comanda col suo stato salvato in localStorage
 * ('1' = aperta, '0' = chiusa); senza scelta conta l'auto. Prima (fase 16b
 * correzioni P3) erano aperte di default e si ricordava solo la chiusura.
 */
export function teamOpenState(saved: string | null, auto: boolean): boolean {
  if (saved === '1') return true
  if (saved === '0') return false
  return auto
}

/**
 * B3 (fase beta.4): l'anteprima della barra è TESTO SEMPLICE — niente **, _,
 * #, backtick o link markdown (l'anteprima mostrava «Fatto! Ho creato il bot
 * **"No…»). I link diventano il loro testo. PURO.
 */
export function plainPreview(text: string): string {
  return text
    // [testo](url) → testo
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    // **grassetto** e __grassetto__
    .replace(/(\*\*|__)(?=\S)([\s\S]+?)(?<=\S)\1/g, '$2')
    // *corsivo* e _corsivo_ (non dentro le parole: snake_case resta suo)
    .replace(/(^|[^\w*_])[*_](?=\S)([^*_\n]+?)(?<=\S)[*_](?!\w)/g, '$1$2')
    // `codice` e ```codice```
    .replace(/`{1,3}([^`\n]*)`{1,3}/g, '$1')
    // i titoli #
    .replace(/^#{1,6}[ \t]+/gm, '')
    .trim()
}

/**
 * L'anteprima dell'ultimo messaggio visibile di un transcript: i send-message
 * (non trattenuti), i widget con la loro domanda, le bozze col destinatario e
 * i messaggi dell'utente (con "Tu:"). '' se non c'è niente di visibile.
 * M2 (fase 0.3.1001): una entry utente CON un qualsiasi initiator è un avvio
 * automatico (routine, rientro, risvegli) — non è "Tu:" e non si anteprime.
 * B3 (fase beta.4): nemmeno la risposta a una domanda (respondedTo) si
 * anteprime — vive nella riga della card; e i testi sono SEMPLICI.
 */
export function previewOf(entries: TranscriptEntry[]): SidebarPreview {
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i]!
    if (e.kind === 'send-message') {
      const meta = (e.meta ?? {}) as { held?: boolean; message?: { type?: string; prompt?: string; to?: string } }
      if (meta.held) continue
      if (meta.message?.type === 'widget') return plainPreview(meta.message.prompt ?? '')
      if (meta.message?.type === 'draft') return msg`Bozza per ${meta.message.to ?? '?'}`
      if (meta.message?.type === 'text') return plainPreview(e.content)
      continue
    }
    if (e.kind === 'message' && e.role === 'user') {
      const meta = (e.meta ?? {}) as { initiator?: string; respondedTo?: number }
      if (meta.initiator !== undefined && meta.initiator !== '') continue
      // B3: la risposta a una domanda sta già nella riga della card
      if (meta.respondedTo !== undefined) continue
      return msg`Tu: ${plainPreview(e.content)}`
    }
  }
  return ''
}
