// Tipi condivisi — box. Riesportati da src/shared/types.ts.

import type { BuildProgress } from '../../main/sandbox/build-progress'
import type { BoxSetupRowId } from '../box-setup-plan'

/** Lo stato dello schermo di un bot per la UI (fase 19a, RPC screen:status). */
export interface ScreenStatus {
  /** il browser principale del bot (col desktop) è attivo? */
  browser: 'running' | 'stopped'
  /** l'utente ha in questo momento il controllo dello schermo del bot */
  control: boolean
  /** richiesta di presa di controllo in attesa (scade dopo 30 minuti) */
  takeoverPending: { reason: string } | null
  /**
   * Fase pagine (G3): lo schermo è in uso (vista/controllo aperti o richiesta
   * in attesa) — il timer di inattività del browser è sospeso.
   */
  held?: boolean
}

/**
 * CC2 (fase computer-card): lo stato del BOX, il computer Linux del bot dove
 * girano comandi, file e browser. Lo tiene il daemon (box-runtime.ts) e lo
 * manda alla UI con l'evento `box` (solo al cambio) e la RPC `box:runtime`.
 */
export interface BoxRuntime {
  /**
   * running: il box gira · stopped: c'è ma non gira · missing: non c'è più ·
   * unknown: non ancora letto (o lettura caduta: non si indovina MAI).
   */
  state: 'running' | 'stopped' | 'missing' | 'unknown'
  /** quando è entrato in questo stato (ms dall'epoch). */
  since: number
  /** The bots' network fell while the computer was on. Absent when all is well. */
  network?: BoxNetworkIssue
}

/** Why the bots' network is down and what Homun is doing about it. */
export type BoxNetworkIssue =
  /** somebody is working: nothing gets stopped, the repair starts afterwards */
  | { kind: 'waiting' }
  | { kind: 'repairing' }
  /** the repair would also stop these containers: the person decides */
  | { kind: 'consent'; others: string[] }
  | { kind: 'failed' }

// ---- fase 19b (T3/T4): i file e l'attività del computer del bot ----

/** Una voce dell'elenco della vista File. */
export interface FileEntry {
  name: string
  kind: 'dir' | 'file' | 'link'
  size: number
  /** mtime in ms dall'epoch */
  mtime: number
}

/** Il risultato di files:list (path relativi alla radice del box). */
export interface FilesListResult {
  path: string
  entries: FileEntry[]
  truncated: boolean
  /** col path vuoto: la home del bot del pannello (la UI apre lì) */
  home?: string
}

/** Il risultato di files:read: anteprima testo, immagine, binario o troppo grande. */
export type FilesReadResult =
  | { kind: 'text'; content: string }
  | { kind: 'image'; mime: string; base64: string }
  | { kind: 'binary'; size: number }
  | { kind: 'too-large'; size: number }

/** Il risultato di files:import (exists: la UI chiede «Sostituire?»). */
export type FilesImportResult =
  | { ok: true; name: string; bytes: number }
  | { ok: false; reason: 'exists'; name: string }

/** Una voce del feed «Attività» (fase 19b, T4.2). */
export interface ActivityItem {
  id: string
  source: 'shell' | 'action'
  agentId: string
  agentName: string
  actor: 'bot' | 'user'
  kind: 'shell' | 'write_file' | 'copy_in' | 'copy_out' | 'upload' | 'download'
  /** il comando o il path, troncato a 500 caratteri */
  text: string
  /** descrizione breve del comando scritta dal modello (C1); null per vecchi comandi e azioni sui file */
  description: string | null
  status: 'running' | 'done' | 'killed' | 'lost' | 'expired' | 'ok' | 'error'
  exitCode: number | null
  bytes: number | null
  startedAt: number
  finishedAt: number | null
}

/**
 * Fase pagine (G2/G6): la pagina della libreria che l'utente sta leggendo
 * quando manda un messaggio. Sta nel meta dell'entry utente (mai nel testo):
 * la storia del modello la traduce nella riga di contesto.
 * Ritocchi (P1): questo è il meta RISOLTO DAL DAEMON (titolo di libreria
 * ripulito); il renderer non lo costruisce più — manda solo ReadingPageRef.
 */
export interface ReadingPageMeta {
  id: string
  title: string
  version: number
}

/**
 * Fase pagine · ritocchi (P1): quello che manda il renderer per la pagina
 * aperta — SOLO l'identità. Il titolo non è testo fidato (lo scrive il bot):
 * lo risolve il daemon dalla voce della libreria, insieme alla versione.
 */
export interface ReadingPageRef {
  id: string
  version: number
}

/** Una riga di «Spazio su disco» (BX3): la dimensione e se l'azione è distruttiva. */
export interface DiskSpaceRow {
  id: 'box-image' | 'box-files' | 'reclaimable' | 'model' | 'memory-model'
  bytes: number | null
  destructive: boolean
}

/**
 * Lo stato del motore del box (BX4), per la riga «Computer dei bot» — e,
 * da fase avviso-motore (AM2), per l'avviso del pannello del bot, che legge
 * solo questa RPC (prima guardava Docker da solo: box:docker-status).
 */
export interface EngineStatusInfo {
  setting: 'auto' | 'apple-container' | 'docker' | 'wslc'
  chosen: string | null
  appleState: 'unsupported' | 'not-installed' | 'stopped' | 'kernel-missing' | 'ready'
  /** The Linux containers of Windows. Only on Windows: its presence tells the interface which words to use. */
  wslcState?: 'unsupported' | 'not-installed' | 'ready'
  dockerRunning: boolean
  /** M10 (fase 0.3.1001): il prefisso dei nomi del box di prova è PRESENTE e non valido (riga nel pannello del bot: la sandbox non parte). */
  testPrefixInvalid: boolean
}

// ---- La preparazione del computer del bot (OB1, fase onboarding-b) ----

/** Le fasi della preparazione: una macchina a stati riprendibile. */
export type BoxSetupPhase =
  | 'idle'
  | 'checking-space'
  | 'downloading'
  | 'verifying'
  | 'awaiting-installer'
  | 'starting-service'
  | 'installing-kernel'
  | 'building-image'
  | 'ready'
  | 'error'
  | 'cancelled'

/** L'errore della preparazione: la fase di colpa, il codice, il messaggio in parole. */
export interface BoxSetupError {
  phase: BoxSetupPhase
  code: string
  message: string
}

/**
 * Lo stato della preparazione, persistito nel setting `box.setup` e portato
 * alla UI dall'evento `box-setup` (RPC box:setup-state).
 */
export interface BoxSetupState {
  phase: BoxSetupPhase
  /** i byte scaricati e il totale (fase downloading) */
  bytes: number | null
  total: number | null
  /**
   * OBD3 (fase onboarding-b-dettagli): il progresso del build dell'immagine,
   * STRUTTURATO (parseBuildProgress): attività e numeri, mai testo di comandi.
   */
  buildPhase: BuildProgress | null
  /** l'errore in parole (fase error) */
  error: BoxSetupError | null
  startedAt: number | null
  /** la stima di quanto spazio serve (per «circa N GB» calcolato, mai inventato) */
  neededBytes: number
  /**
   * OBD2 (fase onboarding-b-dettagli): le righe SALTATE (non fatte: non
   * servivano — lo strumento c'era già). Uno stato persistito vecchio senza
   * il campo si legge come [].
   */
  skipped: BoxSetupRowId[]
  /** OBD3: quando è cominciata la fase CORRENTE (per «da N min», scritto a ogni cambio di fase) */
  phaseStartedAt: number | null
  /** Only on Windows: fewer steps, and the words of Microsoft instead of those of Apple. */
  system?: 'windows'
}

/** La risposta di box:disk-space (BX3): righe, byte liberi e margine. */
export interface DiskSpaceInfo {
  engine: string
  rows: DiskSpaceRow[]
  freeBytes: number | null
  marginBytes: number
}
