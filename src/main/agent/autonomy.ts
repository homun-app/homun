// One decision after the tool has established its effects and checked its
// resource boundary. Evidence must come from the host, never from tool input.
import type { ApprovalsMode } from '../../shared/types'
import { approvalsMode, neverAskDecision, type AutoReviewAction } from './auto-review'
import { isPaymentToolName } from '../../shared/tool-classify'

type Settings = { getSetting<T>(key: string, fallback: T): T }

export function botMode(settings: Settings, owner?: string | null): ApprovalsMode {
  const local = owner && settings.getSetting<unknown>('approvals.bot.' + owner, null)
  if (local === 'ask' || local === 'auto' || local === 'never') return local
  return local == null ? approvalsMode(settings) : 'ask'
}

export type ActionEvidence = {
  blocked?: boolean
  requiresPerson?: boolean
  verifiedRequest?: boolean
  // External drafts can be reviewed, but full access alone cannot send them.
  reviewOnly?: boolean
}

export function autonomyDecision(mode: ApprovalsMode, action: AutoReviewAction, facts: ActionEvidence = {}) {
  if (facts.blocked) return 'deny'
  if (mode === 'ask' || facts.requiresPerson || action.neverAuto || action.untrustedTurn ||
      isPaymentToolName(action.tool)) return 'ask'
  // Only a positively verified effect bound to the user's instruction may
  // proceed without trusting the contents of a page or invoking a reviewer.
  if (facts.verifiedRequest && !facts.reviewOnly && neverAskDecision({ ...action, contaminated: false }).allow) return 'allow'
  if (mode === 'auto') return 'review'
  if (facts.reviewOnly || !neverAskDecision(action).allow) return 'ask'
  return 'allow'
}
