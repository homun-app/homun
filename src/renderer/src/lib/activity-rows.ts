// Fase 16c (C5): le righe dell'Attività globale come FUNZIONE PURA: task di
// tutti i bot, esecuzioni delle routine e i bot che aspettano te.
// Approved mockups (27 December 2026): the groups of the page — «Aspetta te»,
// «In corso», then by day — and what a row says: the outcome sentence, the
// time on its right, the facts of the column (start, duration). Only what
// GlobalActivityData already carries: no cost, no steps (the engine has none).
import { msg } from '@lingui/core/macro'
import type { MessageDescriptor } from '@lingui/core'
import { taskTitle } from './task-list'
import { activityDayGroups } from './activity-row'
import { formatDate, formatTime } from './i18n'
import type { GlobalActivityData, ActivityFailReason } from '../../../shared/types'

/** I filtri a segmenti della vista Attività. */
export type ActivityFilter = 'all' | 'mine' | 'routines' | 'failed'

/** La riga resa dalla vista. */
export interface ActivityRow {
  key: string
  /** task | routine | attesa */
  kind: 'task' | 'routine' | 'waiting'
  agentId: string
  title: string
  /** lo stato della riga, già deciso (il colore lo sceglie la vista) */
  status: 'running' | 'waiting' | 'done' | 'failed' | 'cancelled' | 'input_requested'
  /** task: quando è stato toccato l'ultima volta; routine: quando è finita (o è iniziata se in corso) */
  at: number
  /** when it began (the task's creation, the routine's start); 0 when unknown */
  startedAt: number
  /** the whole summary of a finished task: the column reads it, the search looks in it */
  summary: string | null
  /** il CODICE del motivo del fallimento (null = niente) */
  reason: ActivityFailReason | null
  /** l'id del task (per aprirlo nella vista di oggi); le routine non ce l'hanno */
  taskId: number | null
  /** le routine (e i task automatici) dicono «Routine» nell'esito */
  routine: boolean
}

export type Translate = (m: MessageDescriptor) => string

/**
 * PURA: task + routine + attese in righe ordinate e filtrate.
 * L'ordine: le attese in CIMA, poi chi lavora, poi tutto il resto per data
 * (la più recente prima). I filtri: 'mine' = i task nati da te (automatic = 0);
 * 'routines' = le esecuzioni delle routine; 'failed' = task e routine non
 * riuscite. La ricerca cerca nel titolo e nel summary.
 */
export function activityRows(data: GlobalActivityData, filter: ActivityFilter, query: string): ActivityRow[] {
  const q = query.trim().toLowerCase()
  const rows: ActivityRow[] = []

  for (const t of data.tasks) {
    const status: ActivityRow['status'] =
      t.status === 'working' ? 'running'
        : t.status === 'needs_input' ? 'waiting'
          : t.status === 'done' ? 'done'
            : t.status === 'failed' ? 'failed'
              : 'cancelled'
    rows.push({
      key: `task:${t.id}`,
      kind: 'task',
      agentId: t.agentId,
      title: taskTitle(t, data.tasks),
      status,
      at: t.updatedAt,
      startedAt: t.createdAt,
      summary: t.summary,
      reason: null,
      taskId: t.id,
      routine: t.automatic === 1
    })
  }
  for (const r of data.runs) {
    const status: ActivityRow['status'] =
      r.endedAt === null ? 'running' : r.outcome === 'ok' ? 'done' : r.outcome
    rows.push({
      key: `run:${r.id}`,
      kind: 'routine',
      agentId: r.agentId,
      title: r.title,
      status,
      at: r.endedAt ?? r.startedAt,
      startedAt: r.startedAt,
      summary: null,
      reason: status === 'failed' ? r.reason : null,
      taskId: null,
      routine: true
    })
  }
  for (const agentId of data.waiting) {
    rows.push({
      key: `waiting:${agentId}`,
      kind: 'waiting',
      agentId,
      title: '',
      status: 'waiting',
      // l'attesa è ADESSO: in cima al suo gruppo d'ordine
      at: Number.MAX_SAFE_INTEGER,
      startedAt: 0,
      summary: null,
      reason: null,
      taskId: null,
      routine: false
    })
  }

  return rows
    .filter((row) => {
      if (q && !`${row.title} ${row.summary ?? ''}`.toLowerCase().includes(q)) return false
      if (filter === 'mine') return row.kind === 'task' && row.routine === false
      if (filter === 'routines') return row.routine
      if (filter === 'failed') return row.status === 'failed'
      return true
    })
    .sort((a, b) => rankOf(a) - rankOf(b) || b.at - a.at)
}

/** Le attese contano di più, poi chi lavora; il resto per data. */
function rankOf(r: ActivityRow): number {
  if (r.status === 'waiting') return 0
  if (r.status === 'running') return 1
  return 2
}

export interface ActivityGroup {
  key: string
  /** «Aspetta te», «In corso», «Oggi», «Ieri», or the date */
  label: MessageDescriptor | string
  items: ActivityRow[]
}

/**
 * PURA: i gruppi della pagina — «Aspetta te», «In corso», poi ciò che è finito
 * per giorno («Oggi», «Ieri», la data: le etichette della Libreria del
 * pannello). I gruppi vuoti non ci sono; il titolo non porta il conteggio.
 */
export function activityGroups(rows: readonly ActivityRow[], now: number = Date.now()): ActivityGroup[] {
  const head: ActivityGroup[] = []
  const waiting = rows.filter((r) => r.status === 'waiting')
  if (waiting.length > 0) head.push({ key: 'waiting', label: msg`Aspetta te`, items: waiting })
  const running = rows.filter((r) => r.status === 'running')
  if (running.length > 0) head.push({ key: 'running', label: msg`In corso`, items: running })
  const over = rows.filter((r) => r.status !== 'waiting' && r.status !== 'running')
  const days = activityDayGroups(over.map((r) => ({ row: r, startedAt: r.at })), now)
  return [...head, ...days.map((g) => ({ key: g.key, label: g.label, items: g.items.map((i) => i.row) }))]
}

/** Il motivo di un fallimento in parole (mai il testo grezzo del provider). */
const REASON_LABELS: Record<ActivityFailReason, MessageDescriptor> = {
  credit: msg`modello senza credito`,
  'not-responding': msg`il modello non risponde`,
  'rate-limit': msg`limite d'uso`,
  cancelled: msg`annullato`,
  unverified: msg`esito da verificare`,
  other: msg`per un motivo sconosciuto`
}

export type ActivityTone = 'muted' | 'waiting' | 'destructive'
export interface ActivityOutcome {
  text: string
  tone: ActivityTone
}

/**
 * PURA: la frase sotto il titolo, l'esito in parole. Red when it failed, in
 * the waiting colour when it waits for you. A duration is said only when both
 * ends are in the data; the cost is never said (the engine has none).
 */
export function activityOutcome(row: ActivityRow, t: Translate, now: number = Date.now()): ActivityOutcome {
  switch (row.status) {
    case 'waiting':
      return { text: t(msg`Ha bisogno di te`), tone: 'waiting' }
    case 'input_requested':
      return { text: t(msg`Ha chiesto il tuo intervento`), tone: 'muted' }
    case 'running':
      return { text: t(row.routine ? msg`Routine al lavoro` : msg`Al lavoro`), tone: 'muted' }
    case 'cancelled':
      return { text: t(msg`Annullato`), tone: 'muted' }
    case 'failed': {
      if (row.reason === 'unverified') return { text: t(msg`Esito da verificare`), tone: 'destructive' }
      const reason = row.reason ?? 'other'
      if (reason === 'other') return { text: t(msg`Non riuscito`), tone: 'destructive' }
      return { text: t(msg`Non riuscito: ${t(REASON_LABELS[reason])}`), tone: 'destructive' }
    }
    case 'done': {
      if (row.routine) return { text: t(msg`Routine, completata`), tone: 'muted' }
      const dur = durationWords(activityDurationMs(row), t)
      return { text: dur === null ? t(msg`Completato`) : t(msg`Completato in ${dur}`), tone: 'muted' }
    }
  }
}

/** How long a job took, when both ends are known: a routine from its start to its end, a task from its creation to its last touch. Null while it runs or waits. */
export function activityDurationMs(row: ActivityRow): number | null {
  if (row.status === 'running' || row.status === 'waiting') return null
  if (row.startedAt <= 0 || row.at <= row.startedAt || row.at === Number.MAX_SAFE_INTEGER) return null
  return row.at - row.startedAt
}

const MINUTO = 60_000
const ORA = 3_600_000

/** A duration in words; under a minute (or unknown) it is not worth saying (null). */
export function durationWords(ms: number | null, t: Translate): string | null {
  if (ms === null || ms < MINUTO) return null
  if (ms < ORA) {
    const n = Math.round(ms / MINUTO)
    return n === 1 ? t(msg`un minuto`) : t(msg`${n} minuti`)
  }
  let h = Math.floor(ms / ORA)
  let m = Math.round((ms - h * ORA) / MINUTO)
  if (m === 60) { h += 1; m = 0 }
  if (h === 1) return m === 0 ? t(msg`un'ora`) : t(msg`un'ora e ${m} minuti`)
  return m === 0 ? t(msg`${h} ore`) : t(msg`${h} ore e ${m} minuti`)
}

/** How long a running job has been going: «adesso», then minutes, then hours. */
export function elapsedWords(ms: number, t: Translate): string {
  if (ms < MINUTO) return t(msg`adesso`)
  if (ms < ORA) return t(msg`${Math.floor(ms / MINUTO)} min`)
  return t(msg`${Math.floor(ms / ORA)} h`)
}

/**
 * PURA: ciò che sta a destra della riga. A live wait says «adesso», a running
 * job how long it has been going, the rest the time (the group says the day).
 */
export function activitySide(row: ActivityRow, t: Translate, now: number = Date.now()): string {
  if (row.status === 'waiting') return t(msg`adesso`)
  if (row.status === 'running' && row.startedAt > 0) return elapsedWords(Math.max(0, now - row.startedAt), t)
  if (row.at === Number.MAX_SAFE_INTEGER) return ''
  return formatTime(row.at)
}

export interface ActivityFact {
  label: string
  value: string
}

const sameDay = (a: number, b: number): boolean => new Date(a).toDateString() === new Date(b).toDateString()

/** A moment: the time today, the day and the time before. */
export function activityWhen(at: number, now: number = Date.now()): string {
  return sameDay(at, now)
    ? formatTime(at)
    : formatDate(at, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

/**
 * PURA: i fatti della colonna — inizio e durata — solo quelli che i dati
 * dicono. Il costo non c'è: il motore non lo manda.
 */
export function activityFacts(row: ActivityRow, t: Translate, now: number = Date.now()): ActivityFact[] {
  const facts: ActivityFact[] = []
  if (row.kind === 'waiting') return facts
  if (row.startedAt > 0) facts.push({ label: t(msg`Inizio`), value: activityWhen(row.startedAt, now) })
  const dur = durationWords(activityDurationMs(row), t)
  if (dur !== null) facts.push({ label: t(msg`Durata`), value: dur })
  return facts
}
