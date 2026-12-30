// Tipi condivisi — groups. Riesportati da src/shared/types.ts.

// ---- gruppi (fase 10, T7) ----

/**
 * Chi ha scritto un messaggio di gruppo: l'utente, un bot o una riga di
 * sistema. Q4 (fase squadra): 'relay' è lo scambio 1-a-1 tra bot mostrato
 * nella timeline (SOLA visualizzazione), 'artifact' le card che si aprono
 * (documenti e file della cartella condivisa) — non svegliano mai nessuno.
 */
export type GroupAuthorKind = 'user' | 'agent' | 'system' | 'relay' | 'artifact'

/**
 * Q1 (fase squadra): l'autonomia della squadra — 'ask' chiede tutto, 'box'
 * libera nel computer isolato (default), 'box_review' aggiunge il revisore
 * per le azioni del browser. I turni SENZA squadra seguono le impostazioni
 * globali come oggi.
 */
export type GroupAutonomy = 'ask' | 'box' | 'box_review'

/**
 * Un gruppo di bot con l'utente (fase 10): stanza di chat con fino a 10 bot;
 * l'utente ne è sempre membro. Il coordinatore (obbligatorio dalla 16b, S1.1)
 * è uno dei bot.
 */
export interface GroupInfo {
  id: number
  name: string
  /** scopo e regole del gruppo (la "description" della room di Grok) */
  description: string
  createdBy: string
  coordinatorId: string | null
  /** i membri BOT (l'utente è sempre membro e non compare qui) */
  members: Array<{ agentId: string; name: string; coordinator: boolean }>
  createdAt: number
  /** fase 16b (S2): l'attività recente per l'ordinamento della barra (null se vuota) */
  lastMessageAt: number | null
  /** Q1 (fase squadra): l'autonomia della squadra */
  autonomy: GroupAutonomy
  /** K2 (fase team-bot): quando il team è stato archiviato (null = attivo) */
  archivedAt?: number | null
  /** K2 (fase team-bot): quando il team è stato eliminato (null = non eliminato; recuperabile 30 giorni) */
  deletedAt?: number | null
  /** The icon and color of the team. Missing or null = the people icon, no color */
  icon?: import('../team-look').TeamIcon | null
  color?: import('../team-look').TeamColor | null
  /** 1 = a bot wrote in the team and the person has not looked yet */
  unread?: number
}

/**
 * Q2 (fase squadra): una card pendente della coda «Da approvare» della
 * squadra — la frase è quella della card di oggi, il perché dice perché
 * chiede (contaminato, revisore in dubbio, insieme fisso).
 */
export interface SquadPendingApprovalInfo {
  memberModel?: boolean
  delegatedRoutine?: boolean
  agentId: string
  agentName: string
  approvalId: string
  tool: string
  phrase: string
  /** The command to approve, whole: the phrase alone may not name it. */
  command?: string
  category: 'dati-tuoi' | 'pagamento' | 'invio' | 'sito-interattivo' | 'mac' | 'squadra' | 'altro'
  why: 'contaminato' | 'revisore' | 'fisso' | null
  when: number
  fromSubagent: boolean
}

/**
 * A1 (fase centro-autorizzazioni): una richiesta pendente del centro «Da
 * approvare» — chi chiede (il padre, se è un sottoagente), la squadra quando
 * c'è, la categoria e il perché della card di oggi. Il centro è una VISTA:
 * decidere passa da approvals:resolve come in chat.
 */
export interface ApprovalsCenterRow {
  /** chi ha fatto nascere la richiesta (il FIGLIO se è un sottoagente) */
  agentId: string
  agentName: string
  /** il sottoagente: il bot mostrato è il padre, «tramite un sottoagente» */
  parentId: string | null
  parentName: string | null
  fromSubagent: boolean
  /** il bot del gruppo: il padre per i sottoagenti, l'agente stesso altrimenti */
  botId: string
  botName: string
  /** la squadra: dal marcatore della card se c'è, altrimenti dalla squadra
   *  del padre se è unica; altrimenti null (bot singolo) */
  squad: { id: number; name: string } | null
  approvalId: string
  /** l'entry della card (per le bozze: Invia/Modifica/Rifiuta con l'agente giusto) */
  entryId: number
  tool: string
  /** la frase leggibile della card di oggi (il content dell'entry) */
  phrase: string
  category: SquadPendingApprovalInfo['category']
  why: SquadPendingApprovalInfo['why']
  when: number
  /** bozza d'invio esterno in attesa (i bottoni sono quelli della bozza) */
  isDraft: boolean
  /** l'anteprima GIÀ presente nella card — destinatario e oggetto per gli
   *  invii, URL e campi per i moduli — solo se c'è nel meta */
  preview: { to?: string; subject?: string; url?: string; origin?: string } | null
  /** A1 (fase approvazioni-chiare): il meta della card (già letto
   *  dall'indice), per le STESSE scelte della chat (approvalChoicesOf) */
  meta?: Record<string, unknown> | null
}

/**
 * A2 (fase approvazioni-chiare): una riga del REGISTRO delle approvazioni —
 * una decisione presa dall'utente (kind 'decision') o una chiamata passata
 * da sola per una grant o una regola (kind 'auto', con allowedBy).
 */
export interface ApprovalLogRow {
  kind: 'decision' | 'auto' | 'revocation' | 'draft'
  draft?: {
    entryId: number
    requestRoot: number | null
    basis: 'manual' | 'rule' | 'request' | 'unknown'
    confirmedAt: number | null
    outcome: 'uncertain' | 'confirmed' | 'refused'
    settledAt: number | null
  }
  /** Request id, auto-<entry> or revoked-<grant>. Revocations use an empty agentId for all bots. */
  key: string
  approvalId: string | null
  agentId: string
  botName: string
  /** la frase della richiesta (il content dell'entry); le auto: lo strumento */
  phrase: string
  tool: string
  /** allow | deny | expired per le decisioni; 'auto' per le passate da sole; null = riga vecchia */
  decision: 'allow' | 'deny' | 'expired' | 'auto' | 'revoked' | null
  mode: 'once' | 'turn' | 'always' | 'site' | 'server-reads' | 'mission' | 'minutes10' | null
  /** chat | center | notification | expired; null per le righe vecchie */
  via: string | null
  /** Only what went through by itself: grant <id> | rule <tool> | review (the reviewer, on your request) | rules (the reviewer, on a rule of yours) | mode (you chose not to be asked) */
  allowedBy: string | null
  at: number
  /** an expired request that can still be taken up again: its card, and what it was about */
  resume?: { entryId: number; what: string }
  /** the row of the chat it comes from, when it is still there */
  entryId?: number
  /** riga di PRIMA del registro: la UI dice «decisione precedente al registro» */
  legacy: boolean
}

/** What the chat still says of a row of the log. It is read from there and never kept in the log. */
export interface ApprovalCardInfo {
  /** what kind of thing was asked */
  category: SquadPendingApprovalInfo['category']
  /** what names it in words */
  about: {
    ui?: unknown
    mcpApp?: string
    composioAction?: unknown
    browserAsk?: { kind?: string; name?: string }
    message?: { channel?: string; to?: string }
    /** the page, the file or the site it was about */
    target: string
  }
  /** the text that was asked for, as it was */
  exact?: string
}

/** Un messaggio di gruppo come lo vede la UI. */
export interface GroupMessageInfo {
  packet?: import('../attachments').Packet
  privateReply?: boolean
  mission?: MissionInfo
  id: number
  groupId: number
  /** 'relay'/'artifact' sono righe di sola visualizzazione: il testo è un payload JSON */
  authorKind: GroupAuthorKind
  authorId: string | null
  authorName: string
  text: string
  replyTo: number | null
  createdAt: number
  /** fase 16b (S1.2): è il riepilogo di chiusura del coordinatore */
  summary: boolean
  /** it belongs to what the user and this bot say to each other beside the team chat */
  direct?: string
  /** the work this bot message belongs to, for its cost */
  work?: string
}

export interface MissionDocument {
  name: string
  sha256: string
  unit: 'line' | 'page'
  position: number
}
export type DocumentCheck = { token: string; document: MissionDocument } | { error: 'missing' | 'invalid' }

export interface MissionSourceInput {
  /** Zero-based index in the saved criteria. null applies to the whole delivery. */
  criterion: number | null
  citation: string
  excerpt?: string
  documentToken?: string
}

export interface MissionSource {
  criterion: number | null
  citation: string
  excerpt: string | null
  document: MissionDocument | null
}

export type MissionEvidence = MissionSource & { citationMissing: boolean; excerptMissing: boolean }

export interface QualityCheck {
  criterion: number
  status: 'issue' | 'supported' | 'uncertain'
  evidence: string
  reason: string
}

export interface MissionDecision {
  criterion: number
  kind: 'manual' | 'dispute'
  evidence: string
  reason: string
  decidedAt: number
}

export type MissionCommand =
  | { action: 'reassign'; root: number; message: number; from: string; member: string }
  | { action: 'escalate'; root: number; member: string; providerId: string; model: string; allow: boolean }
  | { action: 'recover'; root: number; message: number }
  | { action: 'resolve-check'; root: number; version: number; criterion: number; evidence: string; reason: string }
  | { action: 'inspect'; root: number; version: number }
  | { action: 'propose'; allowSpecialists?: boolean; objective: string; sources?: MissionSourceInput[]; citation?: string; excerpt?: string; documentToken?: string; criteria: string[] }
  | { action: 'confirm-plan'; root: number; plan: string }
  | { action: 'start'; allowSpecialists?: boolean; objective: string; sources?: MissionSourceInput[]; citation?: string; excerpt?: string; documentToken?: string; criteria: string[]; plan?: string }
  | { action: 'pause' | 'resume' | 'cancel'; root: number }
  | { action: 'revise'; root: number; version: number; targets?: number[]; feedback: string; plan?: string; checked?: boolean[] }
  | { action: 'approve'; comparedVersion?: number; documentTokens?: (string | null)[]; documentToken?: string; root: number; version: number; checked: boolean[] }

export interface MissionCharge {
  root: number
  source: string
  agent: string | null
  provider: string
  model: string
  calls: number
  unknown: number
  cost: number | null
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
}

export interface MissionInfo {
  charges: MissionCharge[]
  /** Climbs to an approved model, with the verifiable reason. Asked means nothing left yet. */
  escalations: { member: string; providerId: string; model: string; reason: 'unavailable' | 'failed' | 'expired' | 'check'; estimate: number | null
    status: 'asked' | 'approved' | 'denied' | 'used'; cost: number | null }[]
  blockedAssignment?: { message: number; from: string; replacements: string[] }
  delegations: { member: string; status: string; expires: number; message: number }[]
  decisions: MissionDecision[]
  requiredDecisions: ('manual' | 'dispute' | null)[]
  needsInspection: boolean
  correctionsLeft: number
  quality: { checks: QualityCheck[]; mode: 'calculations' | 'model' | 'failed' | 'pending' } | null
  sources: MissionEvidence[]
  citation: string | null
  specialistCount: number
  citationMissing: boolean
  excerpt: string | null
  excerptMissing: boolean
  document: MissionDocument | null
  reviewedCriteria: boolean[] | null
  revisionTargets: number[] | null
  comparison: {
    version: number
    before: string
    unchanged: boolean
    preserved: number[]
    changedEvidence: number[]
    removedNumbers: string[]
    needsReview: boolean
  } | null
  candidate?: { message: number; text: string }
  unboundPlan?: boolean
  plan: string | null
  feedback: string | null
  root: number
  coordinator: string
  criteria: string[]
  state: 'planning' | 'plan-review' | 'working' | 'paused' | 'cancelled' | 'review' | 'incomplete' | 'accepted' | 'revised'
  version: number
  previous: number | null
  cost: number | null
  calls: number
  unknown: number
  result: string | null
}

/** One action of a member, as it was recorded. The person reads it as a phrase, never as raw text. */
export interface MemberWorkStep {
  tool: string
  /** a file, an address or a control; empty for a command */
  target: string
  app?: string
  args?: string
  /** what a browser action was done on, by the name the page gives it */
  label?: string
  at: number
  /** null while it is going on, or when the job stopped before its result */
  doneAt: number | null
  failed: boolean
  /** given up by the person: it did not run, whatever the job does next */
  stopped?: true
}

/** One job of a member for a team. */
export interface MemberWork {
  key: string
  /** the message of the team that opened it, when there is one */
  message: number | null
  /** null until the first line of the job is written: how long it has been going on is the time since then */
  startedAt: number | null
  /** the last thing written; null while it is going on */
  endedAt: number | null
  running: boolean
  steps: MemberWorkStep[]
}
