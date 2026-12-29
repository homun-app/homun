import { openChatText, openChatMeta, chatConfig, attachChatKey } from './chat-protection'
import { assertAttempt } from './attempt'
// Store persistente: SQLite via node:sqlite (nativo, zero rebuild) — transcript event-sourced
// come l'originale (CommitTranscriptEntries).
//
// Fase 2: nessuna dipendenza da electron.app — il path dei dati arriva
// dall'esterno (arg --data del daemon, env SANDBOT_DATA_DIR, o setDataDir
// chiamato dal main Electron), così lo stesso store serve app e daemon.
import { checkRevocations, trackRevocations } from './revocation-checkpoint'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { currentMission, linkUsage } from './mission-context'
import { currentWork } from './work-context'
import type { WorkCosts } from '../../shared/work-cost'
import { DeliveryWriteError, DELIVERY_DDL, deliveryTransaction, routineSourceKey, pollHistoryKey, pollReferenceKey, preserveCalendarArgs, reconcileCalendar } from './delivery'
import { JOBS_DDL } from './jobs'
// X1 (fase sicurezza-beta16): le pure dei bot rimossi (il modulo resta leggero
// e mockabile a parte: il loop lo usa dove lo store è mockato nei test)
import { agentRemoved, removedAgentRefusalOf } from './removed'
// fase 16c (C5): lo storico delle esecuzioni delle routine (Attività globale)
import { linkHeldOutput, ROUTINE_RUNS_DDL } from './routine-runs'
import { GROUPS_DDL, migrateGroupCoordinators, migrateGroupAutonomy, ensureGroupCoordinator, groupsOfMember, cancelWaitingTurns, closeAfterWaiting } from './groups'
// S1 (fase squadra-sicurezza): la durata del grant di missione (8 ore) per
// riconoscere alla migrazione i grant del formato vecchio
import { MISSION_GRANT_MS } from '../agent/squad-approvals'
import { SHELL_JOBS_DDL } from './shell-jobs'
import { COMPUTER_ACTIONS_DDL } from './computer-actions'
// PL3 (fase plugin): l'indice dell'uso degli strumenti (tabella «Collegati»)
import { TOOL_USE_DDL, recordToolUse, backfillToolUse } from './tool-use'
import { SUBAGENTS_DDL } from './subagents'
import { AGENT_FOLDERS_DDL, clearAgentFolders } from './agent-folders'
import { LIBRARY_DDL } from './library'
import type { Agent, AgentAvatar, TranscriptEntry, PermissionsConfig, RoutineTrigger, ModelUsageRow, UsageWorkCount } from '../../shared/types'
// fase 17c (C3): l'UiText del rifiuto per la UI (foglie shared, nessun ciclo)
import { ui } from '../../shared/ui-text'
import { UI } from '../../shared/ui-messages'

let _dir: string | null = null
let profileDir: string | undefined

/** Sostituisce la directory dati (main Electron: userData/data). */
export function setDataDir(dir: string, profile?: string): void {
  profileDir = profile
  _dir = dir
}

export function dataDir(): string {
  const dir = _dir ?? process.env.SANDBOT_DATA_DIR ?? join(homedir(), '.sandbot', 'data')
  mkdirSync(dir, { recursive: true })
  return dir
}

function open(unlocked?: {config:string, key:Buffer}): DatabaseSync {
  const db = new DatabaseSync(join(dataDir(), 'sandbot.db'))
  try {
    db.exec('PRAGMA busy_timeout = 5000')
    const config = chatConfig(db)
    if (config !== null) {
      if (!unlocked || config !== unlocked.config) throw Error('Chat locked')
      attachChatKey(db, unlocked.key)
    }
    checkRevocations(db, dataDir(), profileDir)
  } catch (error) {
    db.close()
    throw error
  }
  // fase 16b (S1.1): la connessione si registra SUBITO — le migrazioni in
  // fondo a open() chiamano funzioni di store che usano db() (per esempio
  // migrateGroupCoordinators): senza questo, quella chiamata riaprirebbe
  // open() su una SECONDA connessione, in ricorsione
  _db = db
  try {
    initializeStore(db)
    trackRevocations(db, profileDir !== undefined)
    return db
  } catch (error) {
    _db = null
    db.close()
    throw error
  }
}

function initializeStore(db: DatabaseSync): void {
  // fase 16c correzioni (R2.1): secure_delete su OGNI connessione — il DB tiene
  // dati sensibili (chiavi API prima della migrazione, segreti del vault) e
  // senza di lui SQLite lascia i byte cancellati nelle pagine e nel WAL
  db.exec(`
    PRAGMA main.journal_mode = WAL;
    PRAGMA secure_delete = ON;
    CREATE TABLE IF NOT EXISTS agents (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      provider_id TEXT,
      model TEXT,
      status TEXT DEFAULT 'offline',
      unread INTEGER DEFAULT 0,
      created_at INTEGER,
      -- K2 (fase team-bot): archiviazione ed eliminazione morbide
      archived_at INTEGER,
      deleted_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      agent_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT DEFAULT '',
      meta TEXT,
      created_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_entries_agent ON entries(agent_id, id);
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS grants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tool TEXT NOT NULL,
      target TEXT NOT NULL,
      created_at INTEGER,
      scope TEXT,
      agent_id TEXT
    );
    CREATE TABLE IF NOT EXISTS grant_revocations (
      grant_id INTEGER PRIMARY KEY,
      agent_id TEXT,
      category TEXT NOT NULL,
      at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS approvals (
      id TEXT PRIMARY KEY,
      agent_id TEXT NOT NULL,
      tool TEXT NOT NULL,
      input TEXT NOT NULL,
      status TEXT DEFAULT 'pending',
      created_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS routines (
      agent_id TEXT NOT NULL,
      title TEXT NOT NULL,
      prompt TEXT NOT NULL,
      schedule TEXT NOT NULL,
      enabled INTEGER DEFAULT 1,
      last_run INTEGER,
      created_at INTEGER,
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      description TEXT DEFAULT '',
      timezone TEXT DEFAULT '',
      provenance TEXT DEFAULT 'user',
      trigger_json TEXT,
      paused_for_away INTEGER DEFAULT 0,
      last_poll INTEGER
    );
    ${DELIVERY_DDL}
    CREATE TABLE IF NOT EXISTS outbox (
      entry_id INTEGER PRIMARY KEY,
      agent_id TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      agent_id TEXT NOT NULL,
      title TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'working',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      summary TEXT,
      untrusted INTEGER DEFAULT 0,
      automatic INTEGER DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS model_usage (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      at INTEGER NOT NULL,
      agent_id TEXT,
      provider_id TEXT NOT NULL,
      provider_kind TEXT NOT NULL,
      model TEXT NOT NULL,
      source TEXT NOT NULL,
      input INTEGER NOT NULL,
      output INTEGER NOT NULL,
      cache_read INTEGER NOT NULL DEFAULT 0,
      cache_write INTEGER NOT NULL DEFAULT 0,
      cost_usd REAL,
      work TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_model_usage_at ON model_usage(at);
    ${JOBS_DDL}
    ${ROUTINE_RUNS_DDL}
    CREATE TABLE IF NOT EXISTS routine_outputs (
      entry_id INTEGER PRIMARY KEY REFERENCES entries(id) ON DELETE CASCADE,
      job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
      attempt INTEGER NOT NULL,
      run_id INTEGER NOT NULL REFERENCES routine_runs(id) ON DELETE CASCADE,
      held_at INTEGER NOT NULL,
      released_at INTEGER,
      deferrals INTEGER NOT NULL DEFAULT 0,
      last_deferred_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_output_job ON routine_outputs(job_id);
    CREATE INDEX IF NOT EXISTS idx_output_run ON routine_outputs(run_id);
    ${GROUPS_DDL}
    ${SHELL_JOBS_DDL}
    ${SUBAGENTS_DDL}
    ${LIBRARY_DDL}
    ${COMPUTER_ACTIONS_DDL}
    ${TOOL_USE_DDL}
    ${AGENT_FOLDERS_DDL}
  `)
  if (!db.prepare("SELECT 1 FROM pragma_table_info('team_missions') WHERE name='proposal_route'").get()) {
    db.exec('ALTER TABLE team_missions ADD COLUMN proposal_route TEXT')
  }
  if (!db.prepare("SELECT 1 FROM pragma_table_info('team_missions') WHERE name='revision_targets'").get()) {
    db.exec('ALTER TABLE team_missions ADD COLUMN revision_targets TEXT')
  }
  if (!db.prepare("SELECT 1 FROM pragma_table_info('team_missions') WHERE name='plan'").get()) {
    db.exec('ALTER TABLE team_missions ADD COLUMN plan TEXT')
  }
  if (!db.prepare("SELECT 1 FROM pragma_table_info('team_missions') WHERE name='sources'").get()) {
    db.exec('ALTER TABLE team_missions ADD COLUMN sources TEXT')
  }
  if (!db.prepare("SELECT 1 FROM pragma_table_info('team_missions') WHERE name='document'").get()) {
    db.exec('ALTER TABLE team_missions ADD COLUMN document TEXT')
  }
  if (!db.prepare("SELECT 1 FROM pragma_table_info('team_missions') WHERE name='excerpt'").get()) {
    db.exec('ALTER TABLE team_missions ADD COLUMN excerpt TEXT')
  }
  if (!db.prepare("SELECT 1 FROM pragma_table_info('team_missions') WHERE name='citation'").get()) {
    db.exec('ALTER TABLE team_missions ADD COLUMN citation TEXT')
  }
  // fase 4: colonne nuove delle routine per i DB esistenti (CREATE TABLE IF
  // NOT EXISTS non le aggiunge); provenance distingue le routine dell'utente
  // da quelle create dall'agente via update_state.
  // fase 6: trigger_json (trigger esteso), paused_for_away (pausa per
  // assenza), last_poll (ultimo poll dei trigger connector_poll)
  const routineCols = db.prepare("SELECT name FROM pragma_table_info('routines')").all() as Array<{ name: string }>
  const present = new Set(routineCols.map((c) => c.name))
  for (const [col, ddl] of [
    ['description', "ALTER TABLE routines ADD COLUMN description TEXT DEFAULT ''"],
    ['timezone', "ALTER TABLE routines ADD COLUMN timezone TEXT DEFAULT ''"],
    ['provenance', "ALTER TABLE routines ADD COLUMN provenance TEXT DEFAULT 'user'"],
    ['trigger_json', 'ALTER TABLE routines ADD COLUMN trigger_json TEXT'],
    ['paused_for_away', 'ALTER TABLE routines ADD COLUMN paused_for_away INTEGER DEFAULT 0'],
    ['last_poll', 'ALTER TABLE routines ADD COLUMN last_poll INTEGER']
  ] as const) {
    if (!present.has(col)) db.exec(ddl)
  }
  // fase 8 (correzione B1): colonne dell'origine del turno che ha creato il
  // task — untrusted (altro bot o evento esterno) e automatic (routine): si
  // propagano a TUTTI i turni del task e al TASK_DONE
  const taskCols = db.prepare("SELECT name FROM pragma_table_info('tasks')").all() as Array<{ name: string }>
  const taskPresent = new Set(taskCols.map((c) => c.name))
  for (const [col, ddl] of [
    ['untrusted', 'ALTER TABLE tasks ADD COLUMN untrusted INTEGER DEFAULT 0'],
    ['automatic', 'ALTER TABLE tasks ADD COLUMN automatic INTEGER DEFAULT 0']
  ] as const) {
    if (!taskPresent.has(col)) db.exec(ddl)
  }
  // fase 10: colonne degli agents — created_by (chi ha creato il bot) e
  // section (raggruppamento della sidebar, testo libero)
  // fase 12: parent_id — un sottoagente è un BOT FIGLIO nascosto (punto 1)
  // fase 16: avatar — l'aspetto della mascotte scelto dall'utente (JSON, NULL = predefinito)
  const agentCols = db.prepare("SELECT name FROM pragma_table_info('agents')").all() as Array<{ name: string }>
  const agentPresent = new Set(agentCols.map((c) => c.name))
  for (const [col, ddl] of [
    ['created_by', "ALTER TABLE agents ADD COLUMN created_by TEXT"],
    ['section', "ALTER TABLE agents ADD COLUMN section TEXT DEFAULT ''"],
    ['role_key', 'ALTER TABLE agents ADD COLUMN role_key TEXT'],
    ['parent_id', "ALTER TABLE agents ADD COLUMN parent_id TEXT"],
    ['avatar', "ALTER TABLE agents ADD COLUMN avatar TEXT"],
    // B2 (fase beta.4): il nome scritto nel dialogo «Nuovo» — update_self può
    // cambiare il nome solo finché è ancora questo
    ['birth_name', "ALTER TABLE agents ADD COLUMN birth_name TEXT"],
    // K2 (fase team-bot): archiviato / eliminato (morbido, recuperabile 30 giorni)
    ['archived_at', 'ALTER TABLE agents ADD COLUMN archived_at INTEGER'],
    ['deleted_at', 'ALTER TABLE agents ADD COLUMN deleted_at INTEGER']
  ] as const) {
    if (!agentPresent.has(col)) db.exec(ddl)
  }
  // Snapshot all writers, including bot tools, in the same statement as the change.
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS imported_role ON agents(role_key) WHERE role_key IS NOT NULL;
    CREATE TABLE IF NOT EXISTS instruction_history (
      revision INTEGER PRIMARY KEY AUTOINCREMENT, agent_id TEXT NOT NULL,
      body TEXT NOT NULL, replaced_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS instruction_history_bot ON instruction_history(agent_id, revision);
    CREATE TRIGGER IF NOT EXISTS instructions_changed AFTER UPDATE OF description ON agents
    WHEN OLD.parent_id IS NULL AND OLD.description IS NOT NEW.description BEGIN
      INSERT INTO instruction_history(agent_id, body, replaced_at)
      VALUES (OLD.id, coalesce(OLD.description, ''), CAST(unixepoch('subsec') * 1000 AS INTEGER));
      DELETE FROM instruction_history WHERE agent_id = OLD.id AND revision IN (
        SELECT revision FROM instruction_history WHERE agent_id = OLD.id ORDER BY revision DESC LIMIT -1 OFFSET 20
      );
    END;
    CREATE TRIGGER IF NOT EXISTS instructions_removed AFTER DELETE ON agents BEGIN
      DELETE FROM instruction_history WHERE agent_id = OLD.id;
    END;
  `)
  // fase 12 (correzione J2): la colonna del SIGILLO del lotto — il lotto si
  // sveglia solo quando anche il turno del padre che l'ha creato è finito
  const subCols = db.prepare("SELECT name FROM pragma_table_info('subagents')").all() as Array<{ name: string }>
  if (!subCols.some((c) => c.name === 'sealed')) db.exec('ALTER TABLE subagents ADD COLUMN sealed INTEGER DEFAULT 0')
  if (!subCols.some((c) => c.name === 'parent_entry_id')) db.exec('ALTER TABLE subagents ADD COLUMN parent_entry_id INTEGER')
  if (!subCols.some((c) => c.name === 'mission_root')) db.exec('ALTER TABLE subagents ADD COLUMN mission_root INTEGER')
  // fase 18b (H3): il livello di ragionamento del bot ('default' = la 18a)
  if (!agentPresent.has('thinking')) db.exec("ALTER TABLE agents ADD COLUMN thinking TEXT DEFAULT 'default'")
  // fase 18b (H7): il modello PROPRIo della routine (null = quello del bot)
  const routineModelCols = db.prepare("SELECT name FROM pragma_table_info('routines')").all() as Array<{ name: string }>
  const routineModelPresent = new Set(routineModelCols.map((c) => c.name))
  for (const [col, ddl] of [
    ['provider_id', 'ALTER TABLE routines ADD COLUMN provider_id TEXT'],
    ['model', 'ALTER TABLE routines ADD COLUMN model TEXT'],
    ['thinking', 'ALTER TABLE routines ADD COLUMN thinking TEXT'],
    // Null on the rows already there: they keep the behaviour they had.
    ['catch_up_since', 'ALTER TABLE routines ADD COLUMN catch_up_since INTEGER']
  ] as const) {
    if (!routineModelPresent.has(col)) db.exec(ddl)
  }
  // The work each call belongs to. Null on the rows already there.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('model_usage') WHERE name='work'").get()) db.exec('ALTER TABLE model_usage ADD COLUMN work TEXT')
  db.exec('CREATE INDEX IF NOT EXISTS idx_model_usage_work ON model_usage(work) WHERE work IS NOT NULL')
  // fase 10 (correzione C5): il motivo di uno SKIPPED di gruppo (il giro
  // sospeso per limite d'uso del provider) vive accanto all'esito
  const turnCols = db.prepare("SELECT name FROM pragma_table_info('group_turns')").all() as Array<{ name: string }>
  if (!turnCols.some((c) => c.name === 'reason')) db.exec('ALTER TABLE group_turns ADD COLUMN reason TEXT')
  // fase 0.3.1001 (M4): lo scope delle grant (readOnly = solo le letture di
  // un server MCP, ricontrollate sulle annotazioni a ogni chiamata)
  const grantCols = db.prepare("SELECT name FROM pragma_table_info('grants')").all() as Array<{ name: string }>
  if (!grantCols.some((c) => c.name === 'scope')) db.exec('ALTER TABLE grants ADD COLUMN scope TEXT')
  // fase use-app (U3): expires_at — la scadenza dei permessi «per 10 minuti»;
  // e la rimozione dei grants di use-app per AZIONE (le nuove chiavi sono
  // app:<Nome> e url:<host>: i vecchi target davano il permesso di digitare
  // in qualunque app, Homun compreso)
  if (!grantCols.some((c) => c.name === 'expires_at')) db.exec('ALTER TABLE grants ADD COLUMN expires_at INTEGER')
  // U7 (fase prima-release): le concessioni valgono per IL BOT — agent_id
  // NULL = «tutti i bot» (le righe di oggi); i doppioni si fondono e l'indice
  // UNICO li rende impossibili in futuro
  if (!grantCols.some((c) => c.name === 'agent_id')) db.exec('ALTER TABLE grants ADD COLUMN agent_id TEXT')
  if (!grantCols.some((c) => c.name === 'routines')) {
    db.exec('ALTER TABLE grants ADD COLUMN routines INTEGER')
    // Without a routine there is nothing to keep running and nothing to ask.
    db.exec(`UPDATE grants SET routines = 0 WHERE tool = 'comando_mac' AND NOT EXISTS (
      SELECT 1 FROM routines r WHERE grants.agent_id IS NULL OR r.agent_id = grants.agent_id)`)
  }
  dedupeGrants()
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_grants_unique ON grants(tool, target, coalesce(scope,''), coalesce(agent_id,''))")
  migrateUseAppActionGrants()
  // S1 (fase squadra-sicurezza): i grant di missione col formato vecchio
  // (senza la squadra nel target) si revocano alla migrazione
  revokeLegacyMissionGrants()
  // fase use-app · ritocchi (R5): all'apertura i grant già scaduti si cancellano
  purgeExpiredGrants()
  // fase 16b (S1.2): il flag del riepilogo di chiusura del coordinatore
  const groupMsgCols = db.prepare("SELECT name FROM pragma_table_info('group_messages')").all() as Array<{ name: string }>
  if (!groupMsgCols.some((c) => c.name === 'summary')) db.exec('ALTER TABLE group_messages ADD COLUMN summary INTEGER DEFAULT 0')
  // the conversation of the user with one bot beside the team chat, and how far that bot has read it
  if (!groupMsgCols.some((c) => c.name === 'to_agent')) db.exec('ALTER TABLE group_messages ADD COLUMN to_agent TEXT')
  if (!db.prepare("SELECT 1 FROM pragma_table_info('group_cursors') WHERE name='direct_seen'").get()) db.exec('ALTER TABLE group_cursors ADD COLUMN direct_seen INTEGER NOT NULL DEFAULT 0')
  // A1 (fase centro-autorizzazioni): la tabella approvals torna a vivere come
  // INDICE delle richieste pendenti del centro — la riga punta alla ENTRY
  // della card (entry_id, chiave primaria: il costo del join è una lettura
  // per richiesta, non una passata sui transcript) e l'indice su status fa
  // sì che il costo dipenda dal numero delle richieste, non dalle chat
  const approvalCols = db.prepare("SELECT name FROM pragma_table_info('approvals')").all() as Array<{ name: string }>
  if (!approvalCols.some((c) => c.name === 'entry_id')) db.exec('ALTER TABLE approvals ADD COLUMN entry_id INTEGER')
  db.exec('CREATE INDEX IF NOT EXISTS idx_approvals_status ON approvals(status)')
  // A2 (fase approvazioni-chiare): il REGISTRO — la riga di una decisione
  // dice QUANDO (decided_at), COME (decision allow/deny/expired + mode) e DA
  // DOVE (decided_via chat/center/notification/expired). Le righe vecchie
  // restano coi campi vuoti: la UI dice «decisione precedente al registro».
  // L'indice su decided_at tiene la query del registro al costo del limite.
  for (const [col, ddl] of [
    ['decided_at', 'ALTER TABLE approvals ADD COLUMN decided_at INTEGER'],
    ['decision', 'ALTER TABLE approvals ADD COLUMN decision TEXT'],
    ['mode', 'ALTER TABLE approvals ADD COLUMN mode TEXT'],
    ['decided_via', 'ALTER TABLE approvals ADD COLUMN decided_via TEXT']
  ] as const) {
    if (!approvalCols.some((c) => c.name === col)) db.exec(ddl)
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_approvals_decided ON approvals(decided_at)')
  // A2: le chiamate passate da sole (grant o regola) si segnano nell'indice
  // dell'uso con allowed_by ('grant <id>' | 'rule <tool>'): niente tabelle
  // nuove, l'indice basta — e le letture innocue non lasciano traccia
  const toolUseCols = db.prepare("SELECT name FROM pragma_table_info('tool_use')").all() as Array<{ name: string }>
  if (!toolUseCols.some((c) => c.name === 'allowed_by')) db.exec('ALTER TABLE tool_use ADD COLUMN allowed_by TEXT')
  db.exec('CREATE INDEX IF NOT EXISTS idx_tool_use_allowed ON tool_use(allowed_by, at)')
  // Keep the same effective date and tie breakers as the bounded approval log.
  db.exec(`CREATE INDEX IF NOT EXISTS idx_approvals_log
    ON approvals(COALESCE(decided_at, created_at) DESC, id DESC)
    WHERE status IN ('allowed', 'denied', 'expired') OR decision IS NOT NULL`)
  db.exec(`CREATE INDEX IF NOT EXISTS idx_tool_use_log
    ON tool_use(at DESC, entry_id DESC) WHERE allowed_by IS NOT NULL`)
  // K2 (fase team-bot): le colonne dell'archiviazione/eliminazione morbide
  // dei team, per i DB esistenti
  const groupCols = db.prepare("SELECT name FROM pragma_table_info('groups')").all() as Array<{ name: string }>
  if (!groupCols.some((c) => c.name === 'archived_at')) db.exec('ALTER TABLE groups ADD COLUMN archived_at INTEGER')
  if (!groupCols.some((c) => c.name === 'deleted_at')) db.exec('ALTER TABLE groups ADD COLUMN deleted_at INTEGER')
  // The look of a team: existing teams have chosen nothing
  if (!groupCols.some((c) => c.name === 'icon')) db.exec('ALTER TABLE groups ADD COLUMN icon TEXT')
  if (!groupCols.some((c) => c.name === 'color')) db.exec('ALTER TABLE groups ADD COLUMN color TEXT')
  if (!groupCols.some((c) => c.name === 'unread')) db.exec('ALTER TABLE groups ADD COLUMN unread INTEGER DEFAULT 0')
  // B4 (fase b20-bug): l'archivio della LIBRERIA — la colonna `archived` di
  // library_items per i DB esistenti (CREATE TABLE IF NOT EXISTS non la
  // aggiunge). Additiva come le altre: SOLO se manca, mai DROP o ricreazioni;
  // i record di prima restano col default 0 = NON archiviati
  const libraryCols = db.prepare("SELECT name FROM pragma_table_info('library_items')").all() as Array<{ name: string }>
  if (!libraryCols.some((c) => c.name === 'archived')) db.exec('ALTER TABLE library_items ADD COLUMN archived INTEGER DEFAULT 0')
  // What is already in the library is not news. Both steps or neither: a profile
  // stopped halfway would find its whole library marked as new.
  if (!libraryCols.some((c) => c.name === 'seen_version')) {
    db.exec('SAVEPOINT library_seen')
    db.exec('ALTER TABLE library_items ADD COLUMN seen_version INTEGER DEFAULT 0')
    db.exec('UPDATE library_items SET seen_version = current_version')
    db.exec('RELEASE library_seen')
  }
  // C1 (fase comandi-leggibili): la descrizione breve del comando in shell_jobs
  // per i DB esistenti (additiva e idempotente).
  const shellJobCols = db.prepare("SELECT name FROM pragma_table_info('shell_jobs')").all() as Array<{ name: string }>
  if (!shellJobCols.some((c) => c.name === 'description')) db.exec('ALTER TABLE shell_jobs ADD COLUMN description TEXT')
  if (!shellJobCols.some((c) => c.name === 'automatic')) db.exec('ALTER TABLE shell_jobs ADD COLUMN automatic INTEGER')
  if (!shellJobCols.some((c) => c.name === 'squad_id')) db.exec('ALTER TABLE shell_jobs ADD COLUMN squad_id INTEGER')
  // Q1 (fase squadra): l'autonomia della squadra — le squadre esistenti (e i
  // valori NULL dei DB appena migrati) valgono 'box', il default della spec
  migrateGroupAutonomy(db)
  // PL3: il backfill dei tool-call GIÀ registrati (idempotente, una volta)
  try {
    backfillToolUse(db)
  } catch { /* entries assente in un db nuovo: non c'è niente da copiare */ }
  // fase 16b (S1.1, migrazione): ogni gruppo esistente ha un coordinatore
  // (created_by se è ancora membro, altrimenti il primo membro); idempotente
  migrateGroupCoordinators()
}

let _db: DatabaseSync | null = null
export function db(unlocked?: {config:string, key:Buffer}): DatabaseSync {
  if (!_db) _db = open(unlocked)
  return _db
}

// ---- settings ----
// Standalone model diagnostics must never open the user's profile.
export function getSettingIfOpen<T>(key: string, fallback: T): T {
  return _db ? getSetting(key, fallback) : fallback
}

export function getSetting<T>(key: string, fallback: T): T {
  const row = db().prepare('SELECT value FROM settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined
  return row ? (JSON.parse(row.value) as T) : fallback
}

function writeSetting(key: string, value: unknown): boolean {
  return db()
    .prepare('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, JSON.stringify(value)).changes === 1
}

export function setSetting(key: string, value: unknown): void {
  writeSetting(key, value)
}

// A queued event and the snapshot that consumes it must commit together.
export function savePollState(key: string, value: unknown): void {
  if (!writeSetting(key, value)) throw Error('Poll state was not saved')
}

/** Rimuove un setting (fase 6: migrazione della chiave del vault elimina il vecchio). */
export function deleteSetting(key: string): void {
  db().prepare('DELETE FROM settings WHERE key = ?').run(key)
}

// ---- agents ----
interface AgentRow {
  id: string; name: string; description: string; provider_id: string | null
  model: string | null; status: string; unread: number; created_at: number
  created_by?: string | null; section?: string | null
  /** fase 12: il padre, se questa riga è un sottoagente (bot figlio nascosto) */
  role_key?: string | null
  parent_id?: string | null
  /** fase 16: l'aspetto della mascotte (JSON {"family":"…","color":"…"}, NULL = predefinito) */
  avatar?: string | null
  /** fase 18b (H3): livello di ragionamento ('default' = la 18a) */
  thinking?: string | null
  /** B2 (fase beta.4): il nome scritto nel dialogo «Nuovo» (il bot può cambiarselo solo finché resta questo) */
  birth_name?: string | null
  /** K2 (fase team-bot): archiviazione / eliminazione morbide (NULL = attivo) */
  archived_at?: number | null
  deleted_at?: number | null
}

/** fase 16: parse dell'avatar salvato — un JSON ROTTO diventa null (predefinito), mai un crash. */
function parseAvatar(json: string | null | undefined): Agent['avatar'] {
  if (!json) return null
  try {
    const v = JSON.parse(json) as { family?: unknown; color?: unknown }
    if (typeof v.family === 'string' && typeof v.color === 'string') {
      return { family: v.family as AgentAvatar['family'], color: v.color as AgentAvatar['color'] }
    }
    return null
  } catch {
    return null
  }
}

function rowToAgent(r: AgentRow): Agent {
  return {
    approvalMode: getSetting<Agent['approvalMode']>('approvals.bot.' + r.id, null),
    id: r.id, name: r.name, description: r.description, providerId: r.provider_id,
    model: r.model, status: r.status as Agent['status'], unread: r.unread, createdAt: r.created_at,
    createdBy: r.created_by ?? null, section: r.section ?? null,
    ...(r.role_key ? { importedRole: true } : {}),
    parentId: r.parent_id ?? null, avatar: parseAvatar(r.avatar),
    thinking: (r.thinking as Agent['thinking']) ?? 'default',
    birthName: r.birth_name ?? null,
    archivedAt: r.archived_at ?? null,
    deletedAt: r.deleted_at ?? null
  }
}

/**
 * Fase 12 (punto 1): il roster ESCLUDE i figli (WHERE parent_id IS NULL) —
 * così restano protetti senza modifiche la sidebar, list_agents, i gruppi,
 * mainAgentOf, la destinazione di send_to_agent, l'onboarding, il tray e gli
 * orfani del browser (che il boot completa con allSubagentIds). getAgent(id)
 * continua a trovarli.
 * X1 (fase sicurezza-beta16): il roster esclude ANCHE i rimossi
 * (archived_at/deleted_at): un bot archiviato o eliminato non è più un
 * destinatario, non compare nei tool né nelle note di sistema e non lavora.
 */
export function listAgents(): Agent[] {
  const rows = db().prepare(
    'SELECT * FROM agents WHERE parent_id IS NULL AND archived_at IS NULL AND deleted_at IS NULL ORDER BY created_at'
  ).all() as unknown as AgentRow[]
  return rows.map(rowToAgent)
}

/**
 * X1 (fase sicurezza-beta16): il roster COMPLETO, rimossi compresi — la strada
 * ESPLICITA per chi li deve vedere davvero: la sezione «Archiviati» della UI
 * (agents:list), la pulizia dei 30 giorni (expiredRemovedAgentIds lavora già
 * per conto suo) e il ripristino. Nessun altro uso.
 */
export function listAgentsIncludingRemoved(): Agent[] {
  const rows = db().prepare('SELECT * FROM agents WHERE parent_id IS NULL ORDER BY created_at').all() as unknown as AgentRow[]
  return rows.map(rowToAgent)
}

/**
 * Fase 19b (T4): la FAMIGLIA di un proprietario — lui e i suoi FIGLI (i figli
 * sono righe di agents con parent_id, escluse dal roster). Serve al feed
 * «Attività»: i comandi dei figli compaiono col nome di chi li ha fatti.
 */
export function familyAgents(ownerId: string): Array<{ id: string; name: string }> {
  return db()
    .prepare('SELECT id, name FROM agents WHERE id = ? OR parent_id = ?')
    .all(ownerId, ownerId) as Array<{ id: string; name: string }>
}

export function getAgent(id: string): Agent | null {
  const r = db().prepare('SELECT * FROM agents WHERE id = ?').get(id) as AgentRow | undefined
  return r ? rowToAgent(r) : null
}

/**
 * Opzioni di creazione (fase 10): creatore e sezione della sidebar.
 * Fase 12: parentId fa della riga un BOT FIGLIO (sottoagente nascosto), con
 * un id imposto dal chiamante (`sub_<8 hex>`).
 */
export interface CreateAgentOpts {
  createdBy?: string
  section?: string
  parentId?: string
  /** solo per i figli: l'id `sub_…` generato dal chiamante */
  id?: string
  /** B2 (fase beta.4): il nome scritto nel dialogo «Nuovo» (update_self lo cambia solo finché è ancora questo) */
  birthName?: string
}

export function createAgent(name: string, description = '', opts: CreateAgentOpts = {}): Agent {
  const id = opts.id ?? 'agent_' + crypto.randomUUID().slice(0, 8)
  const now = Date.now()
  db()
    .prepare('INSERT INTO agents(id, name, description, status, created_at, created_by, section, parent_id, birth_name) VALUES(?,?,?,?,?,?,?,?,?)')
    .run(id, name, description, 'idle', now, opts.createdBy ?? null, opts.section ?? '', opts.parentId ?? null, opts.birthName ?? null)
  return {
    id, name, description, providerId: null, model: null, status: 'idle', unread: 0, createdAt: now,
    createdBy: opts.createdBy ?? null, section: opts.section ?? '', parentId: opts.parentId ?? null,
    birthName: opts.birthName ?? null
  }
}

export function instructionHistory(id: string) {
  return db().prepare(`SELECT revision, body, replaced_at AS replacedAt FROM instruction_history
    JOIN agents ON agents.id = agent_id WHERE agent_id = ? AND parent_id IS NULL
    AND archived_at IS NULL AND deleted_at IS NULL ORDER BY revision DESC`).all(id) as Array<{
      revision: number; body: string; replacedAt: number
    }>
}

export function saveInstructions(id: string, expected: string, value: string): boolean {
  if ([id, expected, value].some(v => typeof v !== 'string')) return false
  return db().prepare(`UPDATE agents SET description=? WHERE id=? AND description=?
    AND parent_id IS NULL AND archived_at IS NULL AND deleted_at IS NULL`).run(value, id, expected).changes === 1
}

export function updateAgent(
  id: string,
  patch: Partial<Pick<Agent, 'name' | 'description' | 'providerId' | 'model' | 'status' | 'unread' | 'section' | 'avatar' | 'thinking'>>
): void {
  const a = getAgent(id)
  if (!a) return
  db()
    .prepare('UPDATE agents SET name=?, description=?, provider_id=?, model=?, status=?, unread=?, section=?, avatar=?, thinking=? WHERE id=?')
    .run(
      patch.name ?? a.name, patch.description ?? a.description,
      // fase 16c (C3.3): providerId/model NULL sono VALIDI («Come gli altri»):
      // si distinguono da "assente" — ?? non andrebbe bene
      patch.providerId !== undefined ? patch.providerId : a.providerId,
      patch.model !== undefined ? patch.model : a.model,
      patch.status ?? a.status, patch.unread ?? a.unread,
      patch.section ?? a.section ?? '',
      // fase 16: null torna al predefinito (colonna NULL)
      patch.avatar === undefined ? (a.avatar ? JSON.stringify(a.avatar) : null) : patch.avatar === null ? null : JSON.stringify(patch.avatar),
      // fase 18b (H3): 'default' o assente = la 18a (mai NULL: la colonna ha DEFAULT)
      patch.thinking ?? a.thinking ?? 'default',
      id
    )
}

// ---- K2 (fase team-bot): archiviazione ed eliminazione morbide ----

/** Segna il momento dell'archiviazione (null = di nuovo attivo). */
export function setAgentArchived(id: string, at: number | null): void {
  db().prepare('UPDATE agents SET archived_at = ? WHERE id = ?').run(at, id)
}

/** Segna il momento dell'eliminazione morbida (null = ripristinato). */
export function setAgentDeleted(id: string, at: number | null): void {
  db().prepare('UPDATE agents SET deleted_at = ? WHERE id = ?').run(at, id)
}

/**
 * K2: le routine del bot archiviato si METTONO IN PAUSA (enabled = 0) —
 * niente si perde e al Ripristina restano spente: decide l'utente se
 * riaccenderle. (È la pausa esplicita, NON paused_for_away: quella si
 * riaccende da sola quando l'utente torna.)
 */
export function pauseRoutinesOfAgent(agentId: string): void {
  // Retiring a bot is an explicit pause even for routines already suspended
  // for absence. A later bulk resume must not override this decision.
  const active = db().prepare(`SELECT id, json_extract(trigger_json,'$.stableField') AS stable
    FROM routines WHERE agent_id=? AND enabled=1 AND json_valid(trigger_json)
      AND json_extract(trigger_json,'$.type') IN ('connector_poll','folder_watch')`).all(agentId)
  for (const row of active) {
    invalidatePoll(Number(row.id), !!row.stable)
    deleteSetting('trigger.folder.' + row.id)
  }
  db().prepare('UPDATE routines SET enabled = 0, paused_for_away = 0 WHERE agent_id = ?').run(agentId)
}

/**
 * K2: gli id dei bot eliminati che hanno superato i 30 giorni di recupero —
 * la pulizia li cancella DAVVERO. Il tempo passa da `now` (orologio finto
 * nei test).
 */
export function expiredRemovedAgentIds(now: number): string[] {
  return (
    db()
      .prepare('SELECT id FROM agents WHERE deleted_at IS NOT NULL AND deleted_at <= ?')
      .all(now - REMOVED_RETENTION_MS) as Array<{ id: string }>
  ).map((r) => r.id)
}

/** K2: la finestra di recupero dell'eliminazione (il cestino del Mac). */
export const REMOVED_RETENTION_MS = 30 * 24 * 3_600_000

/**
 * Fase 12 (punto 1): il loop registra qui il suo interrupt, così deleteAgent
 * può FERMARE i figli di un padre eliminato senza importare il loop (ciclo).
 * Nei test si registra una funzione finta.
 */
let agentStopper: ((agentId: string) => void) | null = null

export function setAgentStopperForDaemon(fn: ((agentId: string) => void) | null): void {
  agentStopper = fn
}

/**
 * Elimina un agente e tutto ciò che gli appartiene. Fase 16b (S1.1): torna i
 * gruppi che hanno dovuto eleggere un nuovo coordinatore (il chiamante scrive
 * la riga di sistema nel gruppo).
 */
export function deleteAgent(id: string): Array<{ groupId: number; coordinatorId: string }> {
  // fase 5 (residuo 0d): si rimuove solo un agente ESISTENTE (il path della
  // directory si costruisce dal suo id, mai da input libero)
  if (!getAgent(id)) return []
  // fase 16b (S1.1): i gruppi di cui era coordinatore eleggono il primo
  // membro rimasto — la lista torna al chiamante per le righe di sistema
  const coordinated = groupsOfMember(id).map((g) => g.id)
  const elections: Array<{ groupId: number; coordinatorId: string }> = []
  // fase 12 (punto 1): i FIGLI muoiono col padre — turno fermato, coda
  // svuotata, righe agents/entry/subagents eliminate. I file del box NON si
  // toccano mai: la home del figlio è quella del padre (il volume è suo)
  const childRows = db().prepare('SELECT id FROM subagents WHERE parent_id = ?').all(id) as Array<{ id: string }>
  for (const child of childRows) {
    agentStopper?.(child.id)
    db().prepare('DELETE FROM jobs WHERE agent_id = ?').run(child.id)
    db().prepare('DELETE FROM agents WHERE id=?').run(child.id)
    db().prepare('DELETE FROM entries WHERE agent_id=?').run(child.id)
    db().prepare('DELETE FROM subagents WHERE id=?').run(child.id)
  }
  // fase 7 (residuo 0c): pulizia di tutto ciò che resta dell'agente — le
  // routine (con i loro setting trigger.seen.<id>, altrimenti orfani nei
  // settings) e le righe outbox trattenute; le entry muoiono col DELETE sotto
  for (const r of db().prepare('SELECT id FROM routines WHERE agent_id = ?').all(id) as Array<{ id: number }>) {
    clearRoutineSettings(r.id)
  }
  // fase memoria-engramma · correzioni 2 (R2): anche TUTTI i job del bot, in
  // OGNI stato — cancelAgentJobs (chiamata prima, da agents:delete e dal tool
  // delete_agent) porta via solo i queued/leased: i done/failed restavano per
  // sempre, e i user-message portano il TESTO del messaggio nel payload.
  // Il job memory-forget-agent non esiste ancora: i due chiamanti lo accodano
  // DOPO deleteAgent (api.ts agents:delete e tools.ts delete_agent), e così
  // sopravvive a questo DELETE
  db().prepare('DELETE FROM jobs WHERE agent_id = ?').run(id)
  db().prepare('DELETE FROM routines WHERE agent_id = ?').run(id)
  // fase cartelle-mac (CM1): le cartelle del Mac collegate al bot vanno via con lui
  clearAgentFolders(id)
  db().prepare('DELETE FROM outbox WHERE agent_id = ?').run(id)
  // fase 10: l'agente esce dai gruppi (i gruppi restano, senza di lui).
  // fase 16b (S1.1): chi perde il coordinatore ne elegge un altro (primo
  // membro rimasto)
  const waiting = cancelWaitingTurns(id, Date.now())
  db().prepare('DELETE FROM group_members WHERE agent_id = ?').run(id)
  db().prepare('DELETE FROM group_cursors WHERE agent_id = ?').run(id)
  for (const gid of coordinated) {
    const r = ensureGroupCoordinator(gid)
    if (r.changed && r.coordinatorId) elections.push({ groupId: gid, coordinatorId: r.coordinatorId })
  }
  closeAfterWaiting(waiting)
  db().prepare('DELETE FROM agents WHERE id=?').run(id)
  db().prepare('DELETE FROM entries WHERE agent_id=?').run(id)
  // memoria e skill su disco non restano orfane
  try {
    rmSync(join(dataDir(), 'agents', id), { recursive: true, force: true })
  } catch {
    // directory assente o non eliminabile: le righe sono già via
  }
  return elections
}

/**
 * Fase 12 (punto 1): il padre di un id, se quella riga è un FIGLIO (null per
 * i bot normali o per id sconosciuti).
 */
export function subagentParentOf(id: string): Agent | null {
  const a = getAgent(id)
  return a?.parentId ? getAgent(a.parentId) : null
}

/**
 * Fase 12 (punto 1): il messaggio di rifiuto per un id di figlio passato a un
 * tool/RPC che vuole un BOT (update_agent, delete_agent, send_to_agent, gruppi,
 * routine). null se l'id non è un figlio.
 */
export function subagentRefusal(id: string): string | null {
  const parent = subagentParentOf(id)
  // fase 17c (C3): il rifiuto arriva sia al modello (result dei tool, inglese)
  // sia alla UI (routine sui sottoagenti): subagentRefusalUi dà l'UiText
  return parent ? `${id} is not a bot: it is a subagent of ${parent.name}` : null
}

/** Fase 17c (C3): l'UiText del rifiuto per la UI (stesso controllo di subagentRefusal). */
export function subagentRefusalUi(id: string): import('../../shared/types').UiText | null {
  const parent = subagentParentOf(id)
  if (!parent) return null
  return ui(UI.rpcNotABot, { id, parent: parent.name })
}

// ---- X1 (fase sicurezza-beta16): i bot rimossi stanno fermi ----

/**
 * X1: la guardia — true se la riga è un bot RIMOSSO (archived_at o deleted_at)
 * o il FIGLIO di un padre rimosso (i sottoagenti seguono il padre). false per
 * i vivi e per gli id sconosciuti (quelli non sono «rimossi»: spariti).
 */
export function agentIsRemoved(id: string): boolean {
  return agentRemoved(getAgent(id), getAgent)
}

/**
 * X1: il rifiuto per un id di bot RIMOSSO passato a un tool che vuole un bot
 * (send_to_agent, gruppi): «questo bot non è disponibile». null se il bot non
 * è rimosso (vivo, figlio o sconosciuto: quelli hanno i loro rifiuti).
 */
export function removedAgentRefusal(id: string): string | null {
  return removedAgentRefusalOf(getAgent(id))
}

// ---- transcript (event-sourced) ----
export interface AppendEntry {
  agentId: string
  kind: TranscriptEntry['kind']
  role: TranscriptEntry['role']
  content: string
  meta?: Record<string, unknown>
}

export function appendEntry(e: AppendEntry): TranscriptEntry {
  assertAttempt()
  return e.kind === 'send-message' ? saveReply(e.meta, () => insertEntry(e)) : insertEntry(e)
}

// What the person reads, and the mark that says there is something to read: both or neither.
function saveReply<T extends Pick<TranscriptEntry, 'id' | 'agentId' | 'createdAt'>>(meta: Record<string, unknown> | null | undefined, write: () => T): T {
  if (meta?.held === true) return saveHeld(write)
  // written to another bot, or already in the chat of the team, which has its own mark
  if (meta?.agentSend || meta?.inTeam) return write()
  const persist = () => {
    const row = write()
    markAgentUnread(row.agentId)
    return row
  }
  return db().isTransaction ? persist() : deliveryTransaction(db(), persist)
}

/** One more message of this bot to read. */
export function markAgentUnread(id: string, messages = 1): void {
  db().prepare('UPDATE agents SET unread = unread + ? WHERE id = ?').run(messages, id)
}

/** The person saw this many. False, and still marked, when another one arrived in the meantime. */
export function markAgentSeen(id: string, unread: number): boolean {
  return db().prepare('UPDATE agents SET unread = 0 WHERE id = ? AND unread = ? AND unread <> 0').run(id, unread).changes > 0
}

// A hidden message must always have a delivery path, even after a crash.
function saveHeld<T extends Pick<TranscriptEntry, 'id' | 'agentId' | 'createdAt'>>(write: () => T): T {
  const persist = () => {
    const row = write()
    holdOutboxEntry(row.id, row.agentId, row.createdAt)
    // Diagnostics are optional. Never retry a model call for a missing trace.
    try { linkHeldOutput(db(), row.id, row.agentId) } catch { /* leave unlinked */ }
    return row
  }
  return db().isTransaction ? persist() : deliveryTransaction(db(), persist)
}

function insertEntry(e: AppendEntry): TranscriptEntry {
  const root = currentMission()
  if (root !== undefined) e = { ...e, meta: { ...e.meta, missionRoot: root } }
  const work = currentWork()
  if (work !== undefined) e = { ...e, meta: { ...e.meta, workKey: work } }
  const now = Date.now()
  const r = db()
    .prepare('INSERT INTO entries(agent_id, kind, role, content, meta, created_at) VALUES(?,?,?,?,?,?)')
    .run(e.agentId, e.kind, e.role, e.content, e.meta ? JSON.stringify(e.meta) : null, now)
  if (e.kind === 'summary' && r.changes !== 1) throw Error('Summary was not saved')
  if (e.kind === 'send-message' && e.meta?.held === true && r.changes !== 1) {
    throw Error('Held message was not saved')
  }
  if (e.kind === 'message' && e.meta?.initiator === 'ROUTINE' && r.changes !== 1) {
    throw Error('Routine opening was not saved')
  }
  if (e.kind === 'message' && e.role === 'user' && e.meta?.revisionOf != null && r.changes !== 1) {
    throw Error('Correction was not saved')
  }
  if (e.kind === 'notice' && (e.meta?.ui as { id?: string } | undefined)?.id === 'notice.awayLine' && r.changes !== 1) {
    throw Error('Away notice was not saved')
  }
  if (e.kind === 'notice' && r.changes !== 1) {
    const notice = (e.meta?.ui as { id?: string } | undefined)?.id
    if (notice === 'notice.routineWaiting' || notice === 'notice.routineSkipped' || notice === 'notice.routineMissed') throw new DeliveryWriteError('Routine notice was not saved')
  }
  const id = Number(r.lastInsertRowid)
  // PL3 (fase plugin): ogni tool-call finisce anche nell'INDICE dell'uso
  // (la tabella «Collegati» legge solo quello, mai i transcript); un errore
  // qui non deve perdere la voce del transcript
  if (e.kind === 'tool-call') {
    try {
      recordToolUse(db(), { entryId: id, tool: e.content, agentId: e.agentId, at: now })
    } catch { /* l'indice si riempirà col backfill */ }
  }
  return { id, agentId: e.agentId, kind: e.kind, role: e.role, content: e.content, meta: e.meta ?? null, createdAt: now }
}

export function getEntries(agentId: string, afterId = 0): TranscriptEntry[] {
  const rows = db()
    .prepare('SELECT * FROM entries WHERE agent_id = ? AND id > ? ORDER BY id')
    .all(agentId, afterId) as Array<{ id: number; agent_id: string; kind: string; role: string; content: string; meta: string | null; created_at: number }>
  return rows.map((r) => ({
    id: r.id, agentId: r.agent_id, kind: r.kind as TranscriptEntry['kind'], role: r.role as TranscriptEntry['role'],
    content: openChatText(db(), 'entries', r.agent_id, r.id, r.content), meta: r.meta ? JSON.parse(openChatMeta(db(), r.agent_id, r.id, r.meta)) : null, createdAt: r.created_at
  }))
}

/** The last rows of a history without the text of what the tools answered: it stays quick however long the bot has worked. */
export function latestActions(agentId: string, limit: number): Array<Pick<TranscriptEntry, 'kind' | 'content' | 'meta' | 'createdAt'>> {
  const rows = db()
    .prepare("SELECT id, kind, CASE WHEN kind = 'tool-call' THEN content END AS content, meta, created_at FROM entries WHERE agent_id = ? ORDER BY id DESC LIMIT ?")
    .all(agentId, limit) as Array<{ id: number; kind: string; content: string | null; meta: string | null; created_at: number }>
  return rows.reverse().map((r) => ({
    kind: r.kind as TranscriptEntry['kind'], content: r.content === null ? '' : openChatText(db(), 'entries', agentId, r.id, r.content),
    meta: r.meta ? JSON.parse(openChatMeta(db(), agentId, r.id, r.meta)) : null, createdAt: r.created_at
  }))
}

/** What the requests written in a chat are told from: who asked, the steps by name and how each turn ended. Only the marks that are needed leave the engine. */
const REQUEST_MARKS = ['initiator', 'respondedTo', 'retryOf', 'routineTitle', 'fromAgentId', 'fromAgentName', 'taskId', 'groupId', 'squadId', 'missionRoot', 'turnEnd', 'stopReason', 'stoppedByUser'] as const
const REQUEST_TEXT = 600
export function latestRequests(agentId: string, limit: number): TranscriptEntry[] {
  const rows = db()
    .prepare("SELECT id, kind, role, content, meta, created_at FROM entries WHERE agent_id = ? AND kind IN ('message', 'send-message', 'tool-call', 'event') ORDER BY id DESC LIMIT ?")
    .all(agentId, limit) as Array<{ id: number; kind: string; role: string; content: string; meta: string | null; created_at: number }>
  return rows.reverse().map((r) => {
    const all = r.meta ? JSON.parse(openChatMeta(db(), agentId, r.id, r.meta)) as Record<string, unknown> : {}
    return {
      id: r.id, agentId, kind: r.kind as TranscriptEntry['kind'], role: r.role as TranscriptEntry['role'], createdAt: r.created_at,
      content: openChatText(db(), 'entries', agentId, r.id, r.content).slice(0, REQUEST_TEXT),
      meta: Object.fromEntries(REQUEST_MARKS.filter((k) => all[k] !== undefined).map((k) => [k, all[k]]))
    }
  })
}

export function updateEntryContent(id: number, content: string): void {
  db().prepare('UPDATE entries SET content = ? WHERE id = ?').run(content, id)
}

// Return cards control all routines. A later one supersedes this one even
// if the main bot changed or the newer question was already answered.
export function hasLaterReturnCard(id: number): boolean {
  return !!db().prepare(`SELECT 1 FROM entries WHERE id > ?
    AND kind='send-message' AND role='assistant'
    AND json_extract(meta, '$.awayResume')=1 LIMIT 1`).get(id)
}

export function updateEntryMeta(id: number, meta: Record<string, unknown>): boolean {
  return db().prepare('UPDATE entries SET meta = ? WHERE id = ?').run(JSON.stringify(meta), id).changes === 1
}

/**
 * Fase risposta (R6): la entry dello stream (kind 'thinking') DIVENTA la
 * risposta (kind 'send-message') con lo STESSO id — la bolla della diretta
 * non salta e non raddoppia in chat. Il meta si aggiorna a parte con
 * updateEntryMeta (qui cambia solo la natura della riga).
 */
export function updateEntryKindRole(id: number, kind: TranscriptEntry['kind'], role: TranscriptEntry['role']): void {
  db().prepare('UPDATE entries SET kind = ?, role = ? WHERE id = ?').run(kind, role, id)
}

// ---- grants (standing grants come l'originale) ----
/**
 * Fase 0.3.1001 (M4): scope di una grant. Assente/null = grant piena (il
 * "Consenti sempre" di sempre); 'readOnly' = copre SOLO i tool con
 * readOnlyHint true e destructiveHint diverso da true, controllati a OGNI
 * chiamata sulle annotazioni correnti (grant `mcp__<server>__*`).
 */
export interface Grant {
  id: number
  tool: string
  target: string
  createdAt: number
  scope?: 'readOnly' | null
  /** fase use-app (U3): scadenza dei permessi a tempo («per 10 minuti»); null = per sempre */
  expiresAt?: number | null
  /** U7 (fase prima-release): il bot per cui vale la concessione; null = tutti i bot (le righe di oggi) */
  agentId?: string | null
  /** comando_mac: 1 also in routines, 0 only in chat, null given before the two were separate and not answered yet */
  routines?: 0 | 1 | null
}

/**
 * Fase use-app (U3): rimuove i grants di use-app salvati col target AZIONE
 * (type, key, click, double_click, right_click, open_app) dalle versioni di
 * prima: autorizzavano a digitare in qualunque app. Idempotente — quei target
 * non possono più esistere nel formato nuovo (app:<Nome>, url:<host>).
 */
export function migrateUseAppActionGrants(): { removed: number } {
  const rows = db().prepare('SELECT id FROM grants WHERE tool = ? AND target IN (?,?,?,?,?,?)')
    .all('use-app', 'type', 'key', 'click', 'double_click', 'right_click', 'open_app') as Array<{ id: number }>
  for (const r of rows) db().prepare('DELETE FROM grants WHERE id=?').run(r.id)
  return { removed: rows.length }
}

/**
 * S1 (fase squadra-sicurezza): revoca alla migrazione i grant di missione
 * creati col FORMATO VECCHIO da applyMissionGrant (fase squadra Q2), che non
 * portavano la squadra nel target e valevano in qualunque turno del bot:
 * `site:<host>` (anche a host vuoto) per i tool del browser e `*` per i tool
 * di squadra. Si riconoscono CON CERTEZZA perché nessun altro percorso crea
 * quelle righe: «Consenti sempre» non ha scadenza, «Consenti per 10 minuti»
 * (solo use-app) dura 10 minuti esatti e le grant dei comandi hanno chiavi
 * esatte — un expires_at ESATTAMENTE 8 ore (MISSION_GRANT_MS) dopo created_at
 * è solo di applyMissionGrant. La fusione di una missione SU una grant
 * «per sempre» pre-esistente resta a scadenza NULL (addGrant): quella riga è
 * indistinguibile dalla concessione dell'utente e non si tocca. Idempotente:
 * nel formato nuovo (squad:<gid>|…) questi target non esistono più.
 *
 * S3 (fase squadra-sicurezza-2): revoca anche i grant col formato DELLA FASE
 * SCORSA per i tool il cui bersaglio ora è PRECISO — `squad:<gid>|*` per
 * update_group/update_agent/create_agent/create_group — riconoscibili CON
 * CERTEZZA dal prefisso `squad:` e dal tool (solo applyMissionGrant crea
 * target con prefisso squad:, e da questa fase quei tool non hanno più target
 * `|*`: update_group/update_agent portano group:/agent: e create_* non hanno
 * più nessun grant). Idempotente: le righe nuove (squad:<gid>|group:<gid>,
 * squad:<gid>|agent:<id>) non finiscono con `|*` e restano.
 */
export function revokeLegacyMissionGrants(): { removed: number } {
  const squadTools = ['send_to_agent', 'create_agent', 'create_group', 'update_group', 'update_agent', 'delete_agent']
  const rows = [
    ...db().prepare("SELECT id FROM grants WHERE tool LIKE 'browser\\_%' ESCAPE '\\' AND target LIKE 'site:%'").all() as Array<{ id: number }>,
    ...db().prepare('SELECT id FROM grants WHERE tool IN (?,?,?,?,?,?) AND target = ? AND expires_at IS NOT NULL AND expires_at - created_at = ?')
      .all(...squadTools, '*', MISSION_GRANT_MS) as Array<{ id: number }>,
    ...db().prepare("SELECT id FROM grants WHERE tool IN (?,?,?,?) AND target LIKE 'squad:%|*'")
      .all('update_group', 'update_agent', 'create_agent', 'create_group') as Array<{ id: number }>
  ]
  for (const r of rows) db().prepare('DELETE FROM grants WHERE id=?').run(r.id)
  return { removed: rows.length }
}

/**
 * Fase use-app · ritocchi (R5): i grant con scadenza PASSATA si CANCELLANO
 * (non solo si saltano): la pagina Approvazioni non mostra più permessi
 * «Scade: 02:11» già passati. Si chiude all'apertura del DB e a ogni lettura.
 */
export function purgeExpiredGrants(): void {
  db().prepare('DELETE FROM grants WHERE expires_at IS NOT NULL AND expires_at <= ?').run(Date.now())
}

export function listGrants(): Grant[] {
  purgeExpiredGrants()
  return db().prepare('SELECT id, tool, target, created_at AS createdAt, scope, expires_at AS expiresAt, agent_id AS agentId, routines FROM grants').all() as unknown as Grant[]
}

/**
 * U7 (fase prima-release): i doppioni di (tool, target, scope, agent_id) si
 * fondono — resta la più VECCHIA, con la scadenza più LONTANO tra le sue
 * gemelle. Il database dell'utente aveva 15 righe per 8 concessioni.
 * K1 (correzioni): NULL = PER SEMPRE — la fusione di due righe uguali è NULL
 * se UNA delle due è NULL, altrimenti la scadenza più lontana.
 */
export function dedupeGrants(): { removed: number } {
  const rows = db().prepare('SELECT id, tool, target, created_at AS createdAt, scope, expires_at AS expiresAt, agent_id AS agentId FROM grants ORDER BY created_at, id').all() as unknown as Array<Grant & { id: number }>
  const keep = new Map<string, Grant & { id: number }>()
  let removed = 0
  for (const r of rows) {
    const key = `${r.tool}\u0000${r.target}\u0000${r.scope ?? ''}\u0000${r.agentId ?? ''}`
    const cur = keep.get(key)
    if (!cur) {
      keep.set(key, r)
      continue
    }
    // resta cur (la più vecchia: l'ordine la mette prima); K1: NULL = per
    // sempre — se UNA delle due è NULL la fusione è NULL, altrimenti vince
    // la scadenza più lontana
    if (r.expiresAt == null) {
      if (cur.expiresAt != null) {
        db().prepare('UPDATE grants SET expires_at = NULL WHERE id = ?').run(cur.id)
        cur.expiresAt = null
      }
    } else if (cur.expiresAt == null) {
      // cur è già «per sempre»: resta NULL
    } else if (r.expiresAt > cur.expiresAt) {
      db().prepare('UPDATE grants SET expires_at = ? WHERE id = ?').run(r.expiresAt, cur.id)
      cur.expiresAt = r.expiresAt
    }
    db().prepare('DELETE FROM grants WHERE id = ?').run(r.id)
    removed++
  }
  return { removed }
}

/**
 * U7: addGrant è IDEMPOTENTE (INSERT … ON CONFLICT DO UPDATE sull'indice
 * unico): ripetere «Consenti sempre» non crea doppioni; per le concessioni
 * A TEMPO la scadenza si ALLUNGA (vince la più lontana), per le altre non
 * cambia niente (created_at resta quello della prima).
 * K1 (correzioni): NULL = PER SEMPRE — se la riga che arriva o quella che
 * c'è è NULL la fusione è NULL (il «Consenti sempre» non può diventare a
 * tempo, né restarlo, per l'arrivo di una scadenza); altrimenti la più
 * lontana.
 */
export function addGrant(tool: string, target: string, scope?: 'readOnly', expiresAt?: number, agentId?: string | null, routines?: boolean): void {
  // Only an explicit yes changes the routine side: a consent given again in chat leaves it as it was.
  db().prepare(`INSERT INTO grants(tool, target, created_at, scope, expires_at, agent_id, routines) VALUES(?,?,?,?,?,?,?)
    ON CONFLICT(tool, target, coalesce(scope,''), coalesce(agent_id,'')) DO UPDATE SET
      expires_at = CASE WHEN excluded.expires_at IS NULL OR grants.expires_at IS NULL THEN NULL
                        WHEN excluded.expires_at > grants.expires_at THEN excluded.expires_at
                        ELSE grants.expires_at END,
      routines = CASE WHEN excluded.routines = 1 THEN 1 ELSE grants.routines END`)
    .run(tool, target, Date.now(), scope ?? null, expiresAt ?? null, agentId ?? null, routines === undefined ? null : routines ? 1 : 0)
}

export function removeGrant(id: number): void {
  const r = db()
  const at = Date.now()
  r.exec('SAVEPOINT manual_revoke')
  try {
    const row = r.prepare('DELETE FROM grants WHERE id=? RETURNING agent_id, tool, scope, expires_at').get(id) as
      { agent_id: string | null; tool: string; scope: string | null; expires_at: number | null } | undefined
    if (row && (row.expires_at == null || row.expires_at > at)) {
      // Only a fixed category survives. Never log targets or dynamic tool names.
      const category = row.scope === 'readOnly' ? 'read'
        : row.tool === 'run-command' || row.tool === 'comando_mac' ? 'command'
        : row.tool === 'use-app' ? 'app' : row.tool === 'browser-site' ? 'site'
        : row.tool === 'fill_credential' ? 'login' : 'tool'
      r.prepare('INSERT INTO grant_revocations(grant_id, agent_id, category, at) VALUES (?, ?, ?, ?)')
        .run(id, row.agent_id, category, at)
      r.exec('DELETE FROM grant_revocations WHERE grant_id IN (SELECT grant_id FROM grant_revocations ORDER BY at DESC, grant_id DESC LIMIT -1 OFFSET 200)')
    }
    r.exec('RELEASE manual_revoke')
  } catch (error) {
    r.exec('ROLLBACK TO manual_revoke; RELEASE manual_revoke')
    throw error
  }
}

// ---- permissions ----
export function getPermissions(): PermissionsConfig {
  return getSetting<PermissionsConfig>('permissions', {
    default: 'needs_approval',
    rules: [
      // fase 3: i tool di comunicazione sono sempre consentiti (il gate non
      // serve: sono l'unico modo che il modello ha di parlare con l'utente e
      // non hanno effetti fuori dal transcript).
      // fase impostazioni (I4.5): anche message_user (i progressi della fase
      // risposta) — send_to_user resta (serve ai turni di GRUPPO)
      { tool: 'send_to_user', pattern: '*', mode: 'always_allow' },
      { tool: 'message_user', pattern: '*', mode: 'always_allow' },
      { tool: 'ask_user', pattern: '*', mode: 'always_allow' },
      { tool: 'draft_external', pattern: '*', mode: 'always_allow' },
      { tool: 'read-file', pattern: '*', mode: 'always_allow' },
      { tool: 'list-directory', pattern: '*', mode: 'always_allow' },
      { tool: 'write-file', pattern: '*', mode: 'needs_approval' },
      { tool: 'run-command', pattern: '*', mode: 'needs_approval' },
      { tool: 'use-app', pattern: 'screenshot', mode: 'always_allow' },
      { tool: 'use-app', pattern: '*', mode: 'needs_approval' },
      { tool: 'list-credentials', pattern: '*', mode: 'always_allow' },
      // fase 4: memoria e lettura skill toccano solo i file dell'agente (il
      // gate in permissions.check le consente comunque, anche con config
      // utente personalizzata); update_skill cambia il comportamento futuro
      // dell'agente → ask; update_state decide per azione (update-state.ts)
      { tool: 'update_memory', pattern: '*', mode: 'always_allow' },
      { tool: 'recall_memory', pattern: '*', mode: 'always_allow' },
      { tool: 'skill', pattern: '*', mode: 'always_allow' },
      { tool: 'update_skill', pattern: '*', mode: 'needs_approval' },
      // fase 5: il funnel dei connettori (search/offer) non ha effetti fuori
      // dal transcript; offer_connector è intercettato dal loop prima del gate
      { tool: 'search_connectors', pattern: '*', mode: 'always_allow' },
      { tool: 'offer_connector', pattern: '*', mode: 'always_allow' },
      // fase 7: i messaggi tra bot sono interni all'utente (send_to_agent è
      // intercettato dal loop; list_agents è una lettura del roster)
      { tool: 'send_to_agent', pattern: '*', mode: 'always_allow' },
      { tool: 'list_agents', pattern: '*', mode: 'always_allow' },
      // fase 8: la proposta di regola di auto-review crea SOLO una card (la
      // regola si salva al click dell'utente); è intercettata dal loop.
      // I task girano nella stessa coda dell'agente e update_task chiude con
      // un job TASK_DONE interno: nessun effetto fuori dal sistema
      { tool: 'propose_rule_change', pattern: '*', mode: 'always_allow' },
      { tool: 'create_task', pattern: '*', mode: 'always_allow' },
      { tool: 'update_task', pattern: '*', mode: 'always_allow' },
      // fase 12: i sottoagenti sono interni all'utente (il figlio è un agente
      // suo; spawn/check/message/stop e wake_parent sono intercettati dal loop
      // e non hanno effetti fuori dal sistema)
      { tool: 'spawn_subagent', pattern: '*', mode: 'always_allow' },
      { tool: 'check_subagent', pattern: '*', mode: 'always_allow' },
      { tool: 'message_subagent', pattern: '*', mode: 'always_allow' },
      { tool: 'stop_subagent', pattern: '*', mode: 'always_allow' },
      { tool: 'wake_parent', pattern: '*', mode: 'always_allow' },
      // fase 10: creare bot e gruppi nei turni dell'UTENTE parte senza card
      // (il loop forza la card nei turni automatici/di altri bot/di gruppo/
      // untrusted: permessi per origine, punto 1); aggiornare ed eliminare
      // bot chiede SEMPRE (update_agent dei PROPRI bot lo bypassa pre-gate,
      // delete_agent mai); i messaggi di gruppo sono interni all'utente
      { tool: 'create_agent', pattern: '*', mode: 'always_allow' },
      { tool: 'create_group', pattern: '*', mode: 'always_allow' },
      { tool: 'update_agent', pattern: '*', mode: 'needs_approval' },
      { tool: 'delete_agent', pattern: '*', mode: 'needs_approval' },
      { tool: 'update_group', pattern: '*', mode: 'needs_approval' },
      { tool: 'post_to_group', pattern: '*', mode: 'always_allow' },
      { tool: 'pass', pattern: '*', mode: 'always_allow' },
      // fase 11: i tool web sono letture (l'output è sempre dato non fidato:
      // blocco evidenza + contaminazione del turno); await_shell legge lo
      // stato dei COMANDI GIÀ approvati col gate di run-command; lo scambio
      // di file col Mac chiede SEMPRE (policy dedicata nel loop)
      { tool: 'web_search', pattern: '*', mode: 'always_allow' },
      { tool: 'web_fetch', pattern: '*', mode: 'always_allow' },
      { tool: 'await_shell', pattern: '*', mode: 'always_allow' },
      { tool: 'copy_to_box', pattern: '*', mode: 'needs_approval' },
      { tool: 'copy_from_box', pattern: '*', mode: 'needs_approval' },
      { tool: 'mcp__*', pattern: '*', mode: 'needs_approval' },
      // fase 14: la LIBRERIA è interna all'utente (documenti, grafici, file):
      // scrittura e lettura passano sempre; l'EXPORT chiede SEMPRE la card
      // (intercettato dal loop prima del gate, come lo scambio di file);
      // fill_credential ha la SUA card (mai auto-review); i contatti sono
      // visibili (find_contacts) ma salvarli chiede la card dell'utente
      { tool: 'write_document', pattern: '*', mode: 'always_allow' },
      { tool: 'edit_document', pattern: '*', mode: 'always_allow' },
      { tool: 'read_document', pattern: '*', mode: 'always_allow' },
      { tool: 'visualize', pattern: '*', mode: 'always_allow' },
      { tool: 'save_to_library', pattern: '*', mode: 'always_allow' },
      { tool: 'list_library', pattern: '*', mode: 'always_allow' },
      { tool: 'export_from_library', pattern: '*', mode: 'needs_approval' },
      { tool: 'fill_credential', pattern: '*', mode: 'needs_approval' },
      { tool: 'request_secure_input', pattern: '*', mode: 'always_allow' },
      { tool: 'find_contacts', pattern: '*', mode: 'always_allow' },
      { tool: 'save_contact', pattern: '*', mode: 'always_allow' }
    ]
  })
}

export function setPermissions(cfg: PermissionsConfig): void {
  setSetting('permissions', cfg)
}

// ---- providers ----
export function listProviders(): import('../../shared/types').ProviderConfig[] {
  return getSetting<import('../../shared/types').ProviderConfig[]>('providers', [])
}

export function saveProviders(ps: import('../../shared/types').ProviderConfig[]): void {
  setSetting('providers', ps)
}

// ---- routines (attività ricorrenti, come le "Routines" dell'originale) ----
// fase 6: trigger esteso in trigger_json (schedule every, connector_poll,
// webhook, presence_return); la colonna schedule resta il cron delle routine
// pre-fase 6 e dei trigger cron.

export interface Routine {
  id: number; agent_id: string; title: string; prompt: string
  schedule: string; enabled: number; last_run: number | null; created_at: number
  /** fase 4: descrizione e fuso orario (update_state), chi ha creato la routine */
  description?: string; timezone?: string; provenance?: 'user' | 'agent' | 'template'
  /** fase 6: trigger esteso (null = cron della colonna schedule) */
  trigger?: RoutineTrigger | null
  /** fase 6: 1 = in pausa perché l'utente è via (riattivata solo al rientro) */
  paused_for_away?: number
  /** fase 6: ultimo poll eseguito (trigger connector_poll) */
  last_poll?: number | null
  /** Missed times are recovered from this instant on (0: since creation). Null: created before this rule. */
  catch_up_since?: number | null
  /** fase 18b (H7): modello PROPRIo (null = quello del bot) */
  providerId?: string | null
  model?: string | null
  thinking?: import('../../shared/types').ThinkingSetting | null
}

interface RoutineRow {
  id: number; agent_id: string; title: string; prompt: string; schedule: string
  enabled: number; last_run: number | null; created_at: number
  description?: string | null; timezone?: string | null; provenance?: string | null
  trigger_json?: string | null; paused_for_away?: number | null; last_poll?: number | null
  provider_id?: string | null; model?: string | null; thinking?: string | null; catch_up_since?: number | null
}

function rowToRoutine(r: RoutineRow): Routine {
  return {
    id: r.id, agent_id: r.agent_id, title: r.title, prompt: r.prompt, schedule: r.schedule,
    enabled: r.enabled, last_run: r.last_run, created_at: r.created_at,
    description: r.description ?? '', timezone: r.timezone ?? '',
    provenance: (r.provenance as Routine['provenance']) ?? 'user',
    trigger: r.trigger_json ? (JSON.parse(r.trigger_json) as RoutineTrigger) : null,
    paused_for_away: r.paused_for_away ?? 0,
    last_poll: r.last_poll ?? null,
    catch_up_since: r.catch_up_since ?? null,
    providerId: r.provider_id ?? null,
    model: r.model ?? null,
    thinking: (r.thinking as Routine['thinking']) ?? null
  }
}

export function listRoutines(agentId?: string): Routine[] {
  const q = agentId ? 'SELECT * FROM routines WHERE agent_id = ? ORDER BY id' : 'SELECT * FROM routines ORDER BY id'
  const rows = (agentId ? db().prepare(q).all(agentId) : db().prepare(q).all()) as unknown as RoutineRow[]
  return rows.map(rowToRoutine)
}

export function getRoutine(id: number): Routine | null {
  const r = db().prepare('SELECT * FROM routines WHERE id = ?').get(id) as RoutineRow | undefined
  return r ? rowToRoutine(r) : null
}

/** Campi opzionali alla creazione: le routine dell'agente (update_state) nascono in pausa con provenance 'agent' o 'template'. */
export interface CreateRoutineOpts {
  enabled?: number
  provenance?: 'user' | 'agent' | 'template'
  description?: string
  timezone?: string
  trigger?: RoutineTrigger
  /** fase 18b (H7): modello proprio (la RPC valida prima di arrivare qui) */
  providerId?: string | null
  model?: string | null
  thinking?: import('../../shared/types').ThinkingSetting | null
}

export function createRoutine(agentId: string, title: string, prompt: string, schedule: string, opts: CreateRoutineOpts = {}): Routine {
  const now = Date.now()
  const r = db()
    .prepare('INSERT INTO routines(agent_id, title, prompt, schedule, enabled, created_at, description, timezone, provenance, trigger_json, provider_id, model, thinking, catch_up_since) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,0)')
    .run(
      agentId, title, prompt, schedule, opts.enabled ?? 1, now, opts.description ?? '', opts.timezone ?? '',
      opts.provenance ?? 'user', opts.trigger ? JSON.stringify(opts.trigger) : null,
      opts.providerId ?? null, opts.model ?? null, opts.thinking ?? null
    )
  return {
    id: Number(r.lastInsertRowid), agent_id: agentId, title, prompt, schedule,
    enabled: opts.enabled ?? 1, last_run: null, created_at: now,
    description: opts.description ?? '', timezone: opts.timezone ?? '', provenance: opts.provenance ?? 'user',
    trigger: opts.trigger ?? null, paused_for_away: 0, last_poll: null, catch_up_since: 0,
    providerId: opts.providerId ?? null, model: opts.model ?? null, thinking: opts.thinking ?? null
  }
}

type StableSnapshot = Array<[string, string, string | null]>
const confirmedOnly = (rows: StableSnapshot): StableSnapshot => rows.map(([id, base]) => [id, base, null])

export function resetPollConfirmation(id: number): void {
  const field = 'trigger.stable.' + id
  const prior = getSetting<StableSnapshot>(field, [])
  if (!prior.some(row => row[2] !== null)) return
  // A missed reset must not let an old candidate survive an error or pause.
  if (!writeSetting(field, confirmedOnly(prior))) savePollState('trigger.stableReset.' + id, true)
}

// Called inside the transaction that replaces the snapshot. A rollback
// must restore the reset marker as well as the previous confirmed values.
export function takePollSnapshot(id: number): StableSnapshot {
  const prior = getSetting<StableSnapshot>('trigger.stable.' + id, [])
  const reset = 'trigger.stableReset.' + id
  if (!getSetting(reset, false)) return prior
  if (!db().prepare('DELETE FROM settings WHERE key=?').run(reset).changes) throw Error('Poll reset was not consumed')
  return confirmedOnly(prior)
}

// Invalidate outstanding reads even if the previous configuration is
// restored before the connector finishes. Retain the last confirmed value.
function invalidatePoll(id: number, resetConfirmation: boolean): void {
  const key = 'trigger.revision.' + id
  savePollState(key, getSetting<number>(key, 0) + 1)
  if (resetConfirmation) resetPollConfirmation(id)
}

export function updateRoutine(
  id: number,
  patch: Partial<Pick<Routine, 'enabled' | 'schedule' | 'title' | 'prompt' | 'description' | 'timezone' | 'provenance' | 'trigger' | 'paused_for_away' | 'providerId' | 'model' | 'thinking'>>
): void {
  const store = db()
  const write = () => writeRoutineUpdate(id, patch)
  if (patch.trigger !== undefined && !store.isTransaction) deliveryTransaction(store, write)
  else write()
}

function writeRoutineUpdate(id: number, patch: Parameters<typeof updateRoutine>[1]): void {
  const row = db().prepare('SELECT * FROM routines WHERE id = ?').get(id) as RoutineRow | undefined
  if (!row) return
  const cur = rowToRoutine(row)
  if (patch.trigger !== undefined) {
    patch = { ...patch, trigger: preserveCalendarArgs(cur.trigger, patch.trigger) }
  }
  const changed = patch.trigger !== undefined && JSON.stringify(cur.trigger) !== JSON.stringify(patch.trigger)
  const newWatch = patch.trigger !== undefined && routineSourceKey(cur) !== routineSourceKey({ ...cur, trigger: patch.trigger })
  if (cur.trigger?.type === 'folder_watch' && (newWatch || (cur.enabled && patch.enabled === 0))) {
    invalidatePoll(id, false)
    deleteSetting('trigger.folder.' + id)
  }
  if (cur.trigger?.type === 'connector_poll' && (changed || (cur.enabled && patch.enabled === 0))) {
    invalidatePoll(id, patch.enabled === 0 && !!cur.trigger.stableField)
  }
  if ((patch.enabled && !cur.enabled) || newWatch) deleteSetting('trigger.unreadable.' + id)
  if ((patch.enabled && !cur.enabled) || changed) {
    db().prepare('DELETE FROM settings WHERE key = ?').run('trigger.fail.' + id)
  }
  if (patch.trigger !== undefined) {
    if (changed) reconcileCalendar(db(), id, cur.trigger, patch.trigger)
    for (const kind of ['stable', 'price'] as const) {
      if (pollReferenceKey(cur.trigger, kind) !== pollReferenceKey(patch.trigger, kind)) {
        db().prepare('DELETE FROM settings WHERE key = ?').run(`trigger.${kind}.${id}`)
        if (kind === 'stable') deleteSetting('trigger.stableReset.' + id)
      }
    }
    // Changing the dataset invalidates the first snapshot. An interval
    // change alone must not swallow a new item in the next response.
    if (pollHistoryKey(cur.trigger) !== pollHistoryKey(patch.trigger)) {
      db().prepare('DELETE FROM settings WHERE key = ?').run('trigger.seen.' + id)
    }
  }
  // A time that passed while the person kept the routine paused, or before a
  // new schedule, was not missed. After an absence the pause was ours: it was.
  const timed = { ...cur, schedule: patch.schedule ?? cur.schedule, timezone: patch.timezone ?? cur.timezone,
    trigger: patch.trigger !== undefined ? patch.trigger : cur.trigger }
  const restarted = (patch.enabled && !cur.enabled && !cur.paused_for_away) || routineSourceKey(cur) !== routineSourceKey(timed)
  const catchUpSince = cur.catch_up_since != null && restarted ? Date.now() : cur.catch_up_since ?? null
  db()
    .prepare('UPDATE routines SET enabled=?, schedule=?, title=?, prompt=?, description=?, timezone=?, provenance=?, trigger_json=?, paused_for_away=?, provider_id=?, model=?, thinking=?, catch_up_since=? WHERE id=?')
    .run(
      patch.enabled ?? cur.enabled, patch.schedule ?? cur.schedule, patch.title ?? cur.title,
      patch.prompt ?? cur.prompt, patch.description ?? cur.description ?? '', patch.timezone ?? cur.timezone ?? '',
      patch.provenance ?? cur.provenance ?? 'user',
      patch.trigger !== undefined ? (patch.trigger ? JSON.stringify(patch.trigger) : null) : (cur.trigger ? JSON.stringify(cur.trigger) : null),
      patch.paused_for_away ?? cur.paused_for_away ?? 0,
      patch.providerId !== undefined ? patch.providerId : cur.providerId ?? null,
      patch.model !== undefined ? patch.model : cur.model ?? null,
      patch.thinking !== undefined ? patch.thinking : cur.thinking ?? null,
      catchUpSince,
      id
    )
}

export function touchRoutineRun(id: number, at = Date.now()): void {
  if (db().prepare('UPDATE routines SET last_run = ? WHERE id = ?').run(at, id).changes !== 1) {
    throw new DeliveryWriteError('Routine occurrence was not saved')
  }
}

/** Registra l'ultimo poll di un trigger connector_poll (il claim del poll). */
export function claimRoutinePoll(id: number, previous: number | null, at: number): boolean {
  const result = db().prepare(
    'UPDATE routines SET last_poll = ? WHERE id = ? AND enabled = 1 AND last_poll IS ?'
  ).run(at, id, previous)
  return result.changes === 1
}

function clearRoutineSettings(id: number): void {
  deleteSetting('trigger.unreadable.' + id)
  deleteSetting('trigger.folder.' + id)
  db().prepare('DELETE FROM settings WHERE key IN (?,?,?,?,?)').run(
    'trigger.stableReset.' + id, 'trigger.fail.' + id, 'trigger.stable.' + id, 'trigger.revision.' + id, 'trigger.seen.' + id)
  db().prepare('DELETE FROM settings WHERE key = ?').run(`trigger.price.${id}`)
}

export function deleteRoutine(id: number): void {
  clearRoutineSettings(id)
  db().prepare('DELETE FROM routines WHERE id=?').run(id)
}

// ---- outbox (fase 6, finestre di consegna) ----

export interface OutboxRow {
  entry_id: number
  agent_id: string
  created_at: number
}

/** Trattiene l'entry di un messaggio send_to_user (consegnato alla prossima finestra). */
export function holdOutboxEntry(entryId: number, agentId: string, createdAt: number): void {
  const result = db().prepare('INSERT INTO outbox(entry_id, agent_id, created_at) VALUES(?,?,?)').run(entryId, agentId, createdAt)
  if (result.changes !== 1) throw Error('Delivery was not queued')
}

/** Le entry trattenute di un agente, in ordine. */
export function heldOutboxForAgent(agentId: string): OutboxRow[] {
  return db().prepare('SELECT * FROM outbox WHERE agent_id = ? ORDER BY entry_id').all(agentId) as unknown as OutboxRow[]
}

/** Tutte le entry trattenute, raggruppate per agente (consegna a finestra). */
export function allHeldOutbox(): OutboxRow[] {
  return db().prepare('SELECT * FROM outbox ORDER BY agent_id, entry_id').all() as unknown as OutboxRow[]
}

/** Segna consegnata (rimuove dalla outbox). */
export function releaseOutboxEntry(entryId: number): boolean {
  return db().prepare('DELETE FROM outbox WHERE entry_id = ?').run(entryId).changes === 1
}

// ---- task thread (fase 8, §3bis L7) ----

export type TaskStatus = 'working' | 'needs_input' | 'done' | 'failed' | 'cancelled'

export interface Task {
  id: number
  agent_id: string
  title: string
  status: TaskStatus
  created_at: number
  updated_at: number
  summary: string | null
  /** fase 8 (B1): nato da un turno non fidato (altro bot o evento esterno) */
  untrusted?: number
  /** fase 8 (B1): nato da un turno automatico (routine/trigger): outbox e tetto urgent anche nei suoi turni */
  automatic?: number
}

interface TaskRow {
  id: number; agent_id: string; title: string; status: string
  created_at: number; updated_at: number; summary: string | null
  untrusted?: number | null
  automatic?: number | null
}

function rowToTask(r: TaskRow): Task {
  return {
    id: r.id, agent_id: r.agent_id, title: r.title,
    status: r.status as TaskStatus,
    created_at: r.created_at, updated_at: r.updated_at, summary: r.summary,
    untrusted: r.untrusted ?? 0,
    automatic: r.automatic ?? 0
  }
}

/** Origine del turno che crea il task (fase 8, correzione B1): si propaga a tutti i turni del task. */
export interface CreateTaskOpts {
  untrusted?: boolean
  automatic?: boolean
}

export function createTask(agentId: string, title: string, opts: CreateTaskOpts = {}): Task {
  const now = Date.now()
  const r = db()
    .prepare("INSERT INTO tasks(agent_id, title, status, created_at, updated_at, untrusted, automatic) VALUES(?,?, 'working', ?, ?, ?, ?)")
    .run(agentId, title, now, now, opts.untrusted ? 1 : 0, opts.automatic ? 1 : 0)
  return {
    id: Number(r.lastInsertRowid), agent_id: agentId, title, status: 'working', created_at: now, updated_at: now, summary: null,
    untrusted: opts.untrusted ? 1 : 0, automatic: opts.automatic ? 1 : 0
  }
}

export function getTask(id: number): Task | null {
  const r = db().prepare('SELECT * FROM tasks WHERE id = ?').get(id) as TaskRow | undefined
  return r ? rowToTask(r) : null
}

export function listTasks(agentId?: string): Task[] {
  const q = agentId ? 'SELECT * FROM tasks WHERE agent_id = ? ORDER BY id DESC' : 'SELECT * FROM tasks ORDER BY id DESC'
  const rows = (agentId ? db().prepare(q).all(agentId) : db().prepare(q).all()) as unknown as TaskRow[]
  return rows.map(rowToTask)
}

/**
 * Fase 8 (correzione B2): task APERTI (working o needs_input) di un agente —
 * crea_task rifiuta oltre il tetto (5): senza limite un modello crea catene
 * di task annidati che girano all'infinito.
 */
export const MAX_OPEN_TASKS = 5

export function openTaskStates(agentId: string): Array<Pick<Task, 'id' | 'status'>> {
  return db().prepare("SELECT id, status FROM tasks WHERE agent_id = ? AND status IN ('working', 'needs_input') ORDER BY id")
    .all(agentId) as Array<Pick<Task, 'id' | 'status'>>
}

export function openTasksOf(agentId: string): number {
  const r = db()
    .prepare("SELECT COUNT(*) AS n FROM tasks WHERE agent_id = ? AND status IN ('working', 'needs_input')")
    .get(agentId) as { n: number }
  return r.n
}

/** Aggiorna stato/summary (touch di updated_at); stato finale solo transizioni valide. */
export function updateTask(id: number, patch: Partial<Pick<Task, 'status' | 'summary'>>): Task | null {
  // Check the transition in the write itself. A rejected transition must
  // leave the original summary and timestamp intact as well.
  db()
    .prepare(`UPDATE tasks
      SET status = COALESCE(?, status), summary = COALESCE(?, summary), updated_at = ?
      WHERE id = ? AND (status IN ('working', 'needs_input') OR status = COALESCE(?, status))`)
    .run(patch.status ?? null, patch.summary ?? null, Date.now(), id, patch.status ?? null)
  return getTask(id)
}

// ---- fase 18a (E4): uso registrato dei modelli (i dati della pagina Uso e
// costi della 18b) — SOLO numeri: mai testo dei messaggi, mai chiavi ----

export interface ModelUsageRecord {
  at?: number
  agentId: string | null
  providerId: string
  providerKind: string
  model: string
  source: string
  input: number
  output: number
  cacheRead?: number
  cacheWrite?: number
  costUsd: number | null
}

/**
 * Una riga di uso per una chiamata completata (l'usage del chunk finale).
 * La chiama ogni chiamante di llmStream con la sua `source`; senza usage la
 * chiamata si registra solo per le missioni, con prezzo sconosciuto.
 */
export function recordModelUsage(rec: ModelUsageRecord): void {
  if (currentMission() && !db().isTransaction) deliveryTransaction(db(), () => insertUsage(rec))
  else insertUsage(rec)
}

function insertUsage(rec: ModelUsageRecord, required = false) {
  const row = db()
    .prepare(
      `INSERT INTO model_usage(at, agent_id, provider_id, provider_kind, model, source, input, output, cache_read, cache_write, cost_usd, work)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      rec.at ?? Date.now(), rec.agentId, rec.providerId, rec.providerKind, rec.model, rec.source,
      rec.input, rec.output, rec.cacheRead ?? 0, rec.cacheWrite ?? 0, rec.costUsd, currentWork() ?? null
    )
  // An ignored INSERT still returns the previous lastInsertRowid.
  if (!row.changes && (required || currentMission())) {
    throw new Error(currentMission() ? 'Mission usage was not recorded' : 'Review usage was not recorded')
  }
  linkUsage(db(), row.lastInsertRowid)
  return row.lastInsertRowid
}

// A crash between dispatch and the provider response must leave a durable
// unknown cost. Finalize only the original row, even across a scope change.
export function reserveMissionCall(route: Pick<ModelUsageRecord, 'agentId' | 'providerId' | 'providerKind' | 'model' | 'source'>) {
  const root = currentMission()
  if (!root && route.source !== 'review') return
  const store = db()
  const id = deliveryTransaction(store, () => insertUsage({ ...route, input: 0, output: 0, costUsd: null }, true))
  const scope = root
    ? 'EXISTS (SELECT 1 FROM mission_usage WHERE usage_id=? AND root=?)'
    : "source='review' AND NOT EXISTS (SELECT 1 FROM mission_usage WHERE usage_id=?)"
  let recorded = false
  let priced = false
  return (usage?: Pick<ModelUsageRecord,'input'|'output'|'cacheRead'|'cacheWrite'|'costUsd'>) => {
    if (!usage || priced) return
    const counters = [usage.input, usage.output, usage.cacheRead ?? 0, usage.cacheWrite ?? 0]
    const cost = usage.costUsd ?? null
    // A malformed receipt must not lock out a later valid one. Empty SDK
    // counters alone cannot confirm a free call, but an explicit fee can.
    if (!counters.every(n => Number.isSafeInteger(n) && n >= 0)) return
    if (cost !== null && (!Number.isFinite(cost) || cost < 0)) return
    if (!counters.some(Boolean) && !cost) return
    if (recorded && cost === null) return
    // A later receipt can fill in a missing price, never revise the first
    // counters or replace an actual price (including zero). Mark success
    // only after SQLite accepts the write.
    const result = store.prepare(`UPDATE model_usage SET input=?, output=?, cache_read=?, cache_write=?, cost_usd=?
      WHERE id=? AND cost_usd IS NULL AND ${scope}
      AND (input=? AND output=? AND cache_read=? AND cache_write=?)`)
      .run(...counters, cost, id, id, ...(root ? [root] : []), ...(recorded ? counters : [0, 0, 0, 0]))
    if (result.changes) {
      recorded = true
      priced = cost !== null
    }
  }
}

/** What the given works cost, one row for each bot involved. */
export function workCosts(works: readonly string[]): WorkCosts {
  const keys = JSON.stringify(works)
  const counted = 'input+output+cache_read+cache_write'
  const rows = db().prepare(`SELECT work, agent_id AS agentId, sum(cost_usd) AS usd, sum(${counted}) AS tokens,
      count(*) AS calls, count(cost_usd) AS priced, sum(${counted}=0 AND cost_usd IS NULL) AS uncounted
    FROM model_usage WHERE work IN (SELECT value FROM json_each(?)) GROUP BY work, agent_id ORDER BY min(id)`)
    .all(keys) as unknown as WorkCosts['rows']
  const running = db().prepare(`SELECT DISTINCT json_extract(payload_json,'$.workKey') AS work FROM jobs
    WHERE status IN ('queued','leased') AND json_extract(payload_json,'$.workKey') IN (SELECT value FROM json_each(?))`)
    .all(keys).map(r => String(r.work))
  return { rows, running }
}

/**
 * The jobs that called a model in the period. A request is one job with all the turns and bots it
 * set going; so are a routine run and the greeting of a new bot. Calls made outside a job (memory
 * upkeep, say) or before jobs were recorded have no key: `callsOutside` counts them, the total does not.
 */
export function usageWorkCount(fromMs = 0, toMs = Number.MAX_SAFE_INTEGER): UsageWorkCount {
  return { ...db().prepare('SELECT count(DISTINCT work) AS works, count(*) - count(work) AS callsOutside FROM model_usage WHERE at >= ? AND at <= ?')
    .get(fromMs, toMs) } as unknown as UsageWorkCount
}

/** La chiave di raggruppamento di usage:summary (fase 18b, H6.1). */
export type UsageGroupBy = 'model' | 'agent' | 'source'

/**
 * L'aggregato in una finestra [fromMs, toMs] (facoltativi), per
 * provider_kind + model (default), bot o origine. costUsd è null solo se
 * TUTTE le righe del gruppo sono null; costPartial segnala i gruppi con
 * costo MISTO (alcune righe note, altre no — costo sottostimato, H0).
 */
export function modelUsageSummary(fromMs?: number, toMs?: number, groupBy: UsageGroupBy = 'model'): ModelUsageRow[] {
  const where = [
    ...(fromMs !== undefined ? ['mu.at >= ?'] : []),
    ...(toMs !== undefined ? ['mu.at <= ?'] : [])
  ]
  const params = [
    ...(fromMs !== undefined ? [fromMs] : []),
    ...(toMs !== undefined ? [toMs] : [])
  ]
  // fase 18b (H6.1): il gruppo per modello diventa provider_id + kind + model
  // (il prezzo personalizzato vive per providerId); per bot c'è il nome
  // (LEFT JOIN: le chiamate senza bot → null, etichetta «Sistema» nella UI)
  const dims =
    groupBy === 'agent' ? 'mu.agent_id' :
    groupBy === 'source' ? 'mu.source' :
    'mu.provider_id, mu.provider_kind, mu.model'
  const rows = db()
    .prepare(
      `SELECT mu.provider_id AS providerId, mu.provider_kind AS providerKind, mu.model AS model, mu.source AS source,
              mu.agent_id AS agentId, a.name AS agentName,
              COUNT(*) AS calls,
              SUM(mu.input) AS input, SUM(mu.output) AS output,
              SUM(mu.cache_read) AS cacheRead, SUM(mu.cache_write) AS cacheWrite,
              SUM(mu.cost_usd) AS knownCost, COUNT(mu.cost_usd) AS costRows
       FROM model_usage mu LEFT JOIN agents a ON a.id = mu.agent_id
       ${where.length ? ' WHERE ' + where.join(' AND ') : ''}
       GROUP BY ${dims}
       ORDER BY calls DESC`
    )
    .all(...params) as Array<{
      providerId: string | null; providerKind: string; model: string; source: string
      agentId: string | null; agentName: string | null
      calls: number; input: number; output: number; cacheRead: number; cacheWrite: number
      knownCost: number | null; costRows: number
    }>
  return rows.map((r) => ({
    calls: r.calls,
    input: r.input,
    output: r.output,
    cacheRead: r.cacheRead,
    cacheWrite: r.cacheWrite,
    // costo noto solo se ALMENO una riga lo aveva; le righe null non pesano
    costUsd: r.costRows > 0 ? (r.knownCost ?? 0) : null,
    // H0: righe MISTE (alcune con costo, altre no) → il totale è parziale
    costPartial: r.costRows > 0 && r.costRows < r.calls,
    providerId: groupBy === 'model' ? (r.providerId ?? '') : '',
    providerKind: groupBy === 'model' ? r.providerKind : '',
    model: groupBy === 'model' ? r.model : '',
    source: groupBy === 'source' ? r.source : '',
    agentId: groupBy === 'agent' ? r.agentId : null,
    agentName: groupBy === 'agent' ? r.agentName : null
  }))
}

export function promoteReply(id: number, agent: string, text: string, meta: Record<string, unknown>): void {
  // A restart must never observe a final answer without its metadata.
  const promote = () => {
    const row = db().prepare(`UPDATE entries SET kind='send-message', role='assistant', content=?, meta=?
      WHERE id=? AND agent_id=? AND kind='thinking' RETURNING created_at`).get(text, JSON.stringify(meta), id, agent)
    if (!row) throw Error('Missing reply entry')
    return { id, agentId: agent, createdAt: Number(row.created_at) }
  }
  saveReply(meta, promote)
}

const contextFloors = () => {
  const store = db()
  store.exec(`CREATE TABLE IF NOT EXISTS memory_context (
    agent TEXT PRIMARY KEY, digest TEXT NOT NULL, floor INTEGER NOT NULL
  )`)
  return store
}

/** What the chat holds so far stays readable and searchable, and no turn starts from it as a request. */
export function raiseHistoryFloor(agent: string): void {
  // No turn has this digest: the next one takes the floor again, never below this one.
  if (contextFloors().prepare(`INSERT OR REPLACE INTO memory_context
    SELECT ?, 'imported', coalesce(max(id),0) FROM entries WHERE agent_id=?`).run(agent, agent).changes !== 1) throw Error('History floor not saved')
}

export function memoryContextFloor(agent: string, digest: string, managed: boolean): number {
  const store = contextFloors()
  const prior = store.prepare('SELECT digest, floor FROM memory_context WHERE agent=?').get(agent)
  let floor = Number(prior?.floor ?? 0)
  if (prior?.digest !== digest && (digest !== 'offline' || prior)) {
    if (prior || managed)
      floor = Number(store.prepare('SELECT coalesce(max(id),0) AS last FROM entries WHERE agent_id=?').get(agent)?.last)
    store.prepare('INSERT OR REPLACE INTO memory_context VALUES(?,?,?)').run(agent, digest, floor)
  }
  return floor
}
