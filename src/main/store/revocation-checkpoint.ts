import { lstatSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'

const mismatch = 'Cannot verify current permissions. Keep the current database and its permissions checkpoint together. See docs/MEMORIA.md.'

// The checkpoint holds one opaque revision, never permissions, paths or prompts.
// Desktop profiles also anchor this revision outside data/. Restoring the
// entire profile can still roll all revisions back together.
// WAL cannot guarantee cross-file atomicity after power loss. A split commit
// must therefore stop startup, never silently adopt either side.
export function checkRevocations(db: DatabaseSync, dir: string, profile?: string): void {
  const file = join(dir, 'permissions-checkpoint.sqlite')
  const entry = lstatSync(file, { throwIfNoEntry: false })
  const initialized = db.prepare("SELECT 1 FROM main.sqlite_master WHERE type='table' AND name='permission_revision'").get()
  if ((entry && (!entry.isFile() || entry.nlink !== 1)) || (initialized && !entry)) throw Error(mismatch)
  db.prepare('ATTACH DATABASE ? AS checkpoint').run(file)
  db.exec('BEGIN IMMEDIATE')
  try {
    const external = db.prepare("SELECT 1 FROM checkpoint.sqlite_master WHERE type='table' AND name='current_revision'").get()
    if (Boolean(initialized) !== Boolean(external)) throw Error(mismatch)
    if (!initialized) {
      db.exec(`
        CREATE TABLE main.permission_revision (id INTEGER PRIMARY KEY CHECK(id=1), revision TEXT NOT NULL);
        CREATE TABLE checkpoint.current_revision (id INTEGER PRIMARY KEY CHECK(id=1), revision TEXT NOT NULL);
        INSERT INTO main.permission_revision VALUES(1, hex(randomblob(16)));
        INSERT INTO checkpoint.current_revision SELECT * FROM main.permission_revision;
      `)
    }
    const match = db.prepare(`SELECT 1 FROM main.permission_revision a JOIN checkpoint.current_revision b
      ON a.id=b.id AND a.revision=b.revision WHERE a.id=1 AND length(a.revision)=32`).get()
    if (!match) throw Error(mismatch)
    const anchored = db.prepare("SELECT 1 FROM checkpoint.sqlite_master WHERE type='table' AND name='profile_required'").get()
    if (anchored && !profile) throw Error(mismatch)
    if (profile !== undefined) {
      if (!profile || resolve(profile, 'data') !== resolve(dir)) throw Error(mismatch)
      const anchor = join(profile, 'permissions-profile.sqlite')
      const stat = lstatSync(anchor, { throwIfNoEntry: false })
      if (Boolean(stat) !== Boolean(anchored) || (stat && (!stat.isFile() || stat.nlink !== 1))) throw Error(mismatch)
      db.prepare('ATTACH DATABASE ? AS profile_guard').run(anchor)
      if (!anchored) {
        db.exec(`
          CREATE TABLE checkpoint.profile_required (id INTEGER PRIMARY KEY CHECK(id=1));
          CREATE TABLE profile_guard.profile_revision (id INTEGER PRIMARY KEY CHECK(id=1), revision TEXT NOT NULL);
          INSERT INTO profile_guard.profile_revision SELECT * FROM main.permission_revision;
        `)
      }
      const current = db.prepare(`SELECT 1 FROM main.permission_revision a JOIN profile_guard.profile_revision b
        ON a.id=b.id AND a.revision=b.revision WHERE a.id=1`).get()
      if (!current) throw Error(mismatch)
    }
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

// TEMP triggers can update an attached database within the caller's transaction.
// Install only on Homun's live connection. A failed operation rolls back all revisions.
export function trackRevocations(db: DatabaseSync, anchored: boolean): void {
  if (db.prepare("SELECT 1 FROM main.sqlite_master WHERE name='current_revision'").get()) throw Error(mismatch)
  // SQLite requires unqualified table names in trigger bodies.
  if (anchored && (db.prepare("SELECT 1 FROM main.sqlite_master WHERE name='profile_revision'").get() ||
      db.prepare("SELECT 1 FROM checkpoint.sqlite_master WHERE name='profile_revision'").get())) throw Error(mismatch)
  const advanceProfile = anchored ? `
        UPDATE profile_revision SET revision=(SELECT revision FROM permission_revision WHERE id=1) WHERE id=1;
        SELECT CASE WHEN changes() <> 1 THEN RAISE(ABORT,'Missing profile revision') END;` : ''
  const policy = (row: 'NEW' | 'OLD') =>
    `(${row}.key IN ('permissions','approvals.mode') OR ${row}.key GLOB 'approvals.bot.*' OR ${row}.key GLOB 'agent.teamModels.*')`
  const changes = [
    `INSERT ON main.settings WHEN ${policy('NEW')}`,
    `DELETE ON main.settings WHEN ${policy('OLD')}`,
    `UPDATE ON main.settings WHEN ${policy('NEW')} AND OLD.value IS NOT NEW.value`,
    'UPDATE OF autonomy ON main.groups WHEN OLD.autonomy IS NOT NEW.autonomy',
    'DELETE ON main.group_members',
    'DELETE ON main.agents',
    `UPDATE OF archived_at, deleted_at ON main.agents
      WHEN (OLD.archived_at IS NULL AND NEW.archived_at IS NOT NULL)
        OR (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL)`,
    'DELETE ON main.grants',
    'DELETE ON main.agent_folders',
    "UPDATE OF mode ON main.agent_folders WHEN OLD.mode='write' AND NEW.mode='read'",
    'DELETE ON main.routines',
    `UPDATE OF enabled, paused_for_away ON main.routines
      WHEN NEW.enabled=0 AND (OLD.enabled=1 OR (OLD.paused_for_away=1 AND NEW.paused_for_away=0))`
  ]
  for (const [index, change] of changes.entries()) {
    db.exec(`CREATE TEMP TRIGGER checkpoint_change_${index} AFTER ${change}
      BEGIN
        UPDATE permission_revision SET revision=hex(randomblob(16)) WHERE id=1;
        UPDATE current_revision SET revision=(SELECT revision FROM permission_revision WHERE id=1) WHERE id=1;
        SELECT CASE WHEN changes() <> 1 THEN RAISE(ABORT,'Missing permissions checkpoint') END;${advanceProfile}
      END`)
  }
}
