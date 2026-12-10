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
| `memory-backup-schema<Number>-<date>` | the copy of `memory/` Homun made before a newer engine updated the cells (below). It has the same files as `memory/`. |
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
  the cells stay as they were in the copy. If a cell changes before being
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

## Going back: the rollback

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
