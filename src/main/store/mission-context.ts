import { openChatText } from './chat-protection'
import { AsyncLocalStorage } from 'node:async_hooks'
import type { DatabaseSync } from 'node:sqlite'

// A mission may delegate only through the team's membership snapshot.
export const missionDispatchBlocked = (name: string) =>
  ['send_to_agent', 'create_task', 'spawn_subagent', 'message_subagent'].includes(name)

// A team brief does not grant access to personal notes or chat archives.
export const missionPrivateTool = (name: string) =>
  ['memory', 'recall_memory', 'update_memory', 'search_history', 'read_history'].includes(name)

const scope = new AsyncLocalStorage<number>()
export const currentMission = (): number | undefined => scope.getStore()

// Only expose gateway account details when its tools belong to this mission turn.
export const includeGatewayAccounts = (tools: readonly { name: string }[] = [], gatewayPrefix: string) =>
  currentMission() === undefined || tools.some(t => t.name.startsWith(gatewayPrefix))

export function inMission<T>(root: number | undefined, work: () => T): T {
  return root === undefined ? scope.exit(work) : scope.run(root, work)
}

// Also included in the standalone worker's queue schema.
export const MISSION_DDL = `
  CREATE TABLE IF NOT EXISTS team_missions (
    root INTEGER PRIMARY KEY,
    group_id INTEGER NOT NULL,
    coordinator TEXT NOT NULL,
    criteria TEXT NOT NULL,
    plan TEXT,
    proposal_route TEXT,
    citation TEXT,
    excerpt TEXT,
    document TEXT,
    sources TEXT,
    previous INTEGER UNIQUE,
    family INTEGER NOT NULL,
    feedback TEXT,
    revision_targets TEXT,
    state TEXT NOT NULL DEFAULT 'open',
    approved_message INTEGER,
    reviewed_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS mission_delegations (
    root INTEGER NOT NULL REFERENCES team_missions(root) ON DELETE CASCADE,
    member TEXT NOT NULL,
    message INTEGER NOT NULL,
    expires INTEGER NOT NULL,
    status TEXT NOT NULL,
    PRIMARY KEY (root, member)
  );
  CREATE TABLE IF NOT EXISTS mission_reassignments (
    root INTEGER NOT NULL REFERENCES team_missions(root) ON DELETE CASCADE,
    message INTEGER NOT NULL,
    previous TEXT NOT NULL,
    member TEXT NOT NULL,
    PRIMARY KEY (root, member),
    UNIQUE (root, previous)
  );
  CREATE TABLE IF NOT EXISTS mission_escalations (
    root INTEGER NOT NULL REFERENCES team_missions(root) ON DELETE CASCADE,
    member TEXT NOT NULL,
    provider TEXT NOT NULL,
    model TEXT NOT NULL,
    reason TEXT NOT NULL,
    estimate REAL,
    status TEXT NOT NULL CHECK(status IN ('asked','approved','denied','used')),
    at INTEGER NOT NULL,
    PRIMARY KEY (root, member, provider, model)
  );
  CREATE TABLE IF NOT EXISTS mission_quality (
    root INTEGER NOT NULL REFERENCES team_missions(root) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    report TEXT,
    PRIMARY KEY (root, version)
  );
  CREATE TABLE IF NOT EXISTS mission_decisions (
    root INTEGER NOT NULL,
    version INTEGER NOT NULL,
    criterion INTEGER NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('manual','dispute')),
    evidence TEXT NOT NULL,
    reason TEXT NOT NULL,
    decided_at INTEGER NOT NULL,
    PRIMARY KEY (root, version, criterion),
    FOREIGN KEY (root, version) REFERENCES mission_quality(root, version) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS mission_reviews (
    root INTEGER NOT NULL REFERENCES team_missions(root) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    decision TEXT NOT NULL CHECK(decision IN ('accepted','revised')),
    checks TEXT NOT NULL,
    reviewed_at INTEGER NOT NULL,
    PRIMARY KEY (root, version)
  );
  CREATE INDEX IF NOT EXISTS idx_mission_family ON team_missions(family, root);
  CREATE INDEX IF NOT EXISTS idx_mission_team ON team_missions(group_id);
  CREATE TABLE IF NOT EXISTS mission_usage (
    usage_id INTEGER PRIMARY KEY REFERENCES model_usage(id) ON DELETE CASCADE,
    root INTEGER NOT NULL REFERENCES team_missions(root) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_mission_usage ON mission_usage(root);
  CREATE TABLE IF NOT EXISTS mission_cursors (
    root INTEGER NOT NULL REFERENCES team_missions(root) ON DELETE CASCADE,
    member TEXT NOT NULL,
    last_seen INTEGER NOT NULL,
    PRIMARY KEY (root, member)
  );
`

export function missionRoot(db: DatabaseSync, group: number, root: number | null): number | undefined {
  if (!root) return undefined
  return db.prepare('SELECT 1 FROM team_missions WHERE root=? AND group_id=?').get(root, group) ? root : undefined
}

export function linkUsage(db: DatabaseSync, id: number | bigint): void {
  const root = currentMission()
  if (!root) return
  const link = db.prepare('INSERT INTO mission_usage SELECT ?, root FROM team_missions WHERE root=?').run(id, root)
  if (!link.changes) throw new Error('Mission usage could not be attributed')
}

// Both the model and the comparison must use the exact version reviewed.
// Version zero records a correction requested without a delivery. A legacy
// link alone cannot identify the draft, even if only one summary remains.
export function previousMissionReview(db: DatabaseSync, root: number) {
  const reviews = db.prepare(`SELECT r.checks, r.version, msg.group_id, msg.text, q.report,
      (SELECT json_group_array(criterion) FROM mission_decisions WHERE root=r.root AND version=r.version) AS resolved
    FROM team_missions current
    JOIN team_missions p ON p.root=current.previous AND p.root<current.root AND p.state='revised'
      AND p.group_id=current.group_id AND p.coordinator=current.coordinator AND p.family=current.family
    JOIN mission_reviews r ON r.root=p.root AND r.decision='revised'
    LEFT JOIN mission_quality q ON q.root=r.root AND q.version=r.version
    LEFT JOIN group_messages msg ON msg.id=r.version AND msg.group_id=p.group_id AND msg.root_id=p.root
      AND msg.summary=1 AND msg.author_kind='agent' AND msg.author_id=p.coordinator
    WHERE current.root=? LIMIT 2`).all(root)
  const review = reviews[0]
  if (reviews.length !== 1 || (review.version !== 0 && review.text == null)) return null
  const { group_id, ...previous } = review
  if (previous.text != null) previous.text = openChatText(db, 'group_messages', Number(group_id), Number(previous.version), previous.text)
  return previous
}
