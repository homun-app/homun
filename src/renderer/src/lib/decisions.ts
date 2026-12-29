// «Already decided» (mockups approved on 29 December 2026): one row says what, who and how it went. What went
// through by itself, the same thing one after the other, is one row that says how many times. Pure.
import { msg } from '@lingui/core/macro'
import type { MessageDescriptor } from '@lingui/core'
import type { ApprovalCardInfo, ApprovalLogRow } from '../../../shared/types'
import { connectorSentence, toolActionPhrase, toolDisplayName } from '../../../shared/tool-names'
import type { JobState } from '../components/ui/job-sign'
import { dayKeyOf } from './activity-row'
import { fileNameOf, siteOf } from './activity'
import { matchesRegistroFilter, type RegistroFilter } from './approvals-center'

export interface Decision extends ApprovalLogRow {
  /** for the days of the list */
  startedAt: number
  /** every time it happened, the last one first */
  times: number[]
}

const sameThing = (a: ApprovalLogRow, b: ApprovalLogRow, name: (r: ApprovalLogRow) => string): boolean =>
  a.kind === 'auto' && b.kind === 'auto' && a.agentId === b.agentId && a.allowedBy === b.allowedBy && dayKeyOf(a.at) === dayKeyOf(b.at) && name(a) === name(b)

export function decisionRows(rows: readonly ApprovalLogRow[], filter: RegistroFilter, name: (r: ApprovalLogRow) => string): Decision[] {
  const out: Decision[] = []
  for (const r of rows.filter((x) => matchesRegistroFilter(x, filter)).sort((a, b) => b.at - a.at)) {
    const before = out.at(-1)
    if (before && sameThing(before, r, name)) before.times.push(r.at)
    else out.push({ ...r, startedAt: r.at, times: [r.at] })
  }
  return out
}

const byItself = (r: ApprovalLogRow): boolean => r.kind === 'auto' || (r.kind === 'draft' && (r.draft?.basis === 'rule' || r.draft?.basis === 'request'))
/** It left, and nobody knows whether it arrived. */
export const unconfirmed = (r: ApprovalLogRow): boolean => r.kind === 'draft' && (!r.draft || r.draft.outcome === 'uncertain')

export function decisionSign(r: ApprovalLogRow): JobState {
  if (unconfirmed(r)) return 'unsure'
  if (r.kind === 'draft' && r.draft?.outcome === 'refused') return 'failed'
  if (byItself(r)) return 'alone'
  return r.kind === 'revocation' || r.decision === 'deny' ? 'cancelled' : r.decision === 'expired' ? 'queued' : 'done'
}

/** Who decided it and for how long, after the name of the bot. */
export function decisionWho(r: ApprovalLogRow): MessageDescriptor {
  if (r.kind === 'revocation') return msg`La volta dopo torna a chiedere`
  if (r.kind === 'draft') {
    const outcome = r.draft?.outcome ?? 'uncertain'
    switch (r.draft?.basis) {
      case 'manual': return outcome === 'confirmed' ? msg`Consentita da te` : outcome === 'refused' ? msg`Consentita da te, il servizio l’ha rifiutata` : msg`Consentita da te, il servizio non ha confermato`
      case 'rule': return outcome === 'confirmed' ? msg`Da sola, per una tua regola` : outcome === 'refused' ? msg`Da sola, il servizio l’ha rifiutata` : msg`Da sola, il servizio non ha confermato`
      case 'request': return outcome === 'confirmed' ? msg`Da sola, controllata dal revisore` : outcome === 'refused' ? msg`Da sola, il servizio l’ha rifiutata` : msg`Da sola, il servizio non ha confermato`
      default: return msg`Non so chi l’ha consentita`
    }
  }
  if (r.kind === 'auto') return r.allowedBy === 'review' ? msg`Da sola, controllata dal revisore`
    : r.allowedBy === 'mode' ? msg`Da sola, hai scelto di non farti chiedere`
    : r.allowedBy === 'rules' || r.allowedBy?.startsWith('rule ') ? msg`Da sola, per una tua regola` : msg`Da sola, con un tuo permesso`
  if (r.legacy || r.decision === null) return msg`Decisa prima che si tenesse il registro`
  if (r.decision === 'deny') return msg`Rifiutata da te`
  if (r.decision === 'expired') return msg`Scaduta, non eseguita`
  switch (r.mode) {
    case 'turn': return msg`Consentita da te, per quel turno`
    case 'minutes10': return msg`Consentita da te, per 10 minuti`
    case 'always': return msg`Consentita da te, sempre`
    case 'site': return msg`Consentita da te, sempre su quel sito`
    case 'server-reads': return msg`Consentita da te, sempre per le letture`
    case 'mission': return msg`Consentita da te, per quella missione`
    default: return msg`Consentita da te`
  }
}

/** Where the answer came from. */
export function decisionFrom(r: ApprovalLogRow): MessageDescriptor | null {
  switch (r.via) {
    case 'chat': return msg`La chat`
    case 'center': return msg`Da approvare`
    case 'notification': return msg`La notifica`
    default: return null
  }
}

export const CATEGORY_LABEL: Record<ApprovalCardInfo['category'], MessageDescriptor> = {
  'dati-tuoi': msg`I tuoi dati`,
  pagamento: msg`Pagamento`,
  invio: msg`Invio verso fuori`,
  'sito-interattivo': msg`Azione su un sito`,
  mac: msg`Il tuo Mac`,
  squadra: msg`Squadra`,
  altro: msg`Altro`
}

const REVOKED: Record<string, MessageDescriptor> = {
  command: msg`Permesso tolto per un comando`,
  app: msg`Permesso tolto per un’applicazione`,
  site: msg`Permesso tolto per un sito`,
  login: msg`Permesso tolto per un accesso`,
  read: msg`Permesso tolto per le letture di un’app`
}

/**
 * The thing itself, in a few words with what it was about. Null: only its own sentence says it.
 * The log never says whom a draft was for, or which page: that comes from the card in the chat.
 */
export function decisionName(r: ApprovalLogRow, card: ApprovalCardInfo | undefined, lang: 'it' | 'en'): MessageDescriptor | string | null {
  if (r.kind === 'revocation') return REVOKED[r.tool] ?? msg`Permesso tolto per uno strumento`
  const about = card?.about
  const to = about?.message?.to
  if (r.tool === 'draft_external') {
    if (about?.message?.channel === 'email') return to ? msg`Inviare un’e-mail a ${to}` : msg`Inviare un’e-mail`
    return to ? msg`Inviare un messaggio a ${to}` : msg`Inviare un messaggio`
  }
  const target = about?.target ?? ''
  const host = siteOf(target)
  const file = fileNameOf(target)
  const button = about?.browserAsk?.kind === 'commit' ? about.browserAsk.name : undefined
  if (button && host) return msg`Premere «${button}» su ${host}`
  if (host && (r.tool === 'browser_open' || r.tool === 'web_fetch')) return msg`Aprire ${host}`
  if (file && r.tool === 'scrivi_file') return msg`Salvare «${file}» sul Mac`
  if (file && (r.tool === 'read-file' || r.tool === 'leggi_file')) return msg`Leggere «${file}»`
  if (file && r.tool === 'write-file') return msg`Scrivere «${file}»`
  if (r.kind !== 'auto' && (about?.ui || (r.phrase && !r.phrase.startsWith(r.tool)))) return null
  const action = connectorSentence(r.tool, lang, about) ?? toolActionPhrase(r.tool, lang)
  if (action) return action.charAt(0).toUpperCase() + action.slice(1)
  return toolDisplayName(r.tool, { lang, ...(about?.mcpApp ? { mcpServer: about.mcpApp } : {}), ...(about?.composioAction ? { composio: about.composioAction as { app?: string; action?: string } } : {}) })
}
