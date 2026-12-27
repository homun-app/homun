// Tipi condivisi — permissions. Riesportati da src/shared/types.ts.

// ---- Permessi (replica del modello originale always_allow | needs_approval | blocked) ----
/**
 * Who a standing consent for a Mac command covers. The plain scopes hold only
 * while the person is in the chat; '-routines' adds the work nobody is watching.
 */
export type GrantScope = 'bot' | 'all' | 'bot-routines' | 'all-routines'
export const grantScopeOf = (value: unknown): GrantScope =>
  value === 'all' || value === 'bot-routines' || value === 'all-routines' ? value : 'bot'

/** A consent given in chat before routines had their own, with the routines that have used it. */
export interface RoutineConsent {
  id: number
  target: string
  /** null: every bot */
  agentId: string | null
  routines: Array<{ agentId: string; title: string }>
}

export type PermissionMode = 'always_allow' | 'needs_approval' | 'blocked'

export interface PermissionRule {
  tool: string          // nome tool o '*'
  pattern: string       // prefisso comando/percorso o '*'
  mode: PermissionMode
}

export interface PermissionsConfig {
  default: PermissionMode
  rules: PermissionRule[]
}
