# Local session diagnostics

Run `node scripts/session-diagnostics.mjs <log-folder>` on a local copy containing main.log and, when retained, main.log.1. The command reads the last UI startup that acquired the single-instance lock. A second launch denied the lock cannot replace it. The daemon log is excluded. No network service is involved.

The JSON report lists the last observed connection and renderer states, failure counts and recovery steps in milliseconds since startup. Recovery needs a subsequent frame signal from the same UI session. A hidden mount alone reports `mounted-without-frame`. An unfinished recovery reports `unconfirmed`. A successful frame does not establish that the engine is still online. The report describes observed events, not live health.

The report omits session IDs, timestamps, paths, coordinates, error text and application content. Keep raw logs private. Missing files, rotation beyond the retained pair and logs predating session identifiers limit coverage. A truncated final line is ignored. No recorded session means unknown, even when the application is open.

Local ingestion reads the retained files in 64 KiB blocks up to the size observed at open. It keeps at most 32 pending launches, the current lock owner and three watchdog actions. A line over 16 KiB is discarded through the next newline. The optional skipped counters describe incomplete or oversized records, unrecognized formats (including legacy lines), evicted launches, extra steps and short reads across both files. They indicate limited coverage. They do not refer exclusively to the selected session.

The optional `cspBlocks` array lists distinct enforced Content Security Policy directives observed in the main Homun window. Each category is recorded once per UI session. Unrecognized directives become `other`. The isolated preload sends only a fixed category. No URL, policy, source, sample or remote reporting endpoint is involved. Events before the listener starts, other windows, report-only policies and rotated records can be absent. An empty result cannot establish that no violations occurred.
