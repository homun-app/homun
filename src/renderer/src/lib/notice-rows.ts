// RV4 (fase beta.2), punto 3: la stessa notice consecutiva senza altro in
// mezzo si mostra UNA volta (con un contatore discreto «×N»). Il caso vero:
// senza modello, OGNI invio scrive una notice «Configura prima un provider e
// un modello…» e il messaggio utente NON entra nel transcript — due invii
// di fila appaiono come la stessa notice raddoppiata. PURA sulle entry del
// transcript (testata in __tests__/notice-rows.test.ts): l'IDENTITÀ di una
// notice è il suo meta.ui (id + valori) — la stessa notice scritta in due
// lingue diverse resta LA STESSA — e per le entry vecchie senza meta.ui
// vale il content.
import type { TranscriptEntry } from '../../../shared/types'
import { filterServedQueueNotices } from './chat-rows'
import { isAutomaticOpening } from './opening-rows'

/** Una riga da mostrare: l'entry e quante volte si è ripetuta di fila. */
export interface NoticeGroup<T extends TranscriptEntry = TranscriptEntry> {
  entry: T
  repeat: number
  /**
   * B2 (fase b20-bug): l'apertura automatica che ha preceduto il gruppo — la
   * vista la rende PRIMA dell'avviso (una riga sola per tutti i turni).
   */
  lead?: T
}

/** La chiave d'identità di una notice (meta.ui intero, o il content delle vecchie). */
function noticeKey(e: TranscriptEntry): string {
  const ui = (e.meta as { ui?: unknown } | null)?.ui
  if (ui && typeof ui === 'object' && typeof (ui as { id?: unknown }).id === 'string') {
    return JSON.stringify(ui)
  }
  return `\u0000${e.content}`
}

/**
 * B2 (fase b20-bug): raggruppa le notice identiche CONSECUTIVE e anche
 * quelle che tornano uguali dopo OGNI apertura automatica (il caso visto
 * dall'utente: «Avvio automatico» + «risposta vuota», quattro volte di fila).
 * Le aperture in mezzo si raccolgono nel gruppo (una riga sola, `lead`, resa
 * prima dell'avviso) e `repeat` conta gli avvisi. Tutto il resto passa tale
 * e quale (repeat 1): una entry diversa in mezzo — la bolla o la risposta di
 * un bot, un avviso con un altro motivo — spezza il gruppo.
 */
export function groupRepeatedNotices<T extends TranscriptEntry>(entries: readonly T[]): NoticeGroup<T>[] {
  const out: NoticeGroup<T>[] = []
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]!
    const last = out[out.length - 1]
    if (e.kind === 'notice' && last && last.entry.kind === 'notice' && noticeKey(last.entry) === noticeKey(e)) {
      last.repeat++
      continue
    }
    if (e.kind === 'message' && last && last.entry.kind === 'notice' && isAutomaticOpening(e)) {
      // le aperture automatiche di fila, poi ciò che le segue
      let j = i
      while (j < entries.length && entries[j]!.kind === 'message' && isAutomaticOpening(entries[j]!)) j++
      const next = entries[j]
      if (next && next.kind === 'notice' && noticeKey(next) === noticeKey(last.entry)) {
        // l'avviso è LO STESSO: la riga che precedeva il primo avviso, se è
        // un'apertura automatica, diventa la riga unica del gruppo
        if (last.lead === undefined) {
          const before = out[out.length - 2]
          if (before && before.entry.kind === 'message' && isAutomaticOpening(before.entry)) {
            last.lead = before.entry
            out.splice(out.length - 2, 1)
          }
        }
        last.repeat++
        // each failed turn goes on from its own place: the button belongs to the latest
        if (typeof next.meta?.retryFrom === 'number') last.entry = next
        i = j
        continue
      }
    }
    out.push({ entry: e, repeat: 1 })
  }
  return out
}

// ---- CE1 + CE2 (fase chat-eventi): righe di sistema consecutive in una riga sola ----

/** Quante righe al massimo mostra il gruppo aperto mentre il bot lavora (CE1). */
export const LIVE_SYSTEM_GROUP_LIMIT = 6

/** Le categorie con cui l'intestazione racconta cosa c'è dentro il gruppo (CE1). */
export type SystemEventCategory =
  | 'automaticOpening'
  | 'modelError'
  | 'modelFallback'
  | 'queued'
  | 'discarded'
  | 'event'
  | 'notice'

/** Un conteggio per tipo nell'intestazione del gruppo. */
export interface SystemEventCount {
  kind: SystemEventCategory
  count: number
}

/** Una riga elementare (con eventuale conteggio di ripetizioni consecutive). */
export interface SystemRowItem<T extends TranscriptEntry = TranscriptEntry> {
  entry: T
  repeat: number
}

/** Ciò che la colonna della chat rende, nell'ordine: una riga singola o un gruppo richiudibile. */
export type ChatTimelineItem<T extends TranscriptEntry = TranscriptEntry> =
  | { kind: 'row'; entry: T; repeat: number }
  | {
      kind: 'system-group'
      /** Chiave stabile del gruppo (id della prima entry del gruppo). */
      key: number
      /** Tutte le righe del gruppo (già deduplicate con repeat). */
      rows: SystemRowItem<T>[]
      /** Le righe visibili quando il gruppo è aperto nel modo corrente (se live: al massimo le ultime 6). */
      visibleRows: SystemRowItem<T>[]
      /** Quante righe precedono `visibleRows` quando il gruppo è live (0 altrimenti). */
      hiddenBefore: number
      /** I conteggi per tipo (ordinati per conteggio decrescente, a parità per prima comparsa). */
      summary: SystemEventCount[]
      /** I primi al massimo 2 tipi mostrati nell'intestazione. */
      headerCounts: SystemEventCount[]
      /** True se esistono altri tipi oltre i 2 dell'intestazione (mostra «· …»). */
      hasMoreTypes: boolean
      /** True se il gruppo è l'ultima cosa della chat mentre il bot sta lavorando. */
      live: boolean
    }

export interface GroupChatRowsOpts {
  /** Full transcript before hidden user openings are filtered out. */
  transcript?: readonly TranscriptEntry[]
  /** True mentre il bot sta lavorando e non ha ancora iniziato la risposta in diretta. */
  working?: boolean
  /** True quando «passaggi di debug» è attivo (Impostazioni › Generali): rimette visibili gli avvisi di coda serviti (CE4). */
  debugSteps?: boolean
}

/** L'id del catalogo UI (meta.ui.id) di una entry, se presente. */
export function noticeUiId(entry: Pick<TranscriptEntry, 'meta'>): string | undefined {
  const id = (entry.meta as { ui?: { id?: unknown } } | null)?.ui?.id
  return typeof id === 'string' ? id : undefined
}

/**
 * CE5 (fase chat-eventi): il motivo tecnico grezzo di una notice del modello
 * (l'errore del provider o la scadenza in inglese di stream-deadline), letto
 * dai valori già salvati in `meta.ui.values` così vale anche per le entry
 * vecchie nel DB. Va solo nei «Dettagli tecnici» chiusi, mai nella frase.
 */
export function noticeTechDetailOf(entry: Pick<TranscriptEntry, 'meta'>): string | null {
  const ui = (entry.meta as { ui?: { id?: unknown; values?: Record<string, unknown> } } | null)?.ui
  if (!ui || typeof ui.id !== 'string' || !ui.values || typeof ui.values !== 'object') return null
  let raw: unknown
  if (ui.id === 'notice.modelError') raw = ui.values.message
  else if (
    ui.id === 'notice.modelNotResponding' ||
    ui.id === 'notice.modelFallback' ||
    ui.id === 'notice.modelFallbackRoute'
  ) {
    raw = ui.values.why
  } else {
    return null
  }
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  return trimmed.length > 0 ? trimmed : null
}

const ACTIONABLE_NOTICE_IDS = new Set([
  'notice.memoryQuarantined',
  'notice.needModel',
  'notice.computerAccessibility',
  'notice.modelError',
  'notice.modelNotResponding',
  'notice.configureProviderFirst'
])

/**
 * CE2: True se l'entry è una notice con un bottone d'azione che risolve il
 * problema (Scegli un modello, Apri Accessibilità, Apri Memoria, Riprova).
 * La stessa regola decide cosa resta fuori dal gruppo quando il bot non ha
 * più risposto dopo l'errore.
 */
export function noticeHasAction(entry: Pick<TranscriptEntry, 'kind' | 'meta'>): boolean {
  if (entry.kind !== 'notice') return false
  const uiId = noticeUiId(entry)
  if (uiId && ACTIONABLE_NOTICE_IDS.has(uiId)) return true
  if (uiId === 'notice.modelEmpty') {
    const retry = (entry.meta as { retry?: unknown } | null)?.retry
    return typeof retry === 'object' && retry !== null
  }
  return false
}

/**
 * CE1: True se la entry visibile in chat è una riga di sistema (notice di ogni
 * severità, apertura automatica, evento senza azione). I messaggi dell'utente o
 * del bot, le card di decisione, «Routine creata… Attiva», «Ho pubblicato il
 * riepilogo…» e le righe di approvazione/decisione presa sono contenuti.
 */
export function isSystemChatRow(entry: Pick<TranscriptEntry, 'kind' | 'role' | 'meta'>): boolean {
  if (entry.kind === 'notice') return entry.meta?.queueFailed !== true
  if (entry.kind === 'message') return isAutomaticOpening(entry)
  if (entry.kind === 'event') {
    if (entry.meta?.summaryMessageId !== undefined && typeof entry.meta?.groupId === 'number') return false
    if (entry.meta?.automation && (entry.meta.automation as { action?: unknown }).action === 'create') return false
    return true
  }
  return false
}

const MODEL_ERROR_IDS = new Set([
  'notice.outputLimit',
  'notice.modelError',
  'notice.modelNotResponding',
  'notice.modelEmpty',
  'notice.configureProviderFirst',
  'notice.needModel'
])
const MODEL_FALLBACK_IDS = new Set([
  'notice.modelFallback',
  'notice.modelFallbackRoute',
  'notice.modelRouteCooled',
  'notice.ownModelUnavailable',
  'notice.routineModelUnavailable'
])
const DISCARDED_IDS = new Set(['notice.agentBusyDiscard', 'notice.queueFull'])

/** La categoria di una riga di sistema per i conteggi nell'intestazione del gruppo. */
export function systemEventCategoryOf(entry: Pick<TranscriptEntry, 'kind' | 'role' | 'meta'>): SystemEventCategory {
  if (entry.kind === 'message' && isAutomaticOpening(entry)) return 'automaticOpening'
  if (entry.kind === 'event') return 'event'
  const uiId = noticeUiId(entry)
  if (uiId === 'notice.agentBusyQueued') return 'queued'
  if (uiId && MODEL_ERROR_IDS.has(uiId)) return 'modelError'
  if (uiId && MODEL_FALLBACK_IDS.has(uiId)) return 'modelFallback'
  if (uiId && DISCARDED_IDS.has(uiId)) return 'discarded'
  return 'notice'
}

interface CollapsedUnit<T extends TranscriptEntry> {
  entry: T
  repeat: number
  lead?: T
  /** Quante aperture automatiche hanno formato questo gruppo (lead + quelle assorbite fra due notice uguali). */
  leadCount: number
}

function collapseSystemRun<T extends TranscriptEntry>(run: readonly T[]): CollapsedUnit<T>[] {
  const units: CollapsedUnit<T>[] = []
  for (let i = 0; i < run.length; i++) {
    const e = run[i]!
    const last = units[units.length - 1]
    if (e.kind === 'notice' && last && last.entry.kind === 'notice' && noticeKey(last.entry) === noticeKey(e)) {
      last.repeat++
      continue
    }
    if (e.kind === 'message' && last && last.entry.kind === 'notice' && isAutomaticOpening(e)) {
      let j = i
      while (j < run.length && run[j]!.kind === 'message' && isAutomaticOpening(run[j]!)) j++
      const next = run[j]
      if (next && next.kind === 'notice' && noticeKey(next) === noticeKey(last.entry)) {
        const skippedOpenings = j - i
        if (last.lead === undefined) {
          const before = units[units.length - 2]
          if (before && before.entry.kind === 'message' && isAutomaticOpening(before.entry)) {
            last.lead = before.entry
            last.leadCount = 1 + skippedOpenings
            units.splice(units.length - 2, 1)
          } else {
            last.leadCount += skippedOpenings
          }
        } else {
          last.leadCount += skippedOpenings
        }
        last.repeat++
        // each failed turn goes on from its own place: the button belongs to the latest
        if (typeof next.meta?.retryFrom === 'number') last.entry = next
        i = j
        continue
      }
    }
    units.push({ entry: e, repeat: 1, leadCount: 0 })
  }
  return units
}

interface ExpandedRow<T extends TranscriptEntry> {
  entry: T
  repeat: number
  /** Conteggi originali che questa riga rappresenta nell'intestazione del gruppo. */
  counts: SystemEventCount[]
}

function summarizeRows<T extends TranscriptEntry>(rows: readonly ExpandedRow<T>[]): SystemEventCount[] {
  const totals = new Map<SystemEventCategory, { count: number; order: number }>()
  let order = 0
  for (const r of rows) {
    for (const c of r.counts) {
      const existing = totals.get(c.kind)
      if (existing) existing.count += c.count
      else totals.set(c.kind, { count: c.count, order: order++ })
    }
  }
  return [...totals.entries()]
    .sort((a, b) => b[1].count - a[1].count || a[1].order - b[1].order)
    .map(([kind, { count }]) => ({ kind, count }))
}

/**
 * CE1 + CE2: raccoglie le righe di sistema consecutive fra due contenuti in un
 * gruppo richiudibile (una riga sola resta com'è, senza intestazione). Se
 * l'ultima riga di un gruppo in fondo alla chat (senza contenuto dopo e col bot
 * fermo) è una notice con un'azione, resta fuori dal gruppo, sotto, da sola.
 * Mentre il bot lavora (`working: true`), l'eventuale gruppo in fondo è `live`
 * e mostra al massimo le ultime 6 righe (`hiddenBefore` conta quelle prima).
 */
export function groupChatRows<T extends TranscriptEntry>(
  entries: readonly T[],
  opts: GroupChatRowsOpts = {}
): ChatTimelineItem<T>[] {
  const working = opts.working === true
  // CE4: gli avvisi della coda seguiti da una risposta del bot spariscono (salvo debugSteps)
  const visible = filterServedQueueNotices(entries, { debugSteps: opts.debugSteps === true }, opts.transcript)
  const out: ChatTimelineItem<T>[] = []
  let i = 0
  while (i < visible.length) {
    const e = visible[i]!
    if (!isSystemChatRow(e)) {
      out.push({ kind: 'row', entry: e, repeat: 1 })
      i++
      continue
    }
    let j = i
    while (j < visible.length && isSystemChatRow(visible[j]!)) j++
    const rawRun = visible.slice(i, j)
    const isTrailing = j === visible.length
    i = j

    const units = collapseSystemRun(rawRun)
    const expanded: ExpandedRow<T>[] = []
    for (const u of units) {
      if (u.lead) {
        expanded.push({
          entry: u.lead,
          repeat: 1,
          counts: [{ kind: systemEventCategoryOf(u.lead), count: u.leadCount }]
        })
        expanded.push({
          entry: u.entry,
          repeat: u.repeat,
          counts: [{ kind: systemEventCategoryOf(u.entry), count: u.repeat }]
        })
      } else {
        const counts: SystemEventCount[] = [{ kind: systemEventCategoryOf(u.entry), count: u.repeat }]
        if (u.leadCount > 0) counts.unshift({ kind: 'automaticOpening', count: u.leadCount })
        expanded.push({ entry: u.entry, repeat: u.repeat, counts })
      }
    }

    // A cut-off reply also needs a visible explanation, without a retry button.
    let trailingNotice: SystemRowItem<T> | null = null
    const tail = expanded.at(-1)?.entry
    if (isTrailing && !working && tail && (noticeHasAction(tail) || noticeUiId(tail) === 'notice.outputLimit')) {
      const last = expanded.pop()!
      trailingNotice = { entry: last.entry, repeat: last.repeat }
    }

    if (expanded.length === 1) {
      out.push({ kind: 'row', entry: expanded[0]!.entry, repeat: expanded[0]!.repeat })
    } else if (expanded.length > 1) {
      const summary = summarizeRows(expanded)
      // Keep the latest queue outcome visible even after repeated older errors.
      // Full counts and the order of the expanded rows stay unchanged.
      const last = expanded[expanded.length - 1]!.counts.at(-1)?.kind
      const priority = isTrailing && !trailingNotice && (last === 'queued' || last === 'discarded')
        ? summary.find(c => c.kind === last) : undefined
      const headerCounts = priority ? [priority, ...summary.filter(c => c !== priority)] : summary
      const rows = expanded.map(({ entry, repeat }) => ({ entry, repeat }))
      const live = isTrailing && working && trailingNotice === null
      const hiddenBefore = live ? Math.max(0, rows.length - LIVE_SYSTEM_GROUP_LIMIT) : 0
      const visibleRows = hiddenBefore > 0 ? rows.slice(-LIVE_SYSTEM_GROUP_LIMIT) : rows
      out.push({
        kind: 'system-group',
        key: rows[0]!.entry.id,
        rows,
        visibleRows,
        hiddenBefore,
        summary,
        headerCounts: headerCounts.slice(0, 2),
        hasMoreTypes: summary.length > 2,
        live
      })
    }

    if (trailingNotice !== null) {
      out.push({ kind: 'row', entry: trailingNotice.entry, repeat: trailingNotice.repeat })
    }
  }
  return out
}
