// Outbox — finestre di consegna (fase 6, §3bis L4): i send_to_user NON
// urgenti prodotti dai turni automatici (routine e trigger) arrivano subito;
// se la persona ha scelto una finestra vengono
// trattenuti (entry con meta.held, nascoste in chat) finché non arriva la
// finestra di consegna — 'morning' (default 08:30–09:30) o 'working'
// (lun–ven 09:00–19:00), nel fuso orario dell'utente — o finché l'utente non
// apre la chat dell'agente. I turni avviati dall'utente e i messaggi urgent
// non passano mai dall'outbox (deciso nel loop), il look-around neppure
// (turno user-message con initiator LOOK_AROUND).
import { deliveryTransaction } from '../main/store/delivery'
// fase 17c (C2): la riga «Mentre eri via:» è un id del catalogo UI
import { uiLanguage, formatUi, ui } from '../main/ui-language'
import { UI } from '../shared/ui-messages'
import { db, getSetting, allHeldOutbox, heldOutboxForAgent, releaseOutboxEntry, getEntries, updateEntryMeta, appendEntry, markAgentUnread } from '../main/store/db'
import { tzParts, parseHm, localTimeZone } from './tz'
import type { SandbotEvent, TranscriptEntry } from '../shared/types'
import { deliveryWindowOf, type DeliveryWindowConfig } from '../shared/delivery-window'

/** "L'utente è assente" per la riga "Mentre eri via:" (mezz'ora senza segnali). */
export const AWAY_NOTICE_MS = 30 * 60_000

/**
 * `now` sta nella finestra di consegna? (puro). 'morning' vale tutti i
 * giorni, 'working' solo lun–ven; orari nel fuso orario dell'utente.
 */
export function inDeliveryWindow(now: number, tz: string, cfg: DeliveryWindowConfig): boolean {
  if (cfg.mode === 'now') return true
  const p = tzParts(now, tz)
  const times = cfg.mode === 'working' ? cfg.working : cfg.morning
  const start = parseHm(times.start)
  const end = parseHm(times.end)
  if (!start || !end) return false
  if (cfg.mode === 'working' && (p.dow < 1 || p.dow > 5)) return false
  const minuteOfDay = p.hour * 60 + p.minute
  return minuteOfDay >= start.h * 60 + start.m && minuteOfDay < end.h * 60 + end.m
}

type Emitter = (e: SandbotEvent) => void

// Opening a chat and the scheduled window share one durable transition.
// Never publish half a batch, and never retry a committed delivery because
// a view disconnected. The renderer reloads the transcript on open.
export function deliverHeldForAgent(agentId: string, emit: Emitter, opts: { now: number; lastSeen: number; scheduled?: boolean }): TranscriptEntry[] {
  if (!heldOutboxForAgent(agentId).length) return []
  const release = () => deliveryTransaction(db(), () => {
    const rows = heldOutboxForAgent(agentId)
    const delivered: TranscriptEntry[] = []
    if (!rows.length) return { delivered, notice: undefined }
    const entries = new Map(getEntries(agentId, rows[0]!.entry_id - 1).map(e => [e.id, e]))
    for (const row of rows) {
      const entry = entries.get(row.entry_id)
      if (entry?.meta?.held === true) {
        const meta = { ...entry.meta }
        delete meta.held
        if (!updateEntryMeta(entry.id, meta)) throw Error('Held message was not updated')
        delivered.push({ ...entry, meta })
      }
      if (!releaseOutboxEntry(row.entry_id)) throw Error('Outbox release was not saved')
    }
    try {
      const mark = db().prepare('UPDATE routine_outputs SET released_at=? WHERE entry_id=? AND released_at IS NULL')
      for (const entry of delivered) mark.run(opts.now, entry.id)
    } catch { /* diagnostics must not block delivery */ }
    // At the chosen hour nobody may be looking. When the person opens the chat, they are.
    if (opts.scheduled && delivered.length) markAgentUnread(agentId, delivered.length)
    let notice: TranscriptEntry | undefined
    if (delivered.length && opts.now - opts.lastSeen > AWAY_NOTICE_MS) {
      const text = ui(UI.awayLine)
      notice = appendEntry({ agentId, kind: 'notice', role: 'system', content: formatUi(text, uiLanguage()), meta: { ui: text } })
    }
    return { delivered, notice }
  })
  let batch: ReturnType<typeof release>
  try {
    batch = release()
  } catch (error) {
    // The entire agent batch was rolled back, including earlier rows.
    try {
      if (!db().isTransaction) db().prepare(`UPDATE routine_outputs SET deferrals=deferrals+1,last_deferred_at=?
        WHERE released_at IS NULL AND entry_id IN (SELECT entry_id FROM outbox WHERE agent_id=?)`).run(opts.now, agentId)
    } catch { /* preserve the original error */ }
    throw error
  }
  const { delivered, notice } = batch
  for (const entry of notice ? [notice, ...delivered] : delivered) {
    try { emit({ type: 'entries', agentId, entries: [entry] }) }
    catch { console.warn('[sandbotd] Outbox event delivery failed') }
  }
  return delivered
}

/** Tick del daemon: nella finestra consegna TUTTE le outbox (per agente, in ordine). */
export function deliverDueHeld(emit: Emitter, now: number, getLastSeen: () => number): void {
  const tz = getSetting<string>('userTimeZone', '') || localTimeZone()
  const cfg = deliveryWindowOf(getSetting<Partial<DeliveryWindowConfig>>('deliveryWindow', {}))
  if (!inDeliveryWindow(now, tz, cfg)) return
  for (const agentId of new Set(allHeldOutbox().map(row => row.agent_id))) {
    try {
      const last = deliverHeldForAgent(agentId, emit, { now, lastSeen: getLastSeen(), scheduled: true }).at(-1)
      if (last) {
        emit({ type: 'agents' })
        emit({ type: 'agent-notify', agentId, kind: 'done', preview: last.content, at: now })
      }
    }
    catch { console.warn('[sandbotd] Outbox batch deferred') }
  }
}
