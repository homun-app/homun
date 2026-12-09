// Tipi condivisi — approvals. Riesportati da src/shared/types.ts.

// ---- Approvazioni ----

/**
 * Fase impostazioni (I4): il modo delle approvazioni, la prima scelta della
 * pagina. 'ask' = la politica di oggi (card per ciò che cambia qualcosa);
 * 'auto' = l'auto-revisione di oggi (autoReview.enabled === true);
 * 'never' = ogni ask del gate parte, tranne le esclusioni fisse (vedi
 * neverAskDecision in auto-review.ts). Setting approvals.mode.
 */
export type ApprovalsMode = 'ask' | 'auto' | 'never'

export interface Approval {
  id: string
  agentId: string
  tool: string
  input: Record<string, unknown>
  status: 'pending' | 'allowed' | 'denied' | 'expired'
  createdAt: number
}

// ---- auto-review delle approvazioni (fase 8, §3bis L5) ----

/**
 * Regole di auto-review in linguaggio naturale (due liste, come l'originale):
 * "Continua da solo quando l'azione rispetta queste regole" /
 * "Fermati e chiedimi sempre quando…". Un modello piccolo giudica le azioni
 * che il gate deterministico segna "ask"; può SOLO trasformare ask in allow.
 */
export interface AutoReviewSettings {
  enabled: boolean
  allowRules: string[]
  blockRules: string[]
  providerId: string | null
  model: string | null
}

export const DEFAULT_AUTO_REVIEW: AutoReviewSettings = {
  enabled: false,
  allowRules: [],
  blockRules: [],
  providerId: null,
  model: null
}

/**
 * Fase impostazioni (I4): autoReview.enabled è DERIVATO dal modo
 * (approvals.mode === 'auto'): la UI scrive entrambi, il motore continua a
 * leggere cfg.enabled come sempre. Senza approvals.mode (dati di ieri) il
 * modo si ricava da enabled — compatibilità in lettura.
 */
export function approvalsModeOf(autoReview: AutoReviewSettings, mode: ApprovalsMode | undefined): ApprovalsMode {
  if (mode === 'ask' || mode === 'auto' || mode === 'never') return mode
  return autoReview.enabled ? 'auto' : 'ask'
}
