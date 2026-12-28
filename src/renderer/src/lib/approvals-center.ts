// A2/A3 (fase centro-autorizzazioni): la logica PURA del centro «Da
// approvare» e del riquadro delle chat — quali richieste si vedono (i
// «Rimanda» di un'ora sono SOLO vista), come si raggruppano (squadre, poi
// bot singoli), l'urgenza (prima l'insieme fisso, poi la più vecchia) e i
// conteggi dei filtri. Le decisioni passano sempre da resolveApproval: qui
// non si decide niente.
import type { ApprovalLogRow, ApprovalsCenterRow } from '../../../shared/types'
import { msg } from '@lingui/core/macro'
import type { MessageDescriptor } from '@lingui/core'
import { grantDisplayName, type GrantLike } from './approval-app'
import { folderAskOf } from './folder-ask'

/** l'ora di «Rimanda»: la richiesta resta in attesa nel bot, si nasconde solo qui */
export const APPROVALS_SNOOZE_MS = 60 * 60 * 1000

/** le richieste visibili: i «Rimanda» non scaduti restano nascosti (solo nella vista). */
export function visibleApprovalsRows(rows: ApprovalsCenterRow[], snoozed: Record<string, number> | null | undefined, now: number): ApprovalsCenterRow[] {
  const s = snoozed ?? {}
  return rows.filter((r) => !(s[r.approvalId] !== undefined && now < s[r.approvalId]!))
}

/** l'ordine d'urgenza della tavola 5: prima l'insieme fisso, poi la più vecchia. */
export function byUrgency(rows: ApprovalsCenterRow[]): ApprovalsCenterRow[] {
  return [...rows].sort((a, b) => {
    const fa = a.why === 'fisso' ? 0 : 1
    const fb = b.why === 'fisso' ? 0 : 1
    if (fa !== fb) return fa - fb
    return a.when - b.when
  })
}

/** The requests of the open chat, the most urgent first: those attached to its writing field. */
export function requestsOfChat(rows: ApprovalsCenterRow[], chat: { botId: string | null; groupId: number | null }): ApprovalsCenterRow[] {
  return byUrgency(rows.filter((r) => chat.groupId !== null ? r.squad?.id === chat.groupId : r.botId === chat.botId && !answeredInMessages(r)))
}

/** Is what it asks for written in a form of its own? A yes alone would close it with nothing in it. */
export function asksForForm(meta: Record<string, unknown> | null | undefined): boolean {
  return (meta?.message as { type?: string } | undefined)?.type === 'secure-input'
}

/** In a bot's own chat a folder and a form have their full card among the messages: a second one would ask twice. */
function answeredInMessages(r: ApprovalsCenterRow): boolean {
  return !r.fromSubagent && (folderAskOf(r.meta) !== null || asksForForm(r.meta))
}

/** un gruppo del centro: una squadra o un bot singolo. */
export interface ApprovalsGroup {
  kind: 'squad' | 'bot'
  squad: { id: number; name: string } | null
  bot: ApprovalsCenterRow | null
  rows: ApprovalsCenterRow[]
}

/**
 * Il raggruppamento della tavola 4: squadra → poi bot singoli. L'ordine dei
 * gruppi è quello d'urgenza (la prima riga di ogni gruppo), dentro un gruppo
 * l'ordine delle righe resta quello d'urgenza.
 */
export function groupApprovalsRows(rows: ApprovalsCenterRow[]): ApprovalsGroup[] {
  const ordered = byUrgency(rows)
  const groups: ApprovalsGroup[] = []
  const keyOf = (r: ApprovalsCenterRow): string => (r.squad ? `s:${r.squad.id}` : `b:${r.botId}`)
  for (const r of ordered) {
    const key = keyOf(r)
    let g = groups.find((x) => keyOf(x.rows[0]!) === key)
    if (!g) {
      g = r.squad ? { kind: 'squad', squad: r.squad, bot: null, rows: [] } : { kind: 'bot', squad: null, bot: r, rows: [] }
      groups.push(g)
    }
    g.rows.push(r)
  }
  return groups.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'squad' ? -1 : 1
    return (a.rows[0]?.when ?? 0) - (b.rows[0]?.when ?? 0)
  })
}

export type ApprovalType = 'dati-tuoi' | 'invio' | 'sito-interattivo'

export const APPROVALS_FILTERS: Array<{ id: ApprovalType; label: MessageDescriptor }> = [
  { id: 'dati-tuoi', label: msg`I tuoi dati` },
  { id: 'invio', label: msg`Invii verso fuori` },
  { id: 'sito-interattivo', label: msg`Siti web` }
]

export function approvalsFilterCounts(rows: ApprovalsCenterRow[]): Record<ApprovalType, number> {
  const c = { 'dati-tuoi': 0, invio: 0, 'sito-interattivo': 0 }
  for (const r of rows) {
    if (r.category === 'dati-tuoi' || r.category === 'invio' || r.category === 'sito-interattivo') c[r.category]++
  }
  return c
}

// Include the target when the shared name alone cannot distinguish two grants.
export function registroGrant(g: GrantLike, bot: string | null, lang: 'it' | 'en'): { title: MessageDescriptor; target?: string } {
  if (g.tool === 'use-app' && g.target.startsWith('url:')) {
    const host = g.target.slice(4)
    return { title: bot === null ? msg`Tutti i bot possono aprire ${host}` : msg`${bot} può aprire ${host}` }
  }
  const action = grantDisplayName(g, lang)
  const title = bot === null ? msg`Tutti i bot · ${action}` : msg`${bot} · ${action}`
  const showTarget = ['run-command', 'read-file', 'write-file', 'list-directory'].includes(g.tool)
  return showTarget ? { title, target: g.target } : { title }
}

export const REGISTRO_FILTERS: Array<{ id: 'approve' | 'deny' | 'expired' | 'auto'; label: MessageDescriptor }> = [
  { id: 'approve', label: msg`Approvate` },
  { id: 'deny', label: msg`Rifiutate` },
  { id: 'expired', label: msg`Scadute` },
  { id: 'auto', label: msg`Passate da sole` }
]

export interface RegistroRow extends ApprovalLogRow {
  choice: MessageDescriptor | null
  viaLabel: MessageDescriptor | null
  time: string
}

export function registroChoiceOf(r: ApprovalLogRow): MessageDescriptor | null {
  if (r.legacy || r.decision == null) return null
  if (r.decision === 'revoked') return msg`Consenso revocato`
  if (r.decision === 'deny') return msg`Rifiutato`
  if (r.decision === 'expired') return msg`Scaduta, non eseguita`
  if (r.decision === 'auto') return msg`Consentito`
  switch (r.mode) {
    case 'turn': return msg`Consentito per il turno`
    case 'minutes10': return msg`Consentito per 10 minuti`
    case 'always': return msg`Consentito sempre`
    case 'site': return msg`Consentito sempre (sito)`
    case 'server-reads': return msg`Letture del server consentite`
    case 'mission': return msg`Consentito per la missione`
    case 'once': return msg`Consentito una volta`
    default: return msg`Consentito`
  }
}

export function registroViaLabelOf(r: ApprovalLogRow): MessageDescriptor | null {
  switch (r.via) {
    case 'chat': return msg`dalla chat`
    case 'center': return msg`dal centro`
    case 'notification': return msg`dalla notifica`
    case 'expired': return msg`senza risposta`
    default: return null
  }
}

export type RegistroFilter = 'all' | typeof REGISTRO_FILTERS[number]['id']

export function matchesRegistroFilter(r: ApprovalLogRow, filter: RegistroFilter): boolean {
  switch (filter) {
    case 'all': return true
    case 'auto': return r.kind === 'auto' ||
      (r.kind === 'draft' && (r.draft?.basis === 'request' || r.draft?.basis === 'rule'))
    case 'approve': return (r.kind === 'decision' && r.decision === 'allow') ||
      (r.kind === 'draft' && r.draft?.basis === 'manual')
    case 'deny': return r.kind === 'decision' && r.decision === 'deny'
    case 'expired': return r.kind === 'decision' && r.decision === 'expired'
  }
}

export function registroModel(rows: readonly ApprovalLogRow[], filter: RegistroFilter = 'all'): RegistroRow[] {
  return rows.filter((r) => matchesRegistroFilter(r, filter))
    .map((r) => {
      const d = new Date(r.at)
      return {
        ...r,
        choice: registroChoiceOf(r),
        viaLabel: registroViaLabelOf(r),
        time: `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
      }
    })
    .sort((a, b) => b.at - a.at)
}

// Use calendar days even when the clock changes overnight.
export function registroWhen(row: RegistroRow, now: number, lang: 'it' | 'en'): string | MessageDescriptor {
  const date = new Date(row.at)
  const day = new Date(now)
  if (date.toDateString() === day.toDateString()) return row.time
  day.setDate(day.getDate() - 1)
  if (date.toDateString() === day.toDateString()) return msg`Ieri`
  return date.toLocaleDateString(lang === 'en' ? 'en-GB' : 'it-IT')
}

/** Requests nobody answered in the last day, that can still be taken up again. */
export const expiredToResume = (rows: readonly ApprovalLogRow[], now: number): ApprovalLogRow[] =>
  rows.filter((r) => r.resume !== undefined && now - r.at < 24 * 3_600_000)
