// Scheduler delle routine: niente timer per routine — a ogni tick si calcola
// (funzione pura) il prossimo run di ogni routine abilitata e, se è scaduto,
// si accoda un job 'routine-run' nella coda durevole. Se l'agente è occupato
// la routine può attendere una sola esecuzione oppure saltare la scadenza.
// Senza stato: legge le routine dal db a ogni tick, quindi CRUD e riavvii
// non richiedono ricaricamenti.
//
// Fase 6: il prossimo run rispetta il trigger (cron, "ogni X" con around)
// e il fuso orario della routine (triggers.ts/tz.ts); i trigger
// connector_poll hanno un tick proprio (tickConnectorPolls) che chiama il
// tool MCP in sola lettura, tiene il set dei visti (ultimi 1000) e accoda un
// job per ogni id NUOVO (la prima esecuzione è silenziosa); il preset
// calendar_event programma il job a start - offsetMinutes.
import { createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { acceptsItem, FILTERED_ID_LIMIT, stableChanges } from './field-watch'
import { updateRoutine } from '../main/store/db'
import { comparePrices, type PriceState } from './price-watch'
import { getRoutine, listRoutines, touchRoutineRun, claimRoutinePoll, appendEntry, getSetting, savePollState, resetPollConfirmation, takePollSnapshot, type Routine } from '../main/store/db'
import { DeliveryWriteError, calendarWatchKey, deliveryTransaction, routineSourceKey } from '../main/store/delivery'
import { isDeepStrictEqual } from 'node:util'
import { activeJobForAgent, agentRemovedForJobs, enqueueJob, type Job } from '../main/store/jobs'
import { nextScheduleRun, nextPollAt } from './triggers'
import { catchesUp, lastScheduleRun, nextInsteadOfLate, owedSince, whenLabel } from './routine-lateness'
import { extractIds, extractByPath, splitIdField, guessEventStart, guessItemTitle, SEEN_IDS_CAP, mergeSeenIds, triggerEventTitle, groupEventItems, type SeenState } from '../shared/triggers'
import type { SandbotEvent, TriggerEventPayload } from '../shared/types'
// fase 17c (C2): notice col testo del catalogo UI (meta.ui + content tradotto)
import { uiLanguage, formatUi, ui } from '../main/ui-language'
import { UI } from '../shared/ui-messages'

type Emitter = (e: SandbotEvent) => void

/**
 * Accoda il job di run di una routine (con l'evento che l'ha causata, se c'è).
 * X1 (fase sicurezza-beta16): null se il bot è rimosso — la routine non gira.
 */
export function enqueueRoutineRun(
  db: DatabaseSync,
  r: Pick<Routine, 'id' | 'agent_id' | 'title' | 'prompt' | 'trigger' | 'timezone'> & { schedule?: string },
  now: number,
  event?: TriggerEventPayload,
  runAt?: number,
  scheduled = false,
  dueAt?: number | null
): Job | null {
  const payload: Record<string, unknown> = { routineId: r.id, title: r.title, prompt: r.prompt }
  if (event) payload.event = event
  if (event?.source === 'folder_watch') payload.folderRevision = getSetting('trigger.revision.' + r.id, 0)
  if (event?.source === 'calendar_event') payload.calendarWatch = calendarWatchKey(r.trigger)
  else payload.routineSource = routineSourceKey(r)
  if (scheduled) payload.scheduled = true
  if (dueAt != null) payload.dueAt = dueAt
  return enqueueJob(db, {
    agentId: r.agent_id,
    kind: 'routine-run',
    payload,
    runAt: runAt ?? now,
    now
  })
}

/** Routine abilitate il cui prossimo run pianificato è già scaduto (pure, per i test). */
export function dueRoutines(routines: Routine[], now: number): Routine[] {
  return routines.filter((r) => {
    if (!r.enabled) return false
    // base di partenza: ultimo run, o la creazione per le routine mai girate
    const next = nextScheduleRun(r, owedSince(r))
    return next !== null && next <= now
  })
}

// A failed timer check must not block lease recovery at startup or other
// periodic work. Uncommitted occurrences remain due for the next check.
export function runSchedulerCheck(db: DatabaseSync, emit: Emitter, now: number): void {
  try {
    tickScheduler(db, emit, now)
  } catch {
    console.error('[sandbotd] Routine check failed. The scheduler will retry.')
  }
}

// Only timer occurrences can be collapsed. A webhook, a manual run and a
// connector event have their own identities, even for the same routine.
export function tickScheduler(db: DatabaseSync, emit: Emitter, now: number): Job[] {
  const routines = listRoutines()
  const due = new Set(dueRoutines(routines, now).map(r => r.id))
  const waiting = new Set(db.prepare('SELECT routine_id FROM routine_waiting').all().map(row => row.routine_id))
  const enqueued: Job[] = []
  let firstFailure: Error | undefined
  for (const candidate of routines) {
    if (!candidate.enabled || (!due.has(candidate.id) && !waiting.has(candidate.id))) continue
    let localFailure: Error | undefined
    let result: ReturnType<typeof scheduleCandidate>
    try {
      result = deliveryTransaction(db, () => {
        try {
          return scheduleCandidate(db, candidate, waiting.has(candidate.id), now)
        } catch (error) {
          if (isRowFailure(error)) localFailure = error
          throw error
        }
      })
    } catch (error) {
      // Only a successful rollback rethrows the original row error. A failed
      // BEGIN, COMMIT or ROLLBACK must stop the scan immediately.
      if (!localFailure || error !== localFailure || !db.isOpen || db.isTransaction) throw error
      firstFailure ??= localFailure
      continue
    }
    if (result?.job) enqueued.push(result.job)
    if (result?.entry) emit({ type: 'entries', agentId: result.entry.agentId, entries: [result.entry] })
  }
  if (firstFailure) throw firstFailure
  return enqueued
}

function isRowFailure(error: unknown): error is Error {
  if (error instanceof DeliveryWriteError) return true
  const sqlite = error as { code?: string; errcode?: number } | null
  return sqlite?.code === 'ERR_SQLITE_ERROR' && sqlite.errcode === 1811 // SQLITE_CONSTRAINT_TRIGGER
}

function scheduleCandidate(db: DatabaseSync, candidate: Routine, wasWaiting: boolean, now: number) {
  // Another writer may have edited or claimed this occurrence since the scan.
  const r = getRoutine(candidate.id)
  if (!r?.enabled || !isDeepStrictEqual(r, candidate) || agentRemovedForJobs(db, r.agent_id)) return
  const pending = !!db.prepare('SELECT 1 FROM routine_waiting WHERE routine_id=?').get(r.id)
  if (pending !== wasWaiting) return
  const busy = activeJobForAgent(db, r.agent_id)
  if (pending && busy) return
  const catchUp = catchesUp(r)
  const choice = r.trigger?.type === 'schedule' ? r.trigger.recoverWhenBusy : undefined
  const recover = choice === true || (catchUp && choice !== false)
  // Mark the occurrence and write its outcome together, including on restart.
  touchRoutineRun(r.id, now)
  if (recover && db.prepare(`SELECT 1 FROM jobs WHERE agent_id = ? AND status = 'queued'
      AND kind = 'routine-run' AND attempts = 0 AND json_extract(payload_json, '$.scheduled') = 1
      AND json_extract(payload_json, '$.routineId') = ? AND json_extract(payload_json, '$.prompt') = ?
      AND (json_type(payload_json, '$.routineSource') IS NULL OR json_extract(payload_json, '$.routineSource') = ?)
      LIMIT 1`).get(r.agent_id, r.id, r.prompt, routineSourceKey(r))) return
  // Several missed times become one run, counted from the most recent.
  const due = catchUp ? lastScheduleRun(r, Math.max(r.created_at, r.catch_up_since ?? 0), now) : null
  const next = due === null ? null : nextInsteadOfLate(r, due, now)
  const missed = due !== null && next !== null
  if (missed || busy) {
    if (missed) clearWait(db, r.id, pending)
    else if (recover && db.prepare('INSERT INTO routine_waiting(routine_id) VALUES(?)').run(r.id).changes !== 1) {
      throw new DeliveryWriteError('Routine wait was not saved')
    }
    const lang = uiLanguage()
    const message = missed
      ? ui(UI.routineMissed, { title: r.title, due: whenLabel(due, now, r.timezone, lang), next: whenLabel(next, now, r.timezone, lang) })
      : recover ? ui(UI.routineWaiting, { title: r.title }) : ui(UI.routineSkipped, { title: r.title })
    return { entry: appendEntry({
      agentId: r.agent_id, kind: 'notice', role: 'system',
      content: formatUi(message, lang), meta: { ui: message }
    }) }
  }
  clearWait(db, r.id, pending)
  const job = enqueueRoutineRun(db, r, now, undefined, now, recover, due)
  return { job }
}

function clearWait(db: DatabaseSync, routineId: number, pending: boolean): void {
  if (pending && db.prepare('DELETE FROM routine_waiting WHERE routine_id = ?').run(routineId).changes !== 1) {
    throw new DeliveryWriteError('Routine wait was not consumed')
  }
}

// ---- trigger connector_poll ----

export interface PollDeps {
  db: DatabaseSync
  emit: Emitter
  now(): number
  /** Chiama un tool MCP (nome completo mcp__…) e ne torna l'output testuale. */
  callMcpTool(tool: string, args: Record<string, unknown>, idField: string): Promise<string>
}

/** Il set dei visti di una routine (settings, iniettabile per coerenza col resto). */
type PollReceipts = SeenState & { overflow?: string[] }

function seenOf(routineId: number): PollReceipts {
  return getSetting<PollReceipts>(`trigger.seen.${routineId}`, { ids: [], primed: false })
}

function saveSeen(routineId: number, seen: PollReceipts): void {
  savePollState(`trigger.seen.${routineId}`, seen)
}

// Keep 1,000 recent raw IDs for compatibility. A large page also needs
// receipts for its earlier rows, even if a short delta follows it.
function pageReceipts(seen: PollReceipts) {
  const known = new Set(seen.ids)
  const overflow = new Set(seen.overflow)
  const digest = (id: string) => createHash('sha256').update(JSON.stringify(id)).digest('base64url')
  const present = new Set<string>()
  const fresh: string[] = []
  return {
    observe(id: string) {
      if (present.has(id)) return true
      if (!known.has(id) && !(overflow.size && overflow.has(digest(id)))) return false
      present.add(id)
      return true
    },
    add(id: string) {
      present.add(id)
      fresh.push(id)
    },
    fresh,
    snapshot(): PollReceipts {
      const next = mergeSeenIds({ ids: seen.ids, primed: true }, fresh)
      const recent = new Set(next.ids)
      const active = new Set<string>()
      for (const id of present) if (!recent.has(id)) active.add(digest(id))
      if (!overflow.size && !active.size) return next
      for (const id of seen.ids) if (!recent.has(id)) overflow.add(digest(id))
      // Reorder fingerprints so absent items expire first. Never truncate
      // the active page, even if it alone exceeds the history budget.
      for (const hash of active) {
        overflow.delete(hash)
        overflow.add(hash)
      }
      const limit = Math.max(active.size, FILTERED_ID_LIMIT - SEEN_IDS_CAP)
      return { ...next, overflow: Array.from(overflow).slice(-limit) }
    }
  }
}

/** Parca la risposta del tool come oggetto (best-effort JSON), per estrarre gli id. */
function parseToolOutput(out: string): unknown {
  try {
    return JSON.parse(out)
  } catch {
    return null
  }
}

/**
 * Un tick dei poll: per ogni routine attiva con trigger connector_poll il
 * cui intervallo è scaduto, chiama il tool e produce gli eventi (id nuovi).
 * Il last_poll viene registrato PRIMA della chiamata: un crash a metà non
 * ripete il poll subito. La prima esecuzione registra gli id esistenti senza
 * scatenare eventi.
 */
export async function tickConnectorPolls(deps: PollDeps, now: number): Promise<void> {
  for (const candidate of listRoutines()) {
    if (!candidate.enabled || candidate.trigger?.type !== 'connector_poll') continue
    // A previous connector may have yielded while the user paused this one.
    const r = getRoutine(candidate.id)
    if (!r?.enabled || r.trigger?.type !== 'connector_poll') continue
    const t = r.trigger
    if (nextPollAt(r.last_poll ?? null, r.created_at, t.intervalMin) > now) continue
    if (!claimRoutinePoll(r.id, r.last_poll ?? null, now)) continue

    const revisionKey = 'trigger.revision.' + r.id
    const revision = getSetting<number>(revisionKey, 0)
    const currentPoll = () => {
      if (getSetting<number>(revisionKey, 0) !== revision) return null
      const current = getRoutine(r.id)
      return current?.enabled && current.last_poll === now && JSON.stringify(current.trigger) === JSON.stringify(t)
        ? current : null
    }
    const failKey = 'trigger.fail.' + r.id
    const stableKey = 'trigger.stable.' + r.id
    let parsed: unknown
    let seen: PollReceipts | undefined
    let filteredIds: string[] | undefined
    try {
      parsed = parseToolOutput(await deps.callMcpTool(t.tool, t.args ?? {}, t.idField))
      if (t.onlyWhen || t.stableField) {
        const path = splitIdField(t.idField)?.itemsPath
        const lists = path ? extractByPath(parsed, path.slice(0, -2), { requireAllBranches: true }) : []
        // A missing list is not an empty first snapshot. Never let a partial
        // baseline turn an unchanged collection into new notifications.
        if (!lists.length || !lists.every(Array.isArray)) throw Error('Missing connector poll list')
        filteredIds = [...new Set(extractIds(parsed, t.idField))]
        if (filteredIds.length > FILTERED_ID_LIMIT || filteredIds.some(id => id.length > 256)) {
          throw Error('Connector poll list exceeds tracking limits')
        }
      }
      if (!t.stableField && !t.priceWatch && t.preset !== 'calendar_event') {
        seen = seenOf(r.id)
        if (!seen.primed) {
          // An empty page is valid. Even with a filter, a partial first
          // set of IDs would make existing items appear new on recovery.
          const values = extractByPath(parsed, t.idField, { requireAllBranches: true })
          if (values.some(id => typeof id !== 'number' && (typeof id !== 'string' || !id))) {
            throw Error('Invalid connector poll ID')
          }
        }
      }
    } catch (e) {
      if (currentPoll() && (t.pauseOnErrors || t.stableField)) {
        const entry = deliveryTransaction(deps.db, () => {
          if (t.stableField) resetPollConfirmation(r.id)
          if (!t.pauseOnErrors) return
          const failures = getSetting<number>(failKey, 0) + 1
          savePollState(failKey, failures)
          if (failures < 5) return
          updateRoutine(r.id, { enabled: 0 })
          const pausedNotice = ui(UI.trigPollPaused, { title: r.title })
          return appendEntry({ agentId: r.agent_id, kind: 'notice', role: 'system',
            content: formatUi(pausedNotice, uiLanguage()), meta: { ui: pausedNotice } })
        })
        if (entry) deps.emit({ type: 'entries', agentId: r.agent_id, entries: [entry] })
        continue
      }
      if (t.onlyWhen) continue
      // tool non raggiungibile (connettore needs_auth, rete): silenzioso nel
      // transcript, si riprova al prossimo intervallo
      console.error(`[sandbotd] poll routine "${r.title}" (${t.tool}) fallito:`, e instanceof Error ? e.message : e)
      continue
    }
    const current = currentPoll()
    if (!current) continue
    if (t.pauseOnErrors && getSetting<number>(failKey, 0)) savePollState(failKey, 0)
    if (t.stableField) {
      const notice = deliveryTransaction(deps.db, () => {
        const { state, changes } = stableChanges(t, parsed, takePollSnapshot(r.id))
        for (const id of changes) {
          if (!enqueueRoutineRun(deps.db, current, now, {
            source: 'connector_poll', kind: 'fieldChange', item: id, title: triggerEventTitle('fieldChange'),
            data: { id, field: t.stableField, ...(t.restockWatch ? { available: true } : {}) }, at: now
          })) throw new Error('Cannot enqueue field change')
        }
        savePollState(stableKey, state)
        if (!t.restockWatch) return
        const key = 'trigger.unreadable.' + r.id
        const attempts = getSetting<number>(key, 0)
        if (state.length) {
          if (attempts) savePollState(key, 0)
          return
        }
        if (attempts >= 3) return
        savePollState(key, attempts + 1)
        if (attempts !== 2) return
        const warning = ui(UI.trigRestockUnreadable, { title: current.title })
        return appendEntry({ agentId: current.agent_id, kind: 'notice', role: 'system',
          content: formatUi(warning, uiLanguage()), meta: { ui: warning } })
      })
      if (notice) deps.emit({ type: 'entries', agentId: current.agent_id, entries: [notice] })
      continue
    }
    if (t.priceWatch !== undefined) {
      deliveryTransaction(deps.db, () => {
        const key = `trigger.price.${r.id}`
        const previous = getSetting<PriceState>(key, { references: [], issues: 0 })
        const { state, changes } = parsed === null
          ? { state: { ...previous, issues: 1 }, changes: [] }
          : comparePrices(t, parsed, previous.references)
        for (const change of changes) {
          const item = `${change.id} · ${change.previousPrice} → ${change.price}${change.currency ? ' ' + change.currency : ''}`
          if (!enqueueRoutineRun(deps.db, current, now, {
            source: 'connector_poll', kind: 'priceChange', item, title: triggerEventTitle('priceChange'), data: change, at: now
          })) throw new Error('Price change could not be queued')
        }
        savePollState(key, state)
      })
      continue
    }
    seen ??= seenOf(r.id)
    if (parsed === null) continue

    // preset calendar_event: job programmato a start - offsetMinutes
    if (t.preset === 'calendar_event') {
      const split = splitIdField(t.idField)
      if (!split) continue
      const items = extractByPath(parsed, split.itemsPath)
      deliveryTransaction(deps.db, () => {
        const receipts = pageReceipts(seen)
        for (const item of items) {
          const id = String((item as Record<string, unknown>)?.[split.idKey] ?? '')
          if (!id || receipts.observe(id)) continue
          const start = guessEventStart(item)
          // Only a scheduled reminder consumes the ID. A later poll can supply
          // a corrected start or bring a future event into the 24-hour window.
          if (start === null || start < now || start > now + 86_400_000) continue
          const offset = (t.offsetMinutes ?? 0) * 60_000
          const runAt = Math.max(start - offset, now)
          // fase 17c correzioni (D1): titolo inglese per il modello (funzione
          // pura unica); il titolo dell'elemento è un dato esterno e resta com'è
          const itemTitle = guessItemTitle(item)
          const job = enqueueRoutineRun(deps.db, current, now, {
            source: 'calendar_event',
            kind: 'calendarSoon',
            ...(itemTitle ? { item: itemTitle } : {}),
            title: triggerEventTitle('calendarSoon', itemTitle || undefined),
            data: item,
            at: start
          }, runAt)
          if (!job) continue
          receipts.add(id)
        }
        if (receipts.fresh.length || !seen.primed) saveSeen(r.id, receipts.snapshot())
      })
      continue
    }

    // poll generico (preset email incluso): un evento per ogni id NUOVO
    // A connector can repeat a row within one page. Keep the first occurrence per routine.
    const split = splitIdField(t.idField)
    const ids = filteredIds ?? [...new Set(extractIds(parsed, t.idField))]
    const receipts = pageReceipts(seen)
    for (const id of ids) if (!receipts.observe(id)) receipts.add(id)
    if (!seen.primed) {
      // prima esecuzione: registra gli id esistenti senza scatenare eventi
      saveSeen(r.id, t.onlyWhen ? { ids, primed: true } : receipts.snapshot())
      continue
    }
    const fresh = receipts.fresh
    if (fresh.length) {
      const items = split ? extractByPath(parsed, split.itemsPath) : []
      const byId = new Map<string, unknown>()
      for (const row of items) {
        const raw = (row as Record<string, unknown>)?.[split!.idKey]
        if (typeof raw !== 'string' && typeof raw !== 'number') continue
        if (!byId.has(String(raw)) && acceptsItem(row, t.onlyWhen)) byId.set(String(raw), row)
      }
      deliveryTransaction(deps.db, () => {
        // fase 17c correzioni (D1): kind + item per la bolla UI, titolo inglese
        // per il modello; il titolo dell'elemento (o "id <id>") è un dato esterno
        const kind = t.preset === 'email' ? 'newEmail' as const : 'newItem' as const
        const news = fresh.filter(id => !t.onlyWhen || byId.has(id)).map(id => ({ id, value: byId.get(id) ?? id }))
        for (const group of groupEventItems(news, n => n.value)) {
          const label = guessItemTitle(byId.get(group[0]!.id)) || `id ${group[0]!.id}`
          const more = group.length - 1
          enqueueRoutineRun(deps.db, current, now, {
            source: 'connector_poll',
            kind,
            item: more ? `${label} (+${more})` : label,
            title: triggerEventTitle(kind, label, group.length),
            ...(more ? { items: group.map(n => n.value) } : { data: group[0]!.value }),
            at: now
          })
        }
        if (t.onlyWhen) {
          const present = new Set(ids)
          const previous = seen.ids.filter(id => !present.has(id))
          saveSeen(r.id, { primed:true, ids:[...previous, ...ids].slice(-FILTERED_ID_LIMIT) })
        } else saveSeen(r.id, receipts.snapshot())
      })
    }
  }
}
