// «Riprova» after an error: whether a turn can go on from where it stopped,
// and what it had already done. Pure, shared by the daemon, the loop and the chat.
import { mayChange } from './tool-classify'
import type { TranscriptEntry } from './types'

type Entry = Pick<TranscriptEntry, 'id' | 'kind' | 'role' | 'meta'>

/** What leaves the bot, or creates something: run twice, it exists twice. */
const ONCE = new Set([
  'message_user', 'send_to_agent', 'post_to_group', 'message_subagent', 'spawn_subagent',
  'create_agent', 'create_group', 'create_task', 'save_contact', 'save_to_library',
  'scrivi_file', 'copy_to_box', 'copy_from_box', 'export_from_library', 'browser_upload'
])
/** Other actions worth telling. Repeating them is a choice of the bot, as within one turn. */
const CHANGES = new Set([
  'comando_mac', 'run-command', 'write-file', 'write_document', 'edit_document', 'update_memory', 'update_state',
  'update_agent', 'delete_agent', 'update_group', 'update_task', 'update_skill', 'fill_credential'
])
const connector = (name: string): boolean => /^(?:mcp|composio)__/.test(name)

export const onlyOnce = (name: string): boolean => ONCE.has(name) || (connector(name) && mayChange(name))

const sameScope = (a: Entry, b: Entry): boolean => a.meta?.taskId === b.meta?.taskId && a.meta?.missionRoot === b.meta?.missionRoot

/** `unknown`: it started and its outcome was lost. */
export interface DoneAction { name: string; arguments: string; unknown?: boolean }

/** The actions of a turn that ran, in order. A refused or failed one did not. */
export function doneActions(entries: readonly Entry[], opening: number): DoneAction[] {
  const start = entries.find(e => e.id === opening)
  if (!start) return []
  const turn = entries.filter(e => e.id > opening && sameScope(e, start))
  const ran = new Set(turn.filter(e => e.kind === 'tool-result' && !e.meta?.error && !e.meta?.notRun && !e.meta?.blocked).map(e => e.meta?.callId))
  const lost = new Set(turn.filter(e => e.kind === 'tool-result' && e.meta?.interrupted).map(e => e.meta?.callId))
  const done: DoneAction[] = []
  for (const e of turn) {
    if (e.kind === 'tool-call' && ran.has(e.meta?.id)) {
      const submitted = turn.some(r => r.kind === 'tool-result' && r.meta?.callId === e.meta?.id && r.meta?.submittedFor !== undefined)
      const name = String(e.meta?.name)
      if (submitted || CHANGES.has(name) || onlyOnce(name)) done.push({ name, arguments: String(e.meta?.arguments ?? '{}'), ...(lost.has(e.meta?.id) ? { unknown: true } : {}) })
    }
    // Some deliveries leave a card only, with the call that made it.
    const call = e.kind === 'send-message' ? e.meta?.call as { id?: unknown; name?: unknown; arguments?: unknown } | undefined : undefined
    if (typeof call?.name === 'string' && onlyOnce(call.name) && !ran.has(call.id)) done.push({ name: call.name, arguments: String(call.arguments ?? '{}') })
  }
  return done
}

/**
 * `resume`: the turn goes on from its last step. `again`: the chat has moved on
 * but the turn had done nothing, so its request can be made again. Null when
 * going on would repeat or misplace work.
 */
export function retryMode(entries: readonly Entry[], notice: Entry): 'resume' | 'again' | null {
  const m = notice.meta
  if (notice.kind !== 'notice' || !m?.retry || m.retried) return null
  // Notices written before this field, and routines, repeat their request as they always did.
  if (typeof m.retryFrom !== 'number') return 'again'
  const opening = entries.find(e => e.id === m.retryFrom)
  if (!opening) return null
  if (!entries.some(e => e.id > notice.id && e.kind === 'message' && e.role === 'user' && sameScope(e, opening))) return 'resume'
  if (entries.some(e => e.meta?.retryOf === notice.id)) return null
  return entries.some(e => e.id > opening.id && e.id < notice.id && e.kind === 'tool-call' && sameScope(e, opening)) ? null : 'again'
}
