# Local routine delivery diagnostics

Run `node scripts/routine-delivery.mjs <database-copy> <routine-job-number>` with a consistent local SQLite snapshot and a Node version with node:sqlite. The command opens the database read-only. Keep the database private. The report contains numeric identifiers, timestamps in Unix milliseconds, counts and fixed state labels. No upload is involved.

Each row links a held response to the job, producing attempt, activity run and transcript entry. The current attempt count can exceed the producing attempt. A completed job can still have pending delivery. Several entries may belong to one job.

- `held` requires both the hidden entry and the matching outbox record.
- `released` requires the committed release, cleared flag and absent outbox record. This proves local availability only. A disconnected renderer may reload later.
- `deferrals` counts observed batch rollbacks for this entry. Every entry in a rolled back batch remains pending. The counter does not identify which row caused the failure. Diagnostic recording is best effort.
- `unknown` indicates inconsistent evidence. `untracked` means no retained link. Older jobs, immediate sends and pruned activity may have no trace. Never infer delivery from a matching name, agent, job status or timestamp.

Links are removed with the job, response or activity row. Finished jobs are eligible for cleanup seven days after creation, so a link can expire before the 90-day activity retention period ends. The trace cannot reconstruct earlier releases retroactively.
