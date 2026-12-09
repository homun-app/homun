// Tipi condivisi — templates. Riesportati da src/shared/types.ts.

import type { Localized } from './messages'
import type { RoutineTrigger } from './routines'

// ---- template dei bot (fase 7, §3ter T4 + Appendice A) ----

/**
 * Un template di bot: routine (solo trigger schedule), connettori consigliati,
 * memorie (regole operative atomiche e datate) e skill. Il JSON vive in
 * src/main/templates/<id>.json, validato da validateTemplate all'avvio.
 */
export interface BotTemplate {
  id: string
  /** fase 17c (C5): campi bilingui — la galleria usa la lingua dell'interfaccia, l'installazione quella dell'utente */
  name: Localized
  description: Localized
  avatar: string
  roles: Localized[]
  routines: Array<{
    name: Localized
    slug: string
    description: Localized
    content: Localized
    trigger: RoutineTrigger
    /** domande da fare all'utente a fine kickstart (fuso orario, soglie, …) */
    askUserFor: string[]
  }>
  connectors: Array<{ connectorId: string; why: string }>
  memories: Array<{ content: string; created_at: string }>
  skills: Array<{ name: string; description: string; content: string }>
}

/** Un template come lo vede la UI. */
export type TemplateInfo = BotTemplate
