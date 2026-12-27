// OA3 (fase onboarding-a): le parti PURE dei passi della guida. Il passo
// autorizzazioni offre «Chiedi prima» e «Automatico» (approvals.mode):
// «Automatico» ha bisogno del modello — il revisore che decide se un'azione
// può passare da sola È un modello — senza modello la scelta resta spenta,
// con la riga che dice perché («Serve un modello»).
import type { AutoReviewSettings } from '../../../shared/types'
export interface ApprovalChoice {
  id: 'ask' | 'auto'
  enabled: boolean
  /** perché la scelta è spenta (solo quando lo è) */
  hint?: string
}

/** Le due scelte del passo autorizzazioni, in ordine fisso. */
export function approvalsChoices(modelReady: boolean): ApprovalChoice[] {
  return [
    { id: 'ask', enabled: true },
    { id: 'auto', enabled: modelReady, ...(modelReady ? {} : { hint: 'Serve un modello' }) }
  ]
}

/**
 * Scrive la scelta dei permessi. approvals.mode comanda (e senza, vale autoReview.enabled): si parte
 * sempre da «ask» e «auto» arriva per ultimo, così una scrittura che fallisce a metà non lascia mai
 * il bot libero di agire mentre la guida dice che la scelta non è salvata.
 */
export async function saveApprovalsChoice(
  mode: 'ask' | 'auto',
  settings: { get(key: string, fallback: unknown): Promise<unknown>; set(key: string, value: unknown): Promise<unknown> },
  fallback: AutoReviewSettings
): Promise<void> {
  const cfg = await settings.get('autoReview', fallback) as AutoReviewSettings
  await settings.set('approvals.mode', 'ask')
  await settings.set('approvals.modeSet', true)
  await settings.set('autoReview', { ...cfg, enabled: mode === 'auto' })
  if (mode === 'auto') await settings.set('approvals.mode', 'auto')
}
