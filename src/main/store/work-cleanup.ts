import { chatLengthExpression } from './chat-protection'
import type { DatabaseSync } from 'node:sqlite'

// Only expendable, daemon-tagged observations in the verified turn. Preserve
// the tool/result pair, URL, provenance, approvals and final evidence. No
// filesystem paths, container commands or vacuum of a live user database.
export function reclaimObservations(db:DatabaseSync, agent:string, turn:number, proof:number) {
  const marker = '[Transient browser observation released after verification. Read the current page before acting.]'
  const result = db.prepare(
    "UPDATE entries SET content=? WHERE agent_id=? AND id>? AND id<? AND kind='tool-result' AND role='system' " +
    "AND " + chatLengthExpression(db) + ">2048 AND json_extract(meta,'$.transientObservation')=? " +
    "AND json_extract(meta,'$.browserPage')=1 AND json_extract(meta,'$.webEvidence')=1 " +
    "AND NOT EXISTS (SELECT 1 FROM json_each(entries.meta) WHERE key NOT IN " +
    "('callId','transientObservation','browserPage','url','snapshotTruncated','webEvidence','taskId','missionRoot')) " +
    "AND EXISTS (SELECT 1 FROM entries o WHERE o.agent_id=entries.agent_id AND o.id=? AND o.kind='message' " +
    "AND json_extract(o.meta,'$.work.phase')='verified' AND json_extract(o.meta,'$.work.proof')=? " +
    "AND json_extract(o.meta,'$.taskId') IS json_extract(entries.meta,'$.taskId') " +
    "AND json_extract(o.meta,'$.missionRoot') IS json_extract(entries.meta,'$.missionRoot')) " +
    "AND EXISTS (SELECT 1 FROM entries p WHERE p.id=? AND p.agent_id=entries.agent_id AND p.kind='tool-result')"
  ).run(marker,agent,turn,proof,turn,turn,proof,proof)
  return Number(result.changes)
}
