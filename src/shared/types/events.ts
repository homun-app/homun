// Tipi condivisi — events. Riesportati da src/shared/types.ts.

import type { TranscriptEntry } from './messages'
import type { AgentStatus } from './agent'
import type { OnboardingStatus } from './onboarding'
import type { Approval } from './approvals'
import type { BoxSetupState, ScreenStatus, BoxRuntime } from './box'

// ---- Eventi main → renderer ----
export type SandbotEvent =
  /** `groupId`: a turn in that team; `direct`: in the chat with this bot beside it */
  | { type: 'prompt-context'; agentId: string; providerId: string; model: string; input: number | null; limit: number | null; groupId?: number; direct?: boolean }
  /** End a wait without implying delivery or adding an unread entry. */
  | { type: 'queue-closed'; agentId: string; jobId: number }
  | { type: 'entries'; agentId: string; entries: TranscriptEntry[] }
  | { type: 'delta'; agentId: string; entryId: number; text: string; reasoning?: boolean }
  // fase risposta (R6): la risposta in diretta dei turni in chat privata — il
  // testo accumulato della chiamata in corso (text '' = fine della diretta:
  // consegnata come risposta o tornata riga di lavoro)
  | { type: 'live-reply'; agentId: string; entryId: number; text: string }
  | { type: 'status'; agentId: string; status: AgentStatus }
  | { type: 'agents' }
  // OA1 (fase onboarding-a): il daemon ha deciso lo stato dell'onboarding —
  // needed false significa «niente guida» (finestra normale), true «guida».
  // OA2: l'evento porta anche lo stato della guida e la sequenza dei passi
  | { type: 'onboarding' } & OnboardingStatus
  | { type: 'approval'; agentId: string; approval: Approval }
  | { type: 'open-agent'; agentId: string }
  /** SV4 (fase schermo-vivo): la finestra PiP è cambiata (id del bot o null) */
  | { type: 'pip'; agentId: string | null }
  /** SV4/U3: «Riporta in Homun» dalla PiP — primo piano, scheda Computer del bot */
  | { type: 'open-computer'; agentId: string }
  // residuo fase 4 (0b): il client del daemon si è RICONNESSO dopo una
  // disconnessione — la UI ricarica agenti ed entry (il transcript può essere
  // cambiato mentre eravamo sconnessi)
  | { type: 'reconnected' }
  // fase 5: lo stato di un connettore è cambiato (connesso, needs_auth, …) —
  // la vista "Connetti app" ricarica il catalogo
  | { type: 'connectors' }
  // fase 6 (§3bis L9): il turno è finito con un messaggio visibile (done) o
  // l'agente aspetta l'utente (needs-input: ask_user, approval, bozza) — la
  // decisione se notificare (soppressioni) sta nel daemon.
  // fase 16b (S1.2): openGroupId dice che il click apre la SQUADRA, non la
  // chat privata del bot (riepilogo del coordinatore pubblicato nel gruppo)
  | { type: 'agent-notify'; agentId: string; kind: 'done' | 'needs-input'; preview: string; at: number; openGroupId?: number; /** A4: la card che aspetta (notifica raggruppata del centro) */ approvalId?: string }
  // fase 16b (S1.2/S5): apri la squadra (notifica del riepilogo, deep link)
  | { type: 'open-group'; groupId: number }
  // A4 (fase centro-autorizzazioni): apri il centro «Da approvare», su una
  // richiesta precisa quando c'è (click sulla notifica raggruppata)
  | { type: 'open-approvals'; approvalId: string | null }
  // fase 8 (§3bis L7): lo stato di un task è cambiato — la card in chat e la
  // sidebar (task in corso) si aggiornano
  | { type: 'tasks' }
  // fase 8 (§3bis L7): stato live — quale tool sta girando nel turno dell'agente
  // V5 (prova vera): app = nome umano del server MCP, args = i SOLI NOMI
  // delle azioni degli strumenti meta di Composio (mai i valori)
  | { type: 'activity'; agentId: string; activity: { tool: string; target: string; app?: string; args?: string } | null }
  // GC6.1 (fase guida-correzioni): il modello principale o i provider sono
  // cambiati (guida, Impostazioni, modello integrato pronto) — lo store del
  // renderer ricarica provider e models.main senza ricaricare la finestra
  | { type: 'models' }
  // OB1 (fase onboarding-b): la preparazione del computer del bot è andata
  // avanti (fase, byte, errore): la guida e le Impostazioni aggiornano la
  // lista d'avanzamento SENZA ricaricare (la lezione di GC6.1)
  | { type: 'box-setup'; setup: BoxSetupState }
  // fase 10: i messaggi o i membri di un gruppo sono cambiati (sidebar + vista gruppo)
  | { type: 'groups' }
  // fase 12: lo stato di un sottoagente di questo padre è cambiato (card + pannello)
  | { type: 'subagents'; parentId: string }
  // fase 19a (V3.4): lo stato dello SCHERMO di un bot è cambiato (browser
  // aperto/chiuso, controllo attivo, richiesta di presa di controllo in attesa)
  | { type: 'screen'; agentId: string; status: ScreenStatus }
  // CC2 (fase computer-card): lo stato del BOX — il computer del bot — è
  // CAMBIATO (ensure riuscito, stop esplicito, lettura del daemon). La card
  // «Computer» lo mostra; l'evento parte SOLO al cambio
  | { type: 'box'; runtime: BoxRuntime }
  // fase 19b (T4.1): una nuova riga di computer_actions o un cambio di stato
  // di shell_jobs — il feed «Attività» e la vista File del PROPRIETARIO
  // ricaricano (niente payload pesante: la UI legge quello che serve)
  | { type: 'computer-activity'; ownerId: string }
  // fase memoria-engramma (M5/M6): l'avanzamento dei lavori lunghi della
  // memoria — l'indicizzazione iniziale delle conversazioni (story-backfill)
  // e il download del modello (model-pull, in byte). Niente contenuti.
  | { type: 'memory'; phase: 'story-backfill' | 'model-pull'; done: number; total: number; finished?: boolean; error?: string }
