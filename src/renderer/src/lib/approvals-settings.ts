// La pagina Approvazioni mostra il modo che vale DAVVERO: si scrive, poi si rilegge. Se la scrittura
// fallisce lo si dice; se non si riesce nemmeno a rileggere non si mostra nessun modo.
import type { ApprovalsMode, AutoReviewSettings } from '../../../shared/types'
import { DEFAULT_AUTO_REVIEW, approvalsModeOf } from '../../../shared/types'
import { saveApprovalsChoice, type SettingsAccess } from './guide-steps'

export interface ApprovalsView {
  /** il modo attivo; null se non si è potuto leggere */
  mode: ApprovalsMode | null
  cfg: AutoReviewSettings | null
  error: 'save' | 'load' | null
}

export async function readApprovals(settings: SettingsAccess): Promise<ApprovalsView> {
  try {
    const stored = await settings.get('autoReview', DEFAULT_AUTO_REVIEW) as AutoReviewSettings
    const cfg = { ...DEFAULT_AUTO_REVIEW, ...stored }
    // I4.1: senza approvals.mode (dati di ieri) il modo nasce da enabled
    return { cfg, mode: approvalsModeOf(cfg, await settings.get('approvals.mode', undefined) as ApprovalsMode | undefined), error: null }
  } catch {
    return { cfg: null, mode: null, error: 'load' }
  }
}

const writeThenRead = async (write: () => Promise<unknown>, settings: SettingsAccess): Promise<ApprovalsView> => {
  const saved = await write().then(() => true, () => false)
  const now = await readApprovals(settings)
  return saved || now.error ? now : { ...now, error: 'save' }
}

export const changeApprovalsMode = (mode: ApprovalsMode, settings: SettingsAccess): Promise<ApprovalsView> =>
  writeThenRead(() => saveApprovalsChoice(mode, settings, DEFAULT_AUTO_REVIEW), settings)

export const changeApprovalsRules = (next: AutoReviewSettings, settings: SettingsAccess): Promise<ApprovalsView> =>
  writeThenRead(() => settings.set('autoReview', next), settings)
