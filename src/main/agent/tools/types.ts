// Tool del daemon — i tipi condivisi dai tool (result e contesto del turno).
// tools.ts unisce le definizioni di tutte le famiglie e le chiama dallo switch di executeTool.

export interface ToolExecResult {
  output: string
  meta: Record<string, unknown>
  images?: string[]  // base64 (png/jpeg/gif/webp) per modelli vision
}

/** Contesto del turno in cui gira il tool (correzione A5): chi ha aperto il turno. */
export interface ToolTurnContext {
  readOnce?: () => Promise<string>
  reserveDraft?: () => void
  draftRoute?: import('../../mcp/draft-route').DraftRoute
  localGrantCurrent?: () => boolean
  readingPage?: import('../../../shared/types').ReadingPageMeta
  connectorCatalog?: readonly { name: string }[]
  keepConnectorText?: (text: string, start: number) => void
  saveDocument?: (write: () => import('../library').LibraryOp<import('../library').DocumentWriteResult>) =>
    import('../library').LibraryOp<import('../library').DocumentWriteResult>
  turnInitiator?: string
  /** run-command: the permission given holds only inside the confinement */
  confined?: boolean
  /** nobody is watching this turn (a routine, or work it started) */
  automatic?: boolean
  /** the team this turn belongs to, when it does */
  squadId?: number
  /** fase cartelle-mac (CM5): le cartelle concesse per questo turno («Solo questa volta»), in memoria: cerca_file e leggi_file le vedono come collegate */
  turnFolders?: string[]
  /** fase memoria-engramma (M3): l'id dell'entry che apre il turno (source homun:chat/<bot>/<entry>) */
  turnEntryId?: number
  /** fase memoria-engramma (M8): il turno ha gli strumenti della storia (turni privati, mai gruppi e figli) */
  historyTools?: boolean
  /** fase 8 (correzione B3): il turno gira nel sotto-transcript di questo task (dentro un task si chiude SOLO quello). */
  taskId?: number
  taskChoice?: { visible: readonly number[]; requested: readonly number[] }
  /** fase 14 (punto 6): il turno è contaminato (web/email/MCP letti) — le scritture in libreria diventano tainted. */
  contaminated?: boolean
  /** fase 14 (punto 6): il turno è nato da un messaggio diretto dell'utente (solo una sua scrittura pulita toglie tainted). */
  userTurn?: boolean
  /**
   * M3 (fase 0.3.1001): il turno è aperto da un messaggio diretto dell'utente
   * (niente initiator, non automatico, non contaminato) — solo qui
   * update_state create activate:true crea la routine GIÀ ATTIVA dopo la
   * card. Altrove activate è ignorato e la routine nasce in pausa.
   */
  routineActivateOk?: boolean
  /** a team turn that has read only the user's words: a correction to the work holds, and nothing else opens */
  correctionOk?: boolean
  applyDeliveryZone?: (owner: string, input: Record<string, unknown>) => boolean
  applyMemberModel?: (owner: string, input: Record<string, unknown>) => Promise<boolean>
  approvedRoutine?: import('../delegated-routine').RoutineProposal
}
