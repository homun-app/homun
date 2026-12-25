// One local database snapshot, no transcript text, provider errors or names.
import { DatabaseSync } from 'node:sqlite'

function trace(path, id) {
  if (!path || !Number.isSafeInteger(id) || id < 1) throw Error()
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    const rows = db.prepare(`SELECT j.id AS job, j.attempts AS attempts,
      CASE WHEN j.status IN ('queued','leased','done','failed') THEN j.status ELSE 'unknown' END AS status,
      d.attempt, d.run_id AS run, d.entry_id AS entry, d.held_at AS heldAt,
      d.deferrals, d.last_deferred_at AS lastDeferredAt, d.released_at AS releasedAt,
      CASE WHEN d.entry_id IS NULL THEN 'untracked'
           WHEN e.id IS NULL OR r.id IS NULL THEN 'unknown'
           WHEN o.entry_id IS NOT NULL AND o.agent_id=j.agent_id AND json_extract(e.meta,'$.held')=1
             AND d.released_at IS NULL THEN 'held'
           WHEN o.entry_id IS NULL AND json_type(e.meta,'$.held') IS NULL
             AND d.released_at IS NOT NULL THEN 'released'
           ELSE 'unknown' END AS delivery
      FROM jobs j LEFT JOIN routine_outputs d ON d.job_id=j.id
      LEFT JOIN routine_runs r ON r.id=d.run_id AND r.agent_id=j.agent_id
        AND r.routine_id=json_extract(j.payload_json,'$.routineId')
      LEFT JOIN entries e ON e.id=d.entry_id AND e.agent_id=j.agent_id AND e.kind='send-message'
      LEFT JOIN outbox o ON o.entry_id=d.entry_id
      WHERE j.id=? AND j.kind='routine-run' ORDER BY d.entry_id`).all(id)
    if (!rows.length) throw Error()
    for (const row of rows) {
      for (const [key, value] of Object.entries(row)) {
        if (key !== 'status' && key !== 'delivery' && value !== null && !Number.isSafeInteger(value)) throw Error()
      }
    }
    return rows
  } finally { db.close() }
}

try {
  console.log(JSON.stringify(trace(process.argv[2], Number(process.argv[3]))))
} catch {
  console.error('Routine trace unavailable. Expected a readable Homun database and a routine job number.')
  process.exitCode = 1
}
