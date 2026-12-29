// A2/A3 (fase centro-autorizzazioni): la logica PURA del centro «Da
// approvare» e del riquadro delle chat — quali richieste si vedono (i
// «Rimanda» di un'ora sono SOLO vista), l'urgenza (prima l'insieme fisso, poi la più vecchia) e i
// conteggi dei filtri. Le decisioni passano sempre da resolveApproval: qui
// non si decide niente.
import type { ApprovalLogRow, ApprovalsCenterRow } from '../../../shared/types'
import { msg } from '@lingui/core/macro'
import type { MessageDescriptor } from '@lingui/core'
import { folderAskOf } from './folder-ask'

/** the three tabs of the page */
export type ApprovalsTab = 'richieste' | 'registro' | 'permessi'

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

/** The request that stays open: the one you picked, or the one you are reading, whatever arrives meanwhile. The most urgent only when neither waits any more. */
export const openRequest = (waiting: readonly ApprovalsCenterRow[], chosen: string | null, reading: string | null): ApprovalsCenterRow | undefined =>
  waiting.find((r) => r.approvalId === chosen) ?? waiting.find((r) => r.approvalId === reading) ?? waiting[0]

export const REGISTRO_FILTERS: Array<{ id: 'approve' | 'deny' | 'expired' | 'auto' | 'revoked'; label: MessageDescriptor }> = [
  { id: 'approve', label: msg`Consentite` },
  { id: 'deny', label: msg`Rifiutate` },
  { id: 'expired', label: msg`Scadute` },
  { id: 'auto', label: msg`Passate da sole` },
  { id: 'revoked', label: msg`Permessi tolti` }
]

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
    case 'revoked': return r.kind === 'revocation'
  }
}

/** Requests nobody answered in the last day, that can still be taken up again. */
export const expiredToResume = (rows: readonly ApprovalLogRow[], now: number): ApprovalLogRow[] =>
  rows.filter((r) => r.resume !== undefined && now - r.at < 24 * 3_600_000)
