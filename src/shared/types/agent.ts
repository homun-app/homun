// Tipi condivisi — agent. Riesportati da src/shared/types.ts.

import type { ThinkingSetting } from './models'

export type AgentStatus = 'offline' | 'idle' | 'thinking' | 'running' | 'paused-for-approval'

// ---- fase 16: aspetto della mascotte (le 5 famiglie scelte, 7 colori) ----

/** Le 5 famiglie di mascotte portate dal design Lovable (le 4 d'archivio no). */
export type BotFamily = 'h-creature' | 'h-robo' | 'h-device' | 'jelly' | 'pixel'

/** I colori della mascotte come TOKEN ('c3' → var(--bot-c3)): mai nomi CSS nel db. */
export type BotColor = 'c1' | 'c2' | 'c3' | 'c4' | 'c5' | 'c6' | 'c7'

/** L'aspetto di un bot (JSON nella colonna agents.avatar; NULL = predefinito). */
export interface AgentAvatar {
  family: BotFamily
  color: BotColor
}

/** fase cartelle-mac (CM1): il permesso del bot su una cartella del Mac collegata */
export type AgentFolderMode = 'read' | 'write'

/**
 * fase cartelle-mac (CM1): una cartella del Mac collegata al bot. `path` è il
 * percorso REALE e canonico (symlink risolti); `name` e `shortPath` (con ~ per
 * la casa) sono per l'interfaccia.
 */
export interface AgentFolderInfo {
  path: string
  name: string
  shortPath: string
  mode: AgentFolderMode
  addedAt: number
}

export interface Agent {
  importedRole?: boolean
  /** A missing override inherits the account's approval mode. */
  approvalMode?: import('./approvals').ApprovalsMode | null
  defaultApprovalMode?: import('./approvals').ApprovalsMode
  /** Jobs it handed over that are still going on: it is at work even when its chat is free. */
  openJobs?: number
  id: string
  name: string
  description: string
  providerId: string | null
  model: string | null
  status: AgentStatus
  /** 1 = it finished with something to read and the person has not looked yet */
  unread: number
  createdAt: number
  /** fase 10: id dell'agente CREATORE (null = creato dall'utente/onboarding) */
  createdBy?: string | null
  /** fase 10: sezione della sidebar in cui raggruppare il bot (testo libero) */
  section?: string | null
  /** fase 12: il padre, se questa riga è un SOTTOAGENTE (bot figlio nascosto) */
  parentId?: string | null
  /** fase 16: aspetto scelto dall'utente (NULL = predefinito da hash dell'id) */
  avatar?: AgentAvatar | null
  /**
   * B2 (fase beta.4): il nome scritto nel dialogo «Nuovo» alla creazione —
   * update_self può cambiare il nome solo finché è ancora questo
   * (NULL = il bot non nasce dal dialogo).
   */
  birthName?: string | null
  /**
   * Fase 18b (H3): livello di ragionamento del bot. 'default' (o assente) =
   * il comportamento della 18a ESATTO; l'adattatore clampa sul modello vero.
   */
  thinking?: ThinkingSetting | null
  /**
   * K2 (fase team-bot): quando il bot è stato ARCHIVIATO (null = attivo).
   * Archiviare non cancella niente: routine in pausa, turni fermi, e
   * «Ripristina» lo riporta com'era.
   */
  archivedAt?: number | null
  /**
   * K2 (fase team-bot): quando il bot è stato ELIMINATO (null = non eliminato).
   * L'eliminazione è morbida: resta recuperabile per 30 giorni in
   * «Archiviati › Eliminati», poi la pulizia lo cancella davvero.
   */
  deletedAt?: number | null
}
