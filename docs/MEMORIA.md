# Memory: where it lives, the backup before an update, how to roll back

The bots' memory — what they remember between turns and the indexed history of
conversations — lives in an engine called Engramma, inside the Homun daemon
(`ARCHITETTURA.md` says where everything lives). This guide is for when the cell
format changes, that is when a Homun version ships a newer engine, and you want
to be able to go back.

## Where the cells live

Everything is in the data folder, `~/Library/Application Support/sandbot/data/`:

| Folder | What it is |
|---|---|
| `memory/` | the engine's memory. Inside, `cells/` with the cells: `bot-<id>.sqlite` (a bot's memories), `storia-<id>.sqlite` (its indexed conversations), `utente.sqlite` (the memories shared by all bots). Next to a `.sqlite` there may be `-wal` and `-shm`: they are part of the cell, do not touch or delete them by hand. |
| `memory-backup-schema<Number>-<date>` | the copy of `memory/` Homun made before a newer engine updated the cells (below). It preserves the files of `memory/`. Registry copies also carry an offline warning. |
| `memory-migrata-<date>` | the updated memory, set aside by a rollback (below). |
| `memory-legacy-<date>` | the old memory files (phase 4), moved here when they became engine notes: a safety copy. |

## The copy before the engine updates the cells

When a Homun version ships an engine that changes the cell format (for example
from Engramma v0.4.3 to v0.6.20: from schema 12 to 24), this happens:

1. the first time it opens the memory, Homun **first** copies the whole
   `memory/` folder into `memory-backup-schema<Number>-<date>` next to it (for
   example `memory-backup-schema12-2026-11-27`): `<Number>` is the schema of
   the cells at that moment, `<date>` the day of the copy;
2. **then** it opens the engine, which updates the cells one at a time, when it
   uses them.

The update **does not go back**: the copy is the only way to find the cells as
they were.

- **It happens only once.** At later boots Homun does not redo it, as long as
  the cells and permissions registry match the copy. If a cell changes before being
  updated, it makes another one next to it (with `-2` in the name) and does
  not touch the one already made.
- **Without space nothing is updated.** To copy and update the cells you need
  free space of twice the size of `memory/` plus 256 MB (for example 276 MB
  for a 10 MB memory): once for the copy, once for the space the update itself
  uses. If there is none, the memory is unavailable («Serve spazio sul disco
  per aggiornare la memoria in sicurezza: liberane N GB» — “You need disk space
  to update the memory safely: free N GB”) and the rest of Homun works. Once
  the space is freed, at the next boot the copy happens by itself and the
  memory comes back.
- **A memory newer than Homun does not open.** If an Engramma more recent than
  Homun's engine has already updated the cells (for example the Engramma CLI or
  MCP), Homun **does not touch them**: the memory is unavailable («Questa
  memoria è stata aggiornata da una versione più recente di Engramma:
  aggiorna Homun» — “This memory was updated by a newer version of Engramma:
  update Homun”) and the rest of Homun works. There is nothing to restore:
  with a Homun version that ships that engine the memory comes back by itself.
- **It does not delete itself.** The copy can be deleted by hand only when you
  are sure you will not have to go back.

## Writes left behind by an interruption

If Homun is interrupted (a crash, a forced quit, a power cut), the last writes
of a cell stay in its `-wal` file until that cell is opened again. A bot that
is no longer used can keep one for months. An engine with a permissions
registry does not accept an older archive in that state, so before opening it
Homun:

1. copies `memory/` and checks every file of the copy;
2. rehearses on a second copy: SQLite merges the pending writes and checks the
   integrity of the cell;
3. keeps the first copy, untouched, as `memory-backup-schema<Number>-<date>`;
4. merges the real cells and compares them with the rehearsal.

`memory/` is never moved or replaced, so a new interruption at any point is
safe: the next start picks up from there. It needs the same free space as the
copy above. If a cell or the header of its `-wal` is damaged, nothing changes
and the memory stays unavailable. If a power cut made only the last writes
unreadable, Homun keeps everything before them, the daemon log says so, and the
copy keeps the unread part. Archives that already have a permissions registry
are left to the engine. A cell interrupted while it was being created has no
tables and no notes: it leaves `memory/` and stays only in the copy.

## Recovering a bot without restoring old access

With a working current profile, import a previously exported Homun personal
bot file in Settings. Review the instructions and choose the notes and routines
you want. A newly imported bot requires approval. Imported routines start
paused. The file cannot restore grants, connections or queued work. Importing
an identical bot again leaves the existing bot and its policy unchanged.

Keep `permissions-checkpoint.sqlite` with the current `sandbot.db`. Homun
compares their revisions before migrations and workers start. Removing a
grant, unlinking a folder, reducing write access, pausing a routine or changing
the approval policy advances the revision. The checkpoint stores no paths or
conversation content. If the files disagree or one is missing on an initialized
profile, stop. Keep both versions offline, including SQLite side files. Do not
delete the checkpoint or replace either database independently.

Desktop profiles also store an opaque revision in `permissions-profile.sqlite`
beside the `data` folder. This check can detect replacement of both databases
in `data` after a revocation. Keep that file with its own profile. A missing
or conflicting revision stops startup. Initial enrollment cannot detect
a rollback that happened before enrollment. Restoring the entire profile
can still restore all revisions together. Custom standalone data directories
do not get a desktop profile file.

New memory backups containing a permissions registry include
`DO-NOT-RESTORE.txt`. Homun refuses to start with such a copy in place of
the current memory folder. Keep the warning in place. Older backups can lack
this warning. A matching pair of old databases cannot prove that later
revocations never happened. Neither check makes whole-profile rollback safe.

## Going back: the rollback

**Use the steps below only for legacy cell migrations without a permissions
registry.** If the live folder or the backup contains `grants.db`, permissions
changed after the copy, or you are unsure, stop here. Keep both versions
intact and offline. Restoring an old registry can give a bot access that was
revoked later. An older engine may also ignore permissions entirely.

Keep the current authorization records and the current application database
(`sandbot.db`). Replacing that database can also reactivate revoked folder
access and queued routines. A safe recovery in this case requires an
independent check of current permissions before any bot or worker starts.
This guide provides no automatic reconciliation for those records.

You need it when you go back to a previous Homun version after the cells have
been updated. **Do not open it on the updated cells first**: an older Homun
does not know the new format and would corrupt them. Put the copy back first.

The notes written after the update are not in the copy: they stay in the
`memory-migrata-<date>` folder, which for this reason must not be deleted.

Everything **with Homun closed**, in this order:

1. **Quit Homun**: from the menu bar icon, “Quit”. It also closes the daemon:
   no Homun process must be left in Activity Monitor. If needed, install the
   previous version again, without opening it.
2. Open the data folder: in Finder, Go › Go to Folder… (⇧⌘G) and type
   `~/Library/Application Support/sandbot/data`.
3. Set the updated memory aside: rename the `memory` folder to
   `memory-migrata-<today's date>` (for example `memory-migrata-2026-11-28`).
4. Put the copy back: duplicate the `memory-backup-schema<Number>-<date>`
   folder (Command D) and name the copy `memory`. The safety copy stays where
   it is.
5. Open the previous Homun version: the memories are back as they were at the
   moment of the update.

To go forward again, to the new version: quit Homun, rename `memory` to
`memory-ripristinata-<date>` and `memory-migrata-<date>` back to `memory`.
The notes written with the previous version after the rollback stay in
`memory-ripristinata-<date>`.
