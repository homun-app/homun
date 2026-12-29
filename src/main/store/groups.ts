// Store dei GRUPPI (fase 10, T7): stanza con fino a 10 bot + l'utente. Il gruppo
// NON è una riga di agents (scelta motivata nel REPORT): vive in tabelle proprie
// — gruppi, membri, messaggi (con catena causale root/depth e reply_to),
// cursori di lettura per membro e registro dei turni (nonce univoco, outcome).
// La programmazione dei turni è in agent/group-turns.ts (puro): qui c'è la
// colla che registra, accoda job e scrive le righe di sistema.
import { teamColorOf, teamIconOf, type TeamColor, type TeamIcon } from '../../shared/team-look'
import type { DatabaseSync } from 'node:sqlite'
import { openChatText } from './chat-protection'
import { db, getAgent, listAgents, getEntries, addGrant, getSetting, setSetting } from './db'
import type { TranscriptEntry } from '../../shared/types'
import { bornInTeam } from '../../shared/work-cost'
import { collectPendingApprovals, missionGrantAllowed, squadApprovalCategory, missionGrantTarget, missionGrantKey, squadActivityCounters, MISSION_GRANT_MS, type SquadPendingApproval } from '../agent/squad-approvals'
import { missionRoot } from './mission-context'
import { onlyCoordinatorLeft } from './missions'
import { activeJobForAgent, agentRemovedForJobs, enqueueJob } from './jobs'
import { deliveryTransaction } from './delivery'
import {
  planGroupTurns, GROUP_HOURLY_CAP_TEXT, closingTurnNonce, shouldScheduleClosingTurn, memberWaitingForUser, type GroupPlanResult
} from '../agent/group-turns'
// Q1 (fase squadra): l'autonomia della squadra (pura, per la normalizzazione)
import { normalizeGroupAutonomy } from '../agent/squad-autonomy'

export const GROUPS_DDL = `
    CREATE TABLE IF NOT EXISTS groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      created_by TEXT NOT NULL,
      coordinator_id TEXT,
      created_at INTEGER NOT NULL,
      autonomy TEXT DEFAULT 'box',
      -- K2 (fase team-bot): archiviazione ed eliminazione morbide
      archived_at INTEGER,
      deleted_at INTEGER,
      -- What the person chose for the team (shared/team-look.ts). NULL = nothing chosen.
      icon TEXT,
      color TEXT,
      -- 1 = a bot wrote here and the person has not looked yet
      unread INTEGER DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS group_members (
      group_id INTEGER NOT NULL,
      agent_id TEXT NOT NULL,
      joined_at INTEGER NOT NULL,
      PRIMARY KEY (group_id, agent_id)
    );
    CREATE TABLE IF NOT EXISTS mission_specialists (
      root INTEGER NOT NULL REFERENCES team_missions(root) ON DELETE CASCADE,
      group_id INTEGER NOT NULL,
      member TEXT NOT NULL,
      PRIMARY KEY(root, member),
      FOREIGN KEY(group_id, member) REFERENCES group_members(group_id, agent_id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS group_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      group_id INTEGER NOT NULL,
      author_kind TEXT NOT NULL,
      author_id TEXT,
      author_name TEXT NOT NULL,
      text TEXT NOT NULL,
      reply_to INTEGER,
      root_id INTEGER,
      depth INTEGER NOT NULL DEFAULT 0,
      automatic INTEGER DEFAULT 0,
      summary INTEGER DEFAULT 0,
      created_at INTEGER NOT NULL,
      to_agent TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_group_messages ON group_messages(group_id, id);
    CREATE TABLE IF NOT EXISTS private_posts (
      root INTEGER PRIMARY KEY, group_id INTEGER NOT NULL, recipient TEXT NOT NULL, name TEXT NOT NULL,
      files TEXT NOT NULL, status TEXT NOT NULL, job INTEGER, evidence TEXT
    );
    CREATE INDEX IF NOT EXISTS private_group ON private_posts(group_id);
    CREATE TABLE IF NOT EXISTS private_chunks (
      root INTEGER, ordinal INTEGER, pos INTEGER, data BLOB NOT NULL, PRIMARY KEY(root,ordinal,pos)
    ) WITHOUT ROWID;
    CREATE TRIGGER IF NOT EXISTS remove_private_post AFTER DELETE ON group_messages BEGIN
      DELETE FROM private_chunks WHERE root=OLD.id;
      DELETE FROM private_posts WHERE root=OLD.id;
    END;
    CREATE INDEX IF NOT EXISTS idx_group_chain ON group_messages(group_id, root_id, id);
    CREATE TABLE IF NOT EXISTS group_cursors (
      group_id INTEGER NOT NULL,
      agent_id TEXT NOT NULL,
      last_seen INTEGER NOT NULL DEFAULT 0,
      direct_seen INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (group_id, agent_id)
    );
    CREATE TABLE IF NOT EXISTS group_turns (
      nonce TEXT PRIMARY KEY,
      group_id INTEGER NOT NULL,
      member_id TEXT NOT NULL,
      source_message_id INTEGER NOT NULL,
      outcome TEXT,
      started_at INTEGER,
      ended_at INTEGER,
      reason TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_group_turns_member ON group_turns(group_id, member_id);
  `

// ---- righe e tipi ----

export interface Group {
  id: number
  name: string
  description: string
  created_by: string
  coordinator_id: string | null
  created_at: number
  /** Q1 (fase squadra): 'ask' | 'box' | 'box_review' (default 'box') */
  autonomy: 'ask' | 'box' | 'box_review'
  /** K2 (fase team-bot): quando il team è stato archiviato (null = attivo) */
  archived_at: number | null
  /** K2 (fase team-bot): eliminazione morbida, recuperabile 30 giorni (null = non eliminato) */
  deleted_at: number | null
  /** null = nothing chosen, or a name this version does not know */
  icon: TeamIcon | null
  color: TeamColor | null
  /** 1 = a bot wrote here and the person has not looked yet */
  unread: number
}

interface GroupRow {
  id: number; name: string; description: string; created_by: string
  coordinator_id: string | null; created_at: number; autonomy?: string | null
  archived_at?: number | null; deleted_at?: number | null
  icon?: string | null; color?: string | null; unread?: number | null
}

export interface GroupMessage {
  id: number
  group_id: number
  /** Q4 (fase squadra): 'relay'/'artifact' = sola visualizzazione (payload JSON nel testo) */
  author_kind: 'user' | 'agent' | 'system' | 'relay' | 'artifact'
  author_id: string | null
  author_name: string
  text: string
  reply_to: number | null
  root_id: number | null
  depth: number
  automatic: number
  /** fase 16b (S1.2): il riepilogo di chiusura del coordinatore */
  summary: number
  created_at: number
  /** the bot the user is writing to beside the team chat: every message of that chain has it */
  direct: string | null
}

interface GroupMessageRow {
  id: number; group_id: number; author_kind: string; author_id: string | null; author_name: string
  text: string; reply_to: number | null; root_id: number | null; depth: number
  automatic: number | null; summary: number | null; created_at: number; direct: string | null
}

export type GroupTurnOutcome = 'SENT' | 'PASS' | 'TIMEOUT' | 'CANCELLED' | 'ERROR' | 'SKIPPED'

export interface GroupTurn {
  nonce: string
  group_id: number
  member_id: string
  source_message_id: number
  outcome: GroupTurnOutcome | null
  started_at: number | null
  ended_at: number | null
  /** correzione C5: il motivo di uno SKIPPED (giro sospeso per rate limit); correzione E2: 'testo non pubblicato' su un PASS senza pass esplicito */
  reason?: string | null
}

function rowToGroup(r: GroupRow): Group {
  return {
    id: r.id, name: r.name, description: r.description, created_by: r.created_by,
    coordinator_id: r.coordinator_id, created_at: r.created_at,
    autonomy: normalizeGroupAutonomy(r.autonomy),
    archived_at: r.archived_at ?? null,
    deleted_at: r.deleted_at ?? null,
    icon: teamIconOf(r.icon),
    color: teamColorOf(r.color),
    unread: r.unread ?? 0
  }
}

function rowToMessage(r: GroupMessageRow): GroupMessage {
  return {
    id: r.id, group_id: r.group_id, author_kind: r.author_kind as GroupMessage['author_kind'],
    author_id: r.author_id, author_name: r.author_name,
    text: openChatText(db(), 'group_messages', r.group_id, r.id, r.text), reply_to: r.reply_to,
    root_id: r.root_id, depth: r.depth, automatic: r.automatic ?? 0, summary: r.summary ?? 0, created_at: r.created_at,
    direct: r.direct ?? null
  }
}

// ---- CRUD gruppi e membri ----

/**
 * Crea il gruppo con i membri (il creatore è aggiunto se manca; errore oltre i
 * 10 bot per la creazione manuale). Fase 16b (S1.1): senza coordinatorId esplicito il coordinatore è il
 * bot che crea (sempre membro): un gruppo senza coordinatore non esiste più.
 */
export function createGroup(
  name: string,
  description: string,
  createdBy: string,
  memberIds: string[],
  coordinatorId: string | null = null
): Group {
  // fase 16b (S1.3): createdBy 'user' non è un bot — non entra nei membri e
  // non può essere il coordinatore di default (la RPC lo valida prima)
  const isUser = createdBy === 'user'
  const members = [...new Set([...memberIds, ...(isUser ? [] : [createdBy])])]
  const coordinator = coordinatorId ?? (isUser ? members[0] ?? null : createdBy)
  const now = Date.now()
  const r = db()
    .prepare("INSERT INTO groups(name, description, created_by, coordinator_id, created_at, autonomy) VALUES(?,?,?,?,?,'box')")
    .run(name, description, createdBy, coordinator, now)
  const id = Number(r.lastInsertRowid)
  const ins = db().prepare('INSERT INTO group_members(group_id, agent_id, joined_at) VALUES(?,?,?)')
  let joined = now
  for (const m of members) {
    // ordine di ingresso deterministico anche nello stesso millisecondo (è
    // l'ordine con cui si elegge il coordinatore, S1.1)
    ins.run(id, m, joined)
    joined += 1
  }
  return { id, name, description, created_by: createdBy, coordinator_id: coordinator, created_at: now, autonomy: 'box', archived_at: null, deleted_at: null, icon: null, color: null, unread: 0 }
}

export function getGroup(id: number): Group | null {
  const r = db().prepare('SELECT * FROM groups WHERE id = ?').get(id) as GroupRow | undefined
  return r ? rowToGroup(r) : null
}

export function updateGroup(
  id: number,
  patch: Partial<Pick<Group, 'name' | 'description' | 'coordinator_id' | 'autonomy' | 'icon' | 'color'>>
): void {
  const cur = getGroup(id)
  if (!cur) return
  // Q1 (fase squadra): l'autonomia si NORMALIZZA — mai valori fantasma nel DB
  const autonomy = patch.autonomy !== undefined ? normalizeGroupAutonomy(patch.autonomy) : cur.autonomy
  db()
    .prepare('UPDATE groups SET name=?, description=?, coordinator_id=?, autonomy=? WHERE id=?')
    .run(patch.name ?? cur.name, patch.description ?? cur.description, patch.coordinator_id ?? cur.coordinator_id, autonomy, id)
  // On their own, and only when asked: null goes back to nothing chosen, and any
  // other change leaves alone a name written by a later Homun.
  if (patch.icon !== undefined) db().prepare('UPDATE groups SET icon=? WHERE id=?').run(patch.icon, id)
  if (patch.color !== undefined) db().prepare('UPDATE groups SET color=? WHERE id=?').run(patch.color, id)
}

/** The person saw this many. False, and still marked, when another one arrived in the meantime. */
export function markGroupSeen(id: number, unread: number): boolean {
  return db().prepare('UPDATE groups SET unread = 0 WHERE id = ? AND unread = ? AND unread <> 0').run(id, unread).changes > 0
}

/**
 * Fase 16b (S1.1): il coordinatore è obbligatorio. Se manca, non è più
 * membro o è stato archiviato o eliminato, si assegna created_by se è ancora
 * membro, altrimenti il primo membro rimasto in ordine di ingresso: sempre un
 * bot attivo, se ce n'è uno. Se non ce ne sono, chi coordina resta lui. La
 * riga di sistema la scrive il chiamante (qui non c'è l'emit). Idempotente.
 */
export function ensureGroupCoordinator(groupId: number): { changed: boolean; coordinatorId: string | null } {
  const g = getGroup(groupId)
  if (!g) return { changed: false, coordinatorId: null }
  const all = groupMemberIds(groupId)
  const live = new Set(listAgents().map((a) => a.id))
  const active = all.filter((id) => live.has(id))
  if (g.coordinator_id && (active.length ? active : all).includes(g.coordinator_id)) {
    return { changed: false, coordinatorId: g.coordinator_id }
  }
  const members = active.length ? active : all
  const next = members.includes(g.created_by) ? g.created_by : members[0] ?? null
  // first the jobs: stopped halfway, the team is still found without a guide and repaired
  if (g.coordinator_id) endMissionsLedBy(groupId, g.coordinator_id)
  db().prepare('UPDATE groups SET coordinator_id=? WHERE id=?').run(next, groupId)
  return { changed: true, coordinatorId: next }
}

/**
 * A long job belongs to the bot that opened it, and nobody else can finish it:
 * when that bot no longer leads, the job shows as cancelled instead of waiting
 * for ever. A report already delivered stays, the person can still review it.
 */
function endMissionsLedBy(groupId: number, coordinatorId: string): void {
  const open = db().prepare(`SELECT root FROM team_missions m WHERE group_id=? AND coordinator=? AND state IN ('open','paused','planning')
    AND NOT EXISTS (SELECT 1 FROM group_messages g WHERE g.root_id=m.root AND g.author_id=m.coordinator AND g.summary=1)`).all(groupId, coordinatorId)
  for (const { root } of open) {
    db().prepare(`UPDATE group_turns SET outcome='CANCELLED', ended_at=? WHERE outcome IS NULL AND nonce IN
      (SELECT json_extract(payload_json,'$.nonce') FROM jobs WHERE status='queued' AND json_extract(payload_json,'$.missionId')=?)`).run(Date.now(), root)
    db().prepare("DELETE FROM jobs WHERE status='queued' AND json_extract(payload_json,'$.missionId')=?").run(root)
    db().prepare("UPDATE team_missions SET state='cancelled' WHERE root=?").run(root)
  }
}

/**
 * Fase 16b (S1.1, migrazione): all'avvio, ogni gruppo ha un coordinatore
 * valido (ensureGroupCoordinator). Silenziosa e idempotente: niente righe di
 * sistema per la migrazione. Si chiudono anche i turni aperti il cui
 * lavoro non c'è più: terrebbero la squadra occupata per sempre.
 */
export function migrateGroupCoordinators(): void {
  db().prepare(`UPDATE group_turns SET outcome='CANCELLED', ended_at=? WHERE outcome IS NULL AND nonce NOT IN
    (SELECT json_extract(payload_json,'$.nonce') FROM jobs WHERE kind='group-turn' AND status IN ('queued','leased')
      AND json_extract(payload_json,'$.nonce') IS NOT NULL)`).run(Date.now())
  for (const g of listGroups()) {
    // an archived team chooses when it comes back, and says so
    if (g.coordinator_id && (g.archived_at !== null || g.deleted_at !== null)) continue
    ensureGroupCoordinator(g.id)
  }
}

/**
 * Q1 (fase squadra), migrazione: aggiunge groups.autonomy ai DB esistenti —
 * ogni squadra esistente (e ogni NULL futuro) vale 'box', il default della
 * spec. Idempotente e silenziosa, come le altre migrazioni.
 */
export function migrateGroupAutonomy(dbs: DatabaseSync): void {
  const cols = dbs.prepare("SELECT name FROM pragma_table_info('groups')").all() as Array<{ name: string }>
  if (!cols.some((c) => c.name === 'autonomy')) {
    dbs.exec("ALTER TABLE groups ADD COLUMN autonomy TEXT DEFAULT 'box'")
  }
  dbs.exec("UPDATE groups SET autonomy = 'box' WHERE autonomy IS NULL")
}

/** Tutti i gruppi (la sidebar li mostra in una sezione propria). */
export function listGroups(): Group[] {
  return (db().prepare('SELECT * FROM groups ORDER BY id').all() as unknown as GroupRow[]).map(rowToGroup)
}

/**
 * I gruppi di cui un bot è membro (list_agents li mostra al modello).
 * K2 (fase team-bot): i team ARCHIVIATI o ELIMINATI non contano — non si
 * mostrano al modello, non ricevono deleghe e non svegliano nessuno.
 */
export function groupsOfMember(agentId: string): Group[] {
  return (db().prepare(`
    SELECT g.* FROM groups g JOIN group_members m ON m.group_id = g.id
    WHERE m.agent_id = ? AND g.archived_at IS NULL AND g.deleted_at IS NULL
    ORDER BY g.id
  `).all(agentId) as unknown as GroupRow[]).map(rowToGroup)
}

export function groupMemberIds(groupId: number, missionId?: number): string[] {
  if (missionId !== undefined) {
    // Existing missions without an explicit membership snapshot stay with
    // their coordinator. Rejoining a team does not restore old delegations.
    const members = db().prepare(`SELECT g.agent_id FROM group_members g
      JOIN agents a ON a.id=g.agent_id AND a.parent_id IS NULL AND a.archived_at IS NULL AND a.deleted_at IS NULL
      JOIN team_missions m ON m.group_id=g.group_id AND m.root=?
      LEFT JOIN mission_specialists s ON s.root=m.root AND s.member=g.agent_id AND s.group_id=g.group_id
      WHERE g.group_id=? AND (g.agent_id=m.coordinator OR s.member IS NOT NULL)
      ORDER BY g.joined_at, g.agent_id`).all(missionId, groupId)
    return members.map(row => String(row.agent_id))
  }
  return (db().prepare('SELECT agent_id FROM group_members WHERE group_id = ? ORDER BY joined_at, agent_id').all(groupId) as Array<{ agent_id: string }>).map((r) => r.agent_id)
}

export function isGroupMember(groupId: number, agentId: string): boolean {
  return !!db().prepare('SELECT 1 FROM group_members WHERE group_id = ? AND agent_id = ?').get(groupId, agentId)
}

export function addGroupMember(groupId: number, agentId: string): void {
  db().prepare('INSERT OR IGNORE INTO group_members(group_id, agent_id, joined_at) VALUES(?,?,?)').run(groupId, agentId, Date.now())
}

/**
 * Fase 16b (S1.1): la rimozione di un membro riporta anche il cambio di
 * coordinatore, se il coordinatore era lui — il nuovo è il primo membro
 * rimasto in ordine di ingresso (ensureGroupCoordinator). Il chiamante
 * scrive la riga di sistema nel gruppo.
 * S4 (fase squadra-sicurezza-2): revoca anche i grant di missione di quella
 * squadra per quel bot (squad:<gid>|…) — uscendo, perde i permessi della
 * squadra fino alla scadenza NON vale più.
 */
export function removeGroupMember(groupId: number, agentId: string): { coordinatorChanged: boolean } {
  return deliveryTransaction(db(), () => {
    db().prepare('DELETE FROM group_members WHERE group_id = ? AND agent_id = ?').run(groupId, agentId)
    db().prepare('DELETE FROM group_cursors WHERE group_id = ? AND agent_id = ?').run(groupId, agentId)
    db().prepare('DELETE FROM grants WHERE target LIKE ? AND agent_id = ?').run(`squad:${groupId}|%`, agentId)
    // i turni PIANIFICATI e non partiti si chiudono: altrimenti resterebbero
    // "in coda" per sempre e la fusione silenzierebbe il membro ri-aggiunto
    db().prepare(`
      UPDATE group_turns SET outcome = 'CANCELLED', ended_at = ?
      WHERE group_id = ? AND member_id = ? AND started_at IS NULL AND outcome IS NULL
    `).run(Date.now(), groupId, agentId)
    const r = ensureGroupCoordinator(groupId)
    cancelMissionTurns(db(), agentId, Date.now(), groupId)
    cancelMemberGroupJobs(db(), groupId, agentId)
    return { coordinatorChanged: r.changed }
  })
}

/**
 * Fase 10 (residuo della cascata): l'agente eliminato esce da tutti i gruppi.
 * Fase 16b (S1.1): i gruppi di cui era coordinatore eleggono il primo membro
 * rimasto — la lista dei cambi torna al chiamante per le righe di sistema.
 */
export function removeAgentMemberships(agentId: string): Array<{ groupId: number; coordinatorId: string | null }> {
  const affected = groupsOfMember(agentId).map((g) => g.id)
  db().prepare('DELETE FROM group_members WHERE agent_id = ?').run(agentId)
  db().prepare('DELETE FROM group_cursors WHERE agent_id = ?').run(agentId)
  const changed: Array<{ groupId: number; coordinatorId: string | null }> = []
  for (const gid of affected) {
    const r = ensureGroupCoordinator(gid)
    if (r.changed) changed.push({ groupId: gid, coordinatorId: r.coordinatorId })
  }
  return changed
}

// ---- K2 (fase team-bot): archiviazione ed eliminazione morbide ----

/** Segna il momento dell'archiviazione del team (null = di nuovo attivo). */
export function setGroupArchived(groupId: number, at: number | null): void {
  db().prepare('UPDATE groups SET archived_at = ? WHERE id = ?').run(at, groupId)
}

/** Segna il momento dell'eliminazione morbida del team (null = ripristinato). */
export function setGroupDeleted(groupId: number, at: number | null): void {
  db().prepare('UPDATE groups SET deleted_at = ? WHERE id = ?').run(at, groupId)
}

/** K2: i team eliminati che hanno superato i 30 giorni di recupero. */
export function expiredRemovedGroupIds(now: number, retentionMs: number): number[] {
  return (
    db()
      .prepare('SELECT id FROM groups WHERE deleted_at IS NOT NULL AND deleted_at <= ?')
      .all(now - retentionMs) as Array<{ id: number }>
  ).map((r) => r.id)
}

/**
 * Fase 16b (S1.3): cancella la squadra e i suoi messaggi; i bot restano.
 * Anche cursori, registro dei turni e job group-turn in coda.
 * S4 (fase squadra-sicurezza-2): revoca TUTTI i grant di missione della
 * squadra (squad:<gid>|…) — la squadra non c'è più, i suoi permessi nemmeno.
 */
export function deleteGroup(dbs: DatabaseSync, groupId: number): void {
  cancelGroupJobs(dbs, groupId)
  dbs.prepare('DELETE FROM team_missions WHERE group_id=?').run(groupId)
  dbs.prepare('DELETE FROM group_messages WHERE group_id = ?').run(groupId)
  dbs.prepare('DELETE FROM group_members WHERE group_id = ?').run(groupId)
  dbs.prepare('DELETE FROM group_cursors WHERE group_id = ?').run(groupId)
  dbs.prepare('DELETE FROM group_turns WHERE group_id = ?').run(groupId)
  dbs.prepare('DELETE FROM grants WHERE target LIKE ?').run(`squad:${groupId}|%`)
  dbs.prepare('DELETE FROM groups WHERE id = ?').run(groupId)
}

// ---- messaggi ----

export interface NewGroupMessage {
  groupId: number
  authorKind: 'user' | 'agent' | 'system' | 'relay' | 'artifact'
  authorId: string | null
  authorName: string
  text: string
  replyTo?: number | null
  rootId?: number | null
  depth?: number
  automatic?: boolean
  /** fase 16b (S1.2): il riepilogo di chiusura del coordinatore */
  summary?: boolean
  /** something to look at, even if it is not a bot that writes: a document, not every file */
  news?: boolean
  /** the user writes to this bot alone, beside the team chat */
  to?: string
}

export function addGroupMessage(m: NewGroupMessage): GroupMessage {
  const r = db()
    .prepare(`INSERT INTO group_messages(group_id, author_kind, author_id, author_name, text, reply_to, root_id, depth, automatic, summary, created_at, to_agent)
              VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(m.groupId, m.authorKind, m.authorId, m.authorName, m.text, m.replyTo ?? null, m.rootId ?? null, m.depth ?? 0, m.automatic ? 1 : 0, m.summary ? 1 : 0, Date.now(), m.to ?? null)
  const id = Number(r.lastInsertRowid)
  // The team row stays marked until the person looks. While somebody works, the row says that instead.
  if (m.authorKind === 'agent' || m.news) db().prepare('UPDATE groups SET unread = unread + 1 WHERE id = ?').run(m.groupId)
  // catena: un messaggio a depth 0 SENZA root apre una catena ed è root di sé
  if ((m.depth ?? 0) === 0 && (m.rootId ?? null) === null) {
    db().prepare('UPDATE group_messages SET root_id = ? WHERE id = ?').run(id, id)
  }
  return getGroupMessage(id)!
}

// The caller notifies the team once after commit, including any system notice.
// Mission commands already own a transaction and schedule their own root.
export function postGroupMessage(input: NewGroupMessage, opening?: { entryId: number; nonce: string }): GroupMessage & { wakes: boolean } {
  return deliveryTransaction(db(), () => {
    const message = addGroupMessage(input)
    // Bind the ordinary post to its exact opening before scheduling peers.
    // A restart must not infer ownership from text or timestamps.
    if (opening) {
      const linked = db().prepare(`UPDATE entries SET meta=json_set(meta,'$.missionPostId',?)
        WHERE id=? AND agent_id=? AND kind='message' AND role='user'
        AND json_extract(meta,'$.groupTurnNonce')=? AND json_extract(meta,'$.missionRoot')=?
        AND json_extract(meta,'$.groupId')=? AND json_type(meta,'$.missionPostId') IS NULL`)
        .run(message.id, opening.entryId, message.author_id, opening.nonce, message.root_id, message.group_id)
      if (!linked.changes) throw Error('Mission opening unavailable or already posted')
    }
    const { plan } = scheduleTurnsForMessage(message, () => undefined)
    return { ...message, wakes: plan.turns.length + plan.skipped.length > 0 }
  })
}

// Agent-authored replies and quoted context must never address private files or answers.
/** `beside`: the bot whose own conversation with the user is being read, null for the team chat. */
export function publicGroupMessage(group: number, id: number, beside: string | null = null): GroupMessage | null {
  const post = getGroupMessage(id)
  if (!post || post.group_id !== group || (post.direct && post.direct !== beside) || db().prepare('SELECT 1 FROM private_posts WHERE root=?').get(post.root_id)) return null
  return post
}

const MESSAGE = '*, (SELECT r.to_agent FROM group_messages r WHERE r.id = COALESCE(m.root_id, m.id)) AS direct FROM group_messages m'

export function getGroupMessage(id: number): GroupMessage | null {
  const r = db().prepare(`SELECT ${MESSAGE} WHERE m.id = ?`).get(id) as GroupMessageRow | undefined
  return r ? rowToMessage(r) : null
}

export function groupMessages(groupId: number, afterId = 0): GroupMessage[] {
  return (db().prepare(`SELECT ${MESSAGE} WHERE m.group_id = ? AND m.id > ? ORDER BY m.id`).all(groupId, afterId) as unknown as GroupMessageRow[]).map(rowToMessage)
}

/** The last messages of a team, oldest first. */
export function latestGroupMessages(groupId: number, limit: number): GroupMessage[] {
  return (db().prepare(`SELECT ${MESSAGE} WHERE m.group_id = ? ORDER BY m.id DESC LIMIT ?`).all(groupId, limit) as unknown as GroupMessageRow[]).map(rowToMessage).reverse()
}

export function lastGroupMessageId(groupId: number): number {
  const r = db().prepare('SELECT MAX(id) AS max FROM group_messages WHERE group_id = ?').get(groupId) as { max: number | null }
  return r.max ?? 0
}

/** Fase 16b (S2): l'attività recente del gruppo (null se non ha messaggi). */
export function lastGroupMessageAt(groupId: number): number | null {
  const r = db().prepare('SELECT MAX(created_at) AS t FROM group_messages WHERE group_id = ?').get(groupId) as { t: number | null }
  return r.t ?? null
}

/** I post di bot del gruppo nell'ultima ora (il tetto orario del planner). */
export function botPostsLastHour(groupId: number, now: number): number {
  const r = db().prepare("SELECT COUNT(*) AS n FROM group_messages WHERE group_id = ? AND author_kind = 'agent' AND created_at > ? AND id > ?").get(groupId, now - 3_600_000, teamFloor(groupId)) as { n: number }
  return r.n
}

// ---- cursori di lettura ----

export function getGroupCursor(groupId: number, agentId: string): number {
  const r = db().prepare('SELECT last_seen FROM group_cursors WHERE group_id = ? AND agent_id = ?').get(groupId, agentId) as { last_seen: number } | undefined
  return Math.max(r?.last_seen ?? 0, teamFloor(groupId))
}

// Up to here the chat came from a copy: history to read, for every member present or future.
const teamFloor = (groupId: number): number => getSetting<number>(`copy.team.${groupId}`, 0)
export const raiseTeamFloor = (groupId: number, lastId: number): void => setSetting(`copy.team.${groupId}`, lastId)

/** How far a bot has read what the user writes to it alone. */
export function getDirectCursor(groupId: number, agentId: string): number {
  const r = db().prepare('SELECT direct_seen FROM group_cursors WHERE group_id = ? AND agent_id = ?').get(groupId, agentId)
  return Math.max(Number(r?.direct_seen ?? 0), teamFloor(groupId))
}
export function setDirectCursor(groupId: number, agentId: string, seen: number): void {
  db().prepare(`INSERT INTO group_cursors(group_id, agent_id, direct_seen) VALUES(?,?,?)
                ON CONFLICT(group_id, agent_id) DO UPDATE SET direct_seen = MAX(direct_seen, excluded.direct_seen)`).run(groupId, agentId, seen)
}

export function setGroupCursor(groupId: number, agentId: string, lastSeen: number): void {
  db().prepare(`INSERT INTO group_cursors(group_id, agent_id, last_seen) VALUES(?,?,?)
                ON CONFLICT(group_id, agent_id) DO UPDATE SET last_seen = excluded.last_seen`)
    .run(groupId, agentId, lastSeen)
}

// ---- registro dei turni ----

/** Registra il turno PIANIFICATO (nonce univoco): false se già presente (dedup). */
export function registerPlannedTurn(input: { nonce: string; groupId: number; memberId: string; sourceMessageId: number }): boolean {
  const r = db()
    .prepare('INSERT OR IGNORE INTO group_turns(nonce, group_id, member_id, source_message_id) VALUES(?,?,?,?)')
    .run(input.nonce, input.groupId, input.memberId, input.sourceMessageId)
  return Number(r.changes) > 0
}

export function groupTurnByNonce(nonce: string): GroupTurn | null {
  const r = db().prepare('SELECT * FROM group_turns WHERE nonce = ?').get(nonce) as
    | { nonce: string; group_id: number; member_id: string; source_message_id: number; outcome: string | null; started_at: number | null; ended_at: number | null; reason?: string | null }
    | undefined
  return r ? { ...r, outcome: (r.outcome as GroupTurnOutcome | null) ?? null } : null
}

export function startGroupTurn(nonce: string, at: number): void {
  db().prepare('UPDATE group_turns SET started_at = COALESCE(started_at, ?) WHERE nonce = ?').run(at, nonce)
}

/**
 * Chiude il turno con l'esito. UPSERT: la riga di pianificazione di solito
 * esiste già, ma un esito senza di essa (job orfano, gruppo cancellato dopo
 * l'accodamento) va comunque registrato. Correzione E2 (terzo giro): un PASS
 * senza pass esplicito porta il motivo 'testo non pubblicato' — si distingue
 * dal silenzio scelto nel registro dei turni.
 */
export function finishGroupTurn(nonce: string, outcome: GroupTurnOutcome, at: number, reason?: string): void {
  db().prepare(`
    INSERT INTO group_turns(nonce, group_id, member_id, source_message_id, outcome, ended_at, reason)
    VALUES(?, 0, '', 0, ?, ?, ?)
    ON CONFLICT(nonce) DO UPDATE SET outcome = excluded.outcome, ended_at = excluded.ended_at, reason = excluded.reason
  `).run(nonce, outcome, at, reason ?? null)
}

/** I turni PIANIFICATI (non ancora partiti) di un gruppo: la fusione del planner. */
export function pendingTurnNonces(groupId: number): string[] {
  return (db().prepare('SELECT nonce FROM group_turns WHERE group_id = ? AND started_at IS NULL AND outcome IS NULL').all(groupId) as Array<{ nonce: string }>).map((r) => r.nonce)
}

/** Tutti i nonce del gruppo (la dedup del planner). */
export function groupTurnNonces(groupId: number): string[] {
  return (db().prepare('SELECT nonce FROM group_turns WHERE group_id = ?').all(groupId) as Array<{ nonce: string }>).map((r) => r.nonce)
}

/** Correzione C5: chiude un turno pianificato come SKIPPED col motivo (giro sospeso). */
export function skipGroupTurn(nonce: string, reason: string, at: number): void {
  db().prepare(`
    INSERT INTO group_turns(nonce, group_id, member_id, source_message_id, outcome, ended_at, reason)
    VALUES(?, 0, '', 0, 'SKIPPED', ?, ?)
    ON CONFLICT(nonce) DO UPDATE SET outcome = 'SKIPPED', ended_at = excluded.ended_at, reason = excluded.reason
  `).run(nonce, at, reason)
}

// ---- correzione C2: i dati del turno di chiusura del coordinatore ----

/**
 * Correzione C2: l'ultimo post di bot della catena, escluso un autore (i post
 * DEL COORDINATORE non sono consegne da riportare: le decide lui, in gruppo o
 * in chat diretta). Null se nella catena non ci sono consegne d'altri.
 */
export function lastBotPostAtInChain(groupId: number, rootId: number, exceptAuthorId?: string): number | null {
  const r = db().prepare(`
    SELECT MAX(created_at) AS t FROM group_messages
    WHERE group_id = ? AND root_id = ? AND author_kind = 'agent' AND author_id IS NOT ?
  `).get(groupId, rootId, exceptAuthorId ?? null) as { t: number | null }
  return r.t ?? null
}

/**
 * Correzione C2: l'ultimo riepilogo del coordinatore all'utente nella catena
 * (meta.groupChain). È ciò che "consuma" le consegne: se dopo la sua ultima
 * send arrivano altri post di bot, c'è qualcosa di nuovo da riportare. Un
 * coordinatore che ha solo tacito (pass) NON ha ancora riferito: il turno di
 * chiusura è esattamente per quello.
 * Fase 16b (S1.2): il riepilogo di chiusura ora vive NEL GRUPPO come
 * messaggio con summary = 1: anche quelli contano (se contassero solo le
 * vecchie send private, le consegne non si consumerebbero mai e il runner
 * riaccoderebbe la chiusura a ogni fine turno).
 */
export function coordinatorLastSendAt(groupId: number, rootId: number, coordinatorId: string): number | null {
  let sentAt: number | null = null
  for (const e of getEntries(coordinatorId)) {
    if (e.kind !== 'send-message') continue
    const c = (e.meta?.groupChain ?? null) as { groupId?: number; rootId?: number | null } | null
    if (c?.groupId === groupId && (c.rootId ?? null) === rootId) sentAt = Math.max(sentAt ?? 0, e.createdAt)
  }
  const row = db().prepare(`
    SELECT MAX(created_at) AS t FROM group_messages
    WHERE group_id = ? AND root_id = ? AND author_kind = 'agent' AND author_id = ? AND summary = 1
  `).get(groupId, rootId, coordinatorId) as { t: number | null }
  if (row.t) sentAt = Math.max(sentAt ?? 0, row.t)
  return sentAt
}

/**
 * Correzione C2: turni del gruppo PIANIFICATI (non partiti) o IN CORSO — il
 * turno appena chiuso ha già l'esito e non conta: se qui è 0, la catena si è
 * spenta.
 */
export function scopedTurns(groupId: number, missionId?: number, direct: string | null = null) {
  return db().prepare(`SELECT t.nonce, t.started_at FROM group_turns t
    LEFT JOIN group_messages g ON g.id=t.source_message_id
    LEFT JOIN group_messages r ON r.id=g.root_id
    LEFT JOIN team_missions m ON m.root=g.root_id AND m.group_id=t.group_id
    WHERE t.group_id=? AND t.outcome IS NULL AND m.root IS ? AND r.to_agent IS ?`).all(groupId, missionId ?? null, direct) as { nonce: string; started_at: number | null }[]
}

export function activeGroupTurnCount(groupId: number): number {
  const r = db().prepare('SELECT COUNT(*) AS n FROM group_turns WHERE group_id = ? AND outcome IS NULL').get(groupId) as { n: number }
  return r.n
}

/**
 * Correzione C2: accoda il turno di CHIUSURA del coordinatore per la catena
 * (nonce deterministico g<gruppo>:<coordinatore>:close<rootId>: al massimo uno
 * per catena, garantito dalla chiave unica del registro).
 */
export function scheduleClosingTurn(input: {
  groupId: number
  coordinatorId: string
  rootId: number
  sourceMessageId: number
  automatic?: boolean
  emit: (e: { type: 'groups' }) => void
  now?: number
}): boolean {
  const now = input.now ?? Date.now()
  const schedule = () => {
    if (agentRemovedForJobs(db(), input.coordinatorId)) return false
    const missionId = missionRoot(db(), input.groupId, input.rootId)
    const nonce = closingTurnNonce(input.groupId, input.coordinatorId, input.rootId)
    if (!registerPlannedTurn({ nonce, groupId: input.groupId, memberId: input.coordinatorId, sourceMessageId: input.sourceMessageId })) {
      return false
    }
    enqueueJob(db(), {
      agentId: input.coordinatorId,
      kind: 'group-turn',
      payload: {
        groupId: input.groupId,
        memberId: input.coordinatorId,
        nonce,
        sourceMessageId: input.sourceMessageId,
        rootId: input.rootId,
        closing: true,
        ...(missionId ? { missionId } : {}),
        ...(input.automatic ? { automatic: true } : {})
      },
      runAt: now,
      now
    })
    return true
  }
  // Agent retirement already owns the transaction and defers the event.
  const scheduled = db().isTransaction ? schedule() : deliveryTransaction(db(), schedule)
  if (!scheduled) return false
  input.emit({ type: 'groups' })
  return true
}

/**
 * Correzione C5: sospende il giro per limite d'uso del provider — i job
 * group-turn ANCORA IN CODA per il gruppo vengono annullati e i loro turni
 * registrati SKIPPED col motivo. I job già in esecuzione (leased) no: il loro
 * turno sta già gestendo il proprio rate limit. Torna i job annullati.
 */
export function suspendGroupTurns(dbs: DatabaseSync, groupId: number, reason: string, exceptJobId?: number): number {
  const rows = dbs.prepare(`
    SELECT id, json_extract(payload_json, '$.nonce') AS nonce FROM jobs
    WHERE kind = 'group-turn' AND status = 'queued'
      AND json_extract(payload_json, '$.groupId') = ?
      ${exceptJobId !== undefined ? 'AND id != ?' : ''}
  `).all(...(exceptJobId !== undefined ? [groupId, exceptJobId] : [groupId])) as Array<{ id: number; nonce: string | null }>
  for (const r of rows) {
    if (r.nonce) skipGroupTurn(r.nonce, reason, Date.now())
    dbs.prepare('DELETE FROM jobs WHERE id = ?').run(r.id)
  }
  return rows.length
}

/** Correzione C4: i post di bot per membro nella catena di root (input del planner). */
export function memberChainPosts(groupId: number, rootId: number): Record<string, number> {
  const rows = db().prepare(`
    SELECT author_id, COUNT(*) AS n FROM group_messages
    WHERE group_id = ? AND root_id = ? AND author_kind = 'agent' AND author_id IS NOT NULL
    GROUP BY author_id
  `).all(groupId, rootId) as Array<{ author_id: string; n: number }>
  return Object.fromEntries(rows.map((r) => [r.author_id, r.n]))
}

// ---- la colla: pianificare i turni per un messaggio nuovo ----

export interface ScheduledTurns {
  plan: GroupPlanResult
  /** i job group-turn accodati (agentId = membro) */
  jobs: Array<{ agentId: string; nonce: string }>
}

/**
 * Pianifica e accoda i turni generati da un messaggio nuovo del gruppo
 * (dell'utente o di un bot): registra i nonce, accoda i job group-turn e
 * scrive nel gruppo le righe di sistema (chiusura della catena, tetto orario
 * — quest'ultima una volta sola all'ora). Pura lettura degli agenti per i
 * nomi; il tempo passa da `now` (iniettabile nei test).
 */
export function scheduleTurnsForMessage(message: GroupMessage, emit: (e: { type: 'groups' }) => void, now = Date.now(), replacement?: string): ScheduledTurns {
  const group = getGroup(message.group_id)
  const result: ScheduledTurns = { plan: { turns: [], skipped: [], systemNotice: null, capNotice: false }, jobs: [] }
  // K2 (fase team-bot): un team archiviato o eliminato NON sveglia i membri
  if (!group || group.archived_at !== null || group.deleted_at !== null) return result
  // fase 16b (S1.2): un riepilogo NON genera turni (né righe di sistema)
  // Q4 (fase squadra): le righe relay/artifact sono di SOLA visualizzazione:
  // non svegliano nessuno e non contano nei turni o nei tetti del gruppo
  if (!group || message.author_kind === 'system' || message.author_kind === 'relay' || message.author_kind === 'artifact' || message.summary === 1) return result
  const missionId = missionRoot(db(), group.id, message.root_id)
  const memberIds = groupMemberIds(group.id, missionId)
  const members = memberIds
    .map((id) => getAgent(id))
    .filter((a): a is NonNullable<typeof a> => !!a)
    .map((a) => ({ id: a.id, name: a.name }))
  const plan = planGroupTurns({
    group: { id: group.id, coordinatorId: group.coordinator_id },
    mission: !!missionId,
    message: {
      id: message.id,
      authorKind: message.author_kind === 'user' ? 'user' : 'agent',
      authorId: message.author_id,
      // The user's explicit replacement is the sole candidate. Mentions
      // belong to the immutable original assignment, not this dispatch.
      text: replacement ? '' : message.text,
      depth: message.depth,
      summary: message.summary === 1,
      direct: message.direct
    },
    // The coordinator owns the brief. Specialists receive subsequent delegations.
    members: replacement ? members.filter(m => m.id === replacement) : missionId === message.id ? members.filter(m => m.id === group.coordinator_id) : members,
    pendingNonces: scopedTurns(group.id, missionId, message.direct).filter(t => t.started_at === null).map(t => t.nonce),
    existingNonces: groupTurnNonces(group.id),
    postsLastHour: botPostsLastHour(group.id, now),
    // correzione C4: il tetto per specialista conta i post della catena
    memberChainPosts: memberChainPosts(group.id, message.root_id ?? message.id)
  })
  result.plan = plan
  // le righe di sistema NON generano turni (autore sistema)
  if (plan.capNotice) {
    // il tetto si segnala UNA volta: se c'è già la stessa riga di sistema
    // nell'ultima ora, non si ripete
    const recent = groupMessages(group.id).filter((m) => m.author_kind === 'system' && m.text === GROUP_HOURLY_CAP_TEXT && m.created_at > now - 3_600_000)
    if (!recent.length) {
      addGroupMessage({ groupId: group.id, authorKind: 'system', authorId: null, authorName: 'sistema', text: GROUP_HOURLY_CAP_TEXT })
      emit({ type: 'groups' })
    }
  } else if (plan.systemNotice) {
    addGroupMessage({ groupId: group.id, authorKind: 'system', authorId: null, authorName: 'sistema', text: plan.systemNotice })
    emit({ type: 'groups' })
  }
  for (const t of plan.turns) {
    if (agentRemovedForJobs(db(), t.memberId)) continue
    if (!registerPlannedTurn({ nonce: t.nonce, groupId: group.id, memberId: t.memberId, sourceMessageId: message.id })) continue
    enqueueJob(db(), {
      agentId: t.memberId,
      kind: 'group-turn',
      payload: {
        groupId: group.id,
        memberId: t.memberId,
        nonce: t.nonce,
        sourceMessageId: message.id,
        ...(missionId ? { missionId } : {}),
        ...(message.automatic ? { automatic: true } : {})
      },
      runAt: now,
      now
    })
    result.jobs.push({ agentId: t.memberId, nonce: t.nonce })
  }
  return result
}

/**
 * La vista di un gruppo per la UI e per list_agents: membri coi nomi e flag
 * coordinatore (l'utente è sempre membro e non compare tra i bot).
 */
export function groupWithMembers(group: Group): {
  id: number; name: string; description: string; createdBy: string
  coordinatorId: string | null; members: Array<{ agentId: string; name: string; coordinator: boolean }>; createdAt: number
  lastMessageAt: number | null
  /** Q1 (fase squadra): l'autonomia della squadra per la UI */
  autonomy: Group['autonomy']
  /** K2 (fase team-bot): archiviazione / eliminazione morbide per la UI */
  archivedAt: number | null
  deletedAt: number | null
  icon: TeamIcon | null
  color: TeamColor | null
  unread: number
} {
  const names = new Map(listAgents().map((a) => [a.id, a.name]))
  return {
    id: group.id, name: group.name, description: group.description,
    createdBy: group.created_by, coordinatorId: group.coordinator_id,
    // X1 (fase sicurezza-beta16): un membro rimosso è fuori dal roster ma
    // resta nella riga del gruppo (K2 non tocca i dati): il NOME si legge
    // dalla sua riga, non mostriamo l'id nudo
    members: groupMemberIds(group.id).map((id) => ({
      agentId: id, name: names.get(id) ?? getAgent(id)?.name ?? id, coordinator: id === group.coordinator_id
    })),
    createdAt: group.created_at,
    lastMessageAt: lastGroupMessageAt(group.id),
    autonomy: group.autonomy,
    archivedAt: group.archived_at,
    deletedAt: group.deleted_at,
    icon: group.icon,
    color: group.color,
    unread: group.unread
  }
}

// ---- Q2 (fase squadra): la coda delle approvazioni della squadra ----

/**
 * Q2: le approvazioni in attesa nate dal lavoro di QUESTA squadra, dei membri
 * e dei loro sottoagenti (i figli sono righe agents con parent_id). Quelle
 * chieste in una chat privata o in un'altra squadra restano là. Per ognuna: bot,
 * strumento, frase leggibile (il content della card di oggi), categoria,
 * perché chiede e quando. L'ordine è dal più recente.
 */
export function pendingApprovalsForGroup(groupId: number): SquadPendingApproval[] {
  const members = groupMemberIds(groupId)
  const named = members
    .map((id) => getAgentRowName(id))
    .filter((m): m is { agentId: string; name: string } => !!m)
  const childrenOf = (memberId: string): Array<{ id: string; name: string }> =>
    (listAgents === undefined ? [] : familyIdsOf(memberId)).map((id) => ({ id, name: getAgentRowName(id)?.name ?? id }))
  return collectPendingApprovals(named, (id) => getEntries(id), childrenOf, (meta) => bornInTeam(meta, groupId))
}

/** il nome di un bot dalla riga agents (null se sparito) */
function getAgentRowName(id: string): { agentId: string; name: string } | null {
  const row = db().prepare('SELECT id, name FROM agents WHERE id = ?').get(id) as { id: string; name: string } | undefined
  return row ? { agentId: row.id, name: row.name } : null
}

/** i FIGLI (sottoagenti) di un bot: righe agents con parent_id = lui */
function familyIdsOf(memberId: string): string[] {
  return (db().prepare('SELECT id FROM agents WHERE parent_id = ?').all(memberId) as Array<{ id: string }>).map((r) => r.id)
}

/**
 * Q2: «Consenti per questa missione» — un grant per OGNI membro della squadra
 * con scadenza di 8 ore (addGrant con agent_id, senza tabelle nuove). SOLO per
 * le categorie sito-interattivo e squadra, MAI per l'insieme fisso: altrove
 * non fa niente (la card vale «una volta»). Torna quanti grant ha creato.
 * S1 (fase squadra-sicurezza): il target porta la SQUADRA e il CONFINE
 * dell'azione (squad:<gid>|site:<host> per il browser, squad:<gid>|agent:<id>
 * per la delega, squad:<gid>|<chiave> per gli altri) — senza un confine
 * preciso (host vuoto, destinatario assente) NON si crea nessun grant: la
 * decisione vale «una volta» e la coda la chiude così.
 */
export function applyMissionGrant(input: { agentId: string; approvalId: string; now: number }): number {
  const entry = getEntries(input.agentId).findLast(
    (e: TranscriptEntry) => (e.kind === 'approval' || e.kind === 'send-message') && e.meta?.approvalId === input.approvalId
  )
  const meta = (entry?.meta ?? {}) as Record<string, unknown>
  const tool = String(meta.tool ?? '')
  if (!entry || !tool) return 0
  if (meta.squadAlwaysAsk === true) return 0
  if (!missionGrantAllowed(squadApprovalCategory(entry), tool)) return 0
  const gid = Number(meta.squadId ?? 0)
  if (!gid || !getGroup(gid)) return 0
  const browserUrl = (meta.browser as { url?: string } | undefined)?.url ?? null
  const target = missionGrantTarget(tool, meta.input as Record<string, unknown>, browserUrl)
  if (target === null) return 0
  // S3 (fase squadra-sicurezza-2): update_group vale solo per la PROPRIA
  // squadra (il grant nasce squad:<gid>|group:<gid>), update_agent solo per
  // un bot MEMBRO di quella squadra (squad:<gid>|agent:<id>)
  if (tool === 'update_group' && target !== `group:${gid}`) return 0
  if (tool === 'update_agent' && !isGroupMember(gid, String((meta.input as Record<string, unknown>)?.agentId ?? ''))) return 0
  const expiresAt = input.now + MISSION_GRANT_MS
  const members = groupMemberIds(gid)
  for (const memberId of members) {
    addGrant(tool, missionGrantKey(gid, target), undefined, expiresAt, memberId)
  }
  return members.length
}

/**
 * Q2: i contatori di «Fatto da soli, senza chiederti» — file, comandi e
 * pagine dei turni della squadra (entry con meta.squadId) e i messaggi dei
 * bot nel gruppo.
 */
export function squadActivityForGroup(groupId: number): Array<{ id: 'files' | 'commands' | 'pages' | 'bot-messages'; count: number; who: string[] }> {
  const members = groupMemberIds(groupId)
  const entriesByAgent = members
    .map((id) => {
      const row = db().prepare('SELECT name FROM agents WHERE id = ?').get(id) as { name?: string } | undefined
      return row ? { agentId: id, name: row.name ?? id, entries: getEntries(id) } : null
    })
    .filter((x): x is { agentId: string; name: string; entries: ReturnType<typeof getEntries> } => !!x)
  return squadActivityCounters(entriesByAgent, groupMessages(groupId), groupId)
}

/** una riga di «Lasciato passare dal revisore» (Q2) */
export interface ReviewerPassedRow {
  agentId: string
  agentName: string
  tool: string
  reason: string | null
  when: number
  /** la concessione che copre quest'azione (mission), se c'è: si può annullare */
  grantId: number | null
}

/**
 * Q2: le azioni dei turni della squadra che il revisore ha lasciato passare
 * (card chiuse «Approvato automaticamente»), con l'eventuale concessione
 * attiva che le copre (le mission: si possono annullare dalla coda).
 */
export function reviewerPassedForGroup(groupId: number): ReviewerPassedRow[] {
  const rows: ReviewerPassedRow[] = []
  const grants = (db().prepare('SELECT id, tool, target, agent_id, expires_at FROM grants').all() as Array<{ id: number; tool: string; target: string; agent_id: string | null; expires_at: number | null }>)
    .filter((g) => g.expires_at == null || g.expires_at > Date.now())
  for (const id of groupMemberIds(groupId)) {
    const name = (db().prepare('SELECT name FROM agents WHERE id = ?').get(id) as { name?: string } | undefined)?.name ?? id
    for (const e of getEntries(id)) {
      const meta = (e.meta ?? {}) as Record<string, unknown>
      if (meta.squadId !== groupId || meta.autoApproved !== true) continue
      const tool = String(meta.tool ?? '')
      const grant = grants.find((g) => g.tool === tool && (g.agent_id == null || g.agent_id === id))
      rows.push({ agentId: id, agentName: name, tool, reason: typeof meta.reason === 'string' ? meta.reason : null, when: e.createdAt, grantId: grant?.id ?? null })
    }
  }
  return rows.sort((a, b) => b.when - a.when).slice(0, 20)
}

// ---- Q5 (fase squadra): il pannello del team — groups:overview ----

/** Lo stato di un membro IN QUESTA squadra. `altrove`: occupato, ma non qui (non si dice dove). */
export type SquadMemberState = 'lavora' | 'aspetta-te' | 'altrove' | 'fermo' | 'finito' | 'coordina'

export interface SquadOverviewMember {
  agentId: string
  name: string
  state: SquadMemberState
  /** il ruolo è la descrizione del bot */
  role: string
  coordinator: boolean
  pagesRead: number
  filesWritten: number
  subagents: number
}

export interface SquadProducedItem {
  kind: 'document' | 'file'
  /** id del documento in Libreria (solo kind document) */
  id?: string
  title: string
  /** percorso nel box (solo kind file) */
  path?: string
  authorName: string
  when: number
}

export const missionTeam = (root: unknown): number | null => typeof root !== 'number' ? null
  : (db().prepare('SELECT group_id FROM team_missions WHERE root = ?').get(root) as { group_id: number } | undefined)?.group_id ?? null

/**
 * Q5 (fase squadra): la vista del team per il pannello destro. Stati, riferiti
 * a QUESTA squadra: aspetta-te (una card nata qui, o un turno di qui in
 * pausa), lavora (un turno di qui in corso), altrove (occupato in un'altra
 * chat o squadra), finito (ultimo turno di gruppo SENT), coordina (il
 * coordinatore fermo coordina), fermo (il resto). Contatori dai turni della
 * squadra (entry con meta.squadId); «Prodotto dalla squadra» dalle card
 * artifact della timeline (documenti e file condivisi).
 */
export function squadOverviewForGroup(groupId: number): { members: SquadOverviewMember[]; produced: SquadProducedItem[] } {
  const group = getGroup(groupId)
  if (!group) return { members: [], produced: [] }
  const members: SquadOverviewMember[] = []
  // who waits for the person: a member, the parent of a helper, or a specialist asking for another model
  const asking = new Set([
    ...pendingApprovalsForGroup(groupId).map((r) => getAgent(r.agentId)?.parentId ?? r.agentId),
    ...(db().prepare(`SELECT e.member FROM mission_escalations e JOIN team_missions m ON m.root = e.root
      JOIN mission_delegations d ON d.root = e.root AND d.member = e.member AND d.status = 'pending'
      WHERE m.group_id = ? AND m.state IN ('open','paused') AND e.status = 'asked'`).all(groupId) as Array<{ member: string }>).map((r) => r.member)
  ])
  for (const id of groupMemberIds(groupId)) {
    const row = db().prepare('SELECT name, description, status, parent_id FROM agents WHERE id = ?').get(id) as
      | { name: string; description: string; status: string; parent_id: string | null }
      | undefined
    if (!row) continue
    const entries = getEntries(id)
    // One job at a time per bot: whose it is says where the bot is busy. The
    // general status does not count here: mission work never changes it.
    const job = activeJobForAgent(db(), id)
    const here = job !== null && (job.payload.groupId === groupId || bornInTeam(job.payload, groupId) || missionTeam(job.payload.missionId) === groupId)
    // l'ultimo turno di gruppo CHIUSO di questo membro
    const last = db()
      .prepare("SELECT outcome FROM group_turns WHERE group_id = ? AND member_id = ? AND outcome IS NOT NULL ORDER BY ended_at DESC, rowid DESC LIMIT 1")
      .get(groupId, id) as { outcome: string } | undefined
    let state: SquadMemberState
    if (asking.has(id) || (here && row.status === 'paused-for-approval')) state = 'aspetta-te'
    else if (here) state = 'lavora'
    else if (row.status !== 'idle' && row.status !== 'offline') state = 'altrove'
    else if (id === group.coordinator_id) state = 'coordina'
    else if (last?.outcome === 'SENT') state = 'finito'
    else state = 'fermo'
    let pagesRead = 0
    let filesWritten = 0
    let subagents = 0
    for (const e of entries) {
      const meta = (e.meta ?? {}) as Record<string, unknown>
      if (meta.squadId !== groupId || e.kind !== 'tool-call') continue
      const name = String(meta.name ?? e.content)
      if (name === 'web_fetch' || name === 'web_search') pagesRead++
      else if (name === 'write-file') filesWritten++
      else if (name === 'spawn_subagent') subagents++
    }
    members.push({
      agentId: id, name: row.name, state, role: row.description ?? '',
      coordinator: id === group.coordinator_id,
      pagesRead, filesWritten, subagents
    })
  }
  const produced: SquadProducedItem[] = []
  for (const m of groupMessages(groupId)) {
    if (m.author_kind !== 'artifact') continue
    try {
      const p = JSON.parse(m.text) as { kind?: string; id?: string; title?: string; path?: string }
      if (p.kind !== 'document' && p.kind !== 'file') continue
      produced.push({
        kind: p.kind,
        ...(p.kind === 'document' && p.id ? { id: p.id } : {}),
        title: p.title ?? '',
        ...(p.kind === 'file' && p.path ? { path: p.path } : {}),
        authorName: m.author_name,
        when: m.created_at
      })
    } catch {
      // payload rotto: si salta
    }
  }
  // ordine cronologico (il più recente in fondo), come nella timeline
  return { members, produced }
}

/** Una card di approvazione della timeline della squadra (Q4). */
export interface SquadApprovalCardRow {
  id: number
  agentId: string
  agentName: string
  approvalId: string
  tool: string
  /** la frase leggibile della card di oggi */
  phrase: string
  command?: string
  status: string
  pending: boolean
  /** Q1: l'insieme fisso (solo «Consenti una volta») */
  fixed: boolean
  when: number
}

/**
 * Q4 (fase squadra): le card di approvazione nate nei turni della squadra
 * (entry kind approval con meta.squadId), da fondere nella timeline nel
 * punto in cui sono nate. Pending e decise.
 */
export function squadApprovalCardsForGroup(groupId: number): SquadApprovalCardRow[] {
  const rows: SquadApprovalCardRow[] = []
  for (const id of groupMemberIds(groupId)) {
    const name = (db().prepare('SELECT name FROM agents WHERE id = ?').get(id) as { name?: string } | undefined)?.name ?? id
    for (const e of getEntries(id)) {
      if (e.kind !== 'approval') continue
      const meta = (e.meta ?? {}) as Record<string, unknown>
      if (meta.squadId !== groupId || typeof meta.approvalId !== 'string') continue
      rows.push({
        id: e.id, agentId: id, agentName: name, approvalId: meta.approvalId,
        tool: String(meta.tool ?? ''), phrase: e.content,
        ...(typeof (meta.input as { command?: unknown } | undefined)?.command === 'string' ? { command: (meta.input as { command: string }).command } : {}),
        status: String(meta.status ?? 'pending'), pending: meta.status === 'pending',
        fixed: meta.squadAlwaysAsk === true, when: e.createdAt
      })
    }
  }
  return rows.sort((a, b) => a.when - b.when)
}

/** Annulla i job group-turn di un gruppo (membri rimossi, gruppo modificato). */
export function cancelGroupJobs(dbs: DatabaseSync, groupId: number): number {
  dbs.prepare(`DELETE FROM jobs WHERE status='queued'
    AND json_extract(payload_json,'$.missionId') IN (SELECT root FROM team_missions WHERE group_id=?)`).run(groupId)
  dbs.prepare("UPDATE team_missions SET state='cancelled' WHERE group_id=? AND state IN ('open','paused','planning')").run(groupId)
  // a turn left open would swallow the next messages once the team is back
  dbs.prepare("UPDATE group_turns SET outcome='CANCELLED', ended_at=? WHERE group_id=? AND started_at IS NULL AND outcome IS NULL").run(Date.now(), groupId)
  const r = dbs.prepare(`
    DELETE FROM jobs
    WHERE kind = 'group-turn' AND status IN ('queued','leased')
      AND json_extract(payload_json, '$.groupId') = ?
  `).run(groupId)
  return Number(r.changes)
}

/**
 * The user stops one bot in one team: what it had not started there is dropped and counts as read.
 * Says whether the turn it is doing right now is of this team, so that nothing else it does is touched.
 * Missions have their own pause.
 */
export function stopMember(groupId: number, memberId: string): boolean {
  return deliveryTransaction(db(), () => {
    const turns = (db().prepare(`SELECT j.id, j.status, j.payload_json AS payload, t.nonce, t.started_at AS started, t.source_message_id AS source
      FROM group_turns t JOIN jobs j ON j.agent_id=t.member_id AND j.kind='group-turn' AND json_extract(j.payload_json,'$.nonce')=t.nonce
      WHERE t.group_id=? AND t.member_id=? AND t.outcome IS NULL AND j.status IN ('queued','leased')
        AND json_extract(j.payload_json,'$.missionId') IS NULL`).all(groupId, memberId))
    const busy = turns.some((t) => t.status === 'leased' && t.started !== null)
    const waiting = turns.filter((t) => t.status === 'queued')
    for (const t of waiting) {
      db().prepare("UPDATE group_turns SET outcome='CANCELLED', ended_at=? WHERE nonce=?").run(Date.now(), t.nonce!)
      db().prepare('DELETE FROM jobs WHERE id=?').run(t.id!)
    }
    if (waiting.length) {
      const last = lastGroupMessageId(groupId)
      setGroupCursor(groupId, memberId, last)
      setDirectCursor(groupId, memberId, last)
    }
    closeAfterWaiting(waiting.map((t) => getGroupMessage(Number(t.source))).filter((m) => m !== null))
    return busy
  })
}

/** Annulla i job group-turn di un membro rimosso da un gruppo. */
export function cancelMemberGroupJobs(dbs: DatabaseSync, groupId: number, memberId: string): number {
  const r = dbs.prepare(`
    DELETE FROM jobs
    WHERE kind = 'group-turn' AND status IN ('queued','leased')
      AND json_extract(payload_json, '$.groupId') = ?
      AND json_extract(payload_json, '$.memberId') = ?
  `).run(groupId, memberId)
  return Number(r.changes)
}

// Reuse the same decision on recovery. Membership and ownership can change
// while a specialist is answering, so read both again before scheduling.
export function closeIfReady(
  db: DatabaseSync, p: { groupId: number; sourceMessageId: number; automatic?: boolean },
  chainRootId: number | null, missionId: number | undefined, emit: (event: { type: 'groups' }) => void
): void {
  const group = getGroup(p.groupId)
  if (!group || group.archived_at !== null || group.deleted_at !== null) return
  // the user already reads the answer of that bot: nothing to sum up
  if (chainRootId !== null && getGroupMessage(chainRootId)?.direct) return
  if (missionId && !db.prepare(`SELECT 1 FROM team_missions
    WHERE root=? AND group_id=? AND coordinator=? AND state IN ('open','paused')`)
    .get(missionId, group.id, group.coordinator_id)) return
  const memberIds = groupMemberIds(group.id, missionId)
  // correzione C2: la catena si è SPENTA (nessun turno pianificato o in corso
  // per il gruppo) → il runner accoda UN turno di chiusura per il
  // coordinatore, se ha consegne da riportare che non ha già riportato
  // (rootId nullo = finestra senza messaggi di membri: non è una catena)
  const coordinatorId = group.coordinator_id
  if (coordinatorId && memberIds.includes(coordinatorId) && chainRootId !== null) {
    const lastBotPost = lastBotPostAtInChain(group.id, chainRootId, coordinatorId)
    const lastSend = coordinatorLastSendAt(group.id, chainRootId, coordinatorId)
    const decision = shouldScheduleClosingTurn({
      coordinatorId,
      chainEnded: scopedTurns(group.id, missionId).length === 0,
      newsForCoordinator: (lastBotPost !== null && lastBotPost > (lastSend ?? 0)) || (!!missionId && onlyCoordinatorLeft(missionId)),
      // correzione D3: l'attesa conta solo da quando è NATA la catena (il
      // created_at del suo messaggio root) — un widget di settimane prima mai
      // risposto non blocca per sempre i turni di chiusura
      coordinatorWaiting: memberWaitingForUser(getEntries(coordinatorId), getGroupMessage(chainRootId)?.created_at ?? 0),
      // one summary for each piece of work, also when who leads changed in between
      closeTurnExists: groupTurnByNonce(closingTurnNonce(group.id, coordinatorId, chainRootId)) !== null ||
        !!db.prepare("SELECT 1 FROM group_messages WHERE group_id=? AND root_id=? AND author_kind='agent' AND author_id<>? AND summary=1").get(group.id, chainRootId, coordinatorId)
    })
    if (decision.schedule) {
      scheduleClosingTurn({
        groupId: group.id,
        coordinatorId,
        rootId: chainRootId,
        sourceMessageId: p.sourceMessageId,
        ...(p.automatic ? { automatic: true } : {}),
        emit
      })
    }
  }
}

/** Ends the team turns a bot had not started, and returns the messages they were for. */
export function cancelWaitingTurns(member: string, now: number): GroupMessage[] {
  const waiting = db().prepare(`SELECT nonce, source_message_id AS source FROM group_turns t WHERE member_id=? AND outcome IS NULL
    AND (started_at IS NULL OR EXISTS (SELECT 1 FROM jobs j WHERE j.agent_id=t.member_id AND j.status='queued' AND json_extract(j.payload_json,'$.nonce')=t.nonce))`).all(member)
  for (const t of waiting) db().prepare("UPDATE group_turns SET outcome='CANCELLED', ended_at=? WHERE nonce=?").run(now, t.nonce)
  return waiting.map((t) => getGroupMessage(Number(t.source))).filter((m) => m !== null)
}

/** After `cancelWaitingTurns`: the turn that just ended may have been the last one its team waited for. */
export function closeAfterWaiting(messages: GroupMessage[]): void {
  for (const m of messages) {
    closeIfReady(db(), { groupId: m.group_id, sourceMessageId: m.id, automatic: !!m.automatic },
      m.root_id ?? m.id, missionRoot(db(), m.group_id, m.root_id), () => undefined)
  }
}

// Called inside the retirement or membership transaction, before outstanding jobs
// disappear. Only reconcile registered turns of their original mission.
export function cancelMissionTurns(db: DatabaseSync, member: string, now: number, groupId: number | null = null): boolean {
  const turns = db.prepare(`SELECT t.nonce, t.group_id, t.source_message_id, m.root, m.coordinator, src.automatic
    FROM jobs j JOIN group_turns t ON t.nonce=json_extract(j.payload_json,'$.nonce') AND t.member_id=j.agent_id
    JOIN group_messages src ON src.id=t.source_message_id AND src.group_id=t.group_id
    JOIN team_missions m ON m.root=src.root_id AND m.group_id=t.group_id
    WHERE j.agent_id=? AND j.kind='group-turn' AND j.status IN ('queued','leased')
      AND json_extract(j.payload_json,'$.missionId')=m.root AND (? IS NULL OR t.group_id=?)`).all(member, groupId, groupId)
  for (const t of turns) {
    db.prepare("UPDATE group_turns SET outcome='CANCELLED', ended_at=? WHERE nonce=? AND outcome IS NULL")
      .run(now, t.nonce)
    // A revocation before pickup also ends the assignment. Keep its original
    // message visible so the user can choose another authorized specialist.
    if (member !== t.coordinator) db.prepare(`INSERT OR IGNORE INTO mission_delegations(root,member,message,expires,status)
      SELECT ?,?,id,?,'denied' FROM group_messages WHERE id=? AND group_id=? AND root_id=?
        AND author_kind='agent' AND author_id=? AND summary=0`)
      .run(t.root, member, now, t.source_message_id, t.group_id, t.root, t.coordinator)
    db.prepare("UPDATE mission_delegations SET status='denied' WHERE root=? AND member=? AND status='pending'")
      .run(t.root, member)
  }
  for (const t of turns) {
    if (t.coordinator === member) continue
    closeIfReady(db, { groupId: Number(t.group_id), sourceMessageId: Number(t.source_message_id),
      automatic: !!t.automatic }, Number(t.root), Number(t.root), () => undefined)
  }
  return turns.length > 0
}
