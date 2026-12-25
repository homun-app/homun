import { afterEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { backupStatus } from "../backup-status";

const roots: string[] = [], root = () => { const r = mkdtempSync(join(tmpdir(), "bkstatus-")); roots.push(r); return r; };
const touch = (r: string, ...paths: string[]) => { for (const p of paths) { const f = join(r, p); mkdirSync(join(f, ".."), { recursive: true }); writeFileSync(f, "db"); } };
const byDate = (r: string) => backupStatus(r).sort((a, b) => a.date.localeCompare(b.date));
afterEach(() => roots.splice(0).forEach((r) => rmSync(r, { recursive: true, force: true })));

describe("backupStatus", () => {
  it("returns registry entries (no warning needed) with date and schema, incl. optional numeric suffix", () => {
    const r = root();
    touch(r, "memory-backup-schema24-2026-12-24/cells/a.sqlite", "memory-backup-schema24-2026-12-24/grants.db",
      "memory-backup-schema7-2025-01-02-3/cells/a.sqlite", "memory-backup-schema7-2025-01-02-3/grants.db");
    expect(byDate(r)).toEqual([
      { date: "2025-01-02", schema: 7, state: "registry" },
      { date: "2026-12-24", schema: 24, state: "registry" },
    ]);
  });
  it("returns unknown without grants.db and incomplete without cells", () => {
    const r = root();
    touch(r, "memory-backup-schema24-2026-12-24/cells/a.sqlite", "memory-backup-schema24-2026-12-25/grants.db");
    expect(byDate(r)).toEqual([
      { date: "2026-12-24", schema: 24, state: "unknown" },
      { date: "2026-12-25", schema: 24, state: "incomplete" },
    ]);
  });
  it("returns incomplete for a symlinked root, cells dir, or grants.db", () => {
    const r = root();
    touch(r, "real/cells/a.sqlite", "real/grants.db");
    symlinkSync(join(r, "real"), join(r, "memory-backup-schema24-2026-12-24"), "dir");
    mkdirSync(join(r, "memory-backup-schema24-2026-12-25"));
    symlinkSync(join(r, "real", "cells"), join(r, "memory-backup-schema24-2026-12-25", "cells"), "dir");
    touch(r, "memory-backup-schema24-2026-12-25/grants.db", "memory-backup-schema24-2026-12-26/cells/a.sqlite");
    symlinkSync(join(r, "real", "grants.db"), join(r, "memory-backup-schema24-2026-12-26", "grants.db"), "file");
    expect(byDate(r).map((s) => s.state)).toEqual(["incomplete", "incomplete", "incomplete"]);
  });
  it("ignores unrelated folders and files", () => {
    const r = root();
    touch(r, "memory-backup-2026-12-24/grants.db", "memory-backup-schema24/cells/a.sqlite", "notes.txt");
    expect(backupStatus(r)).toEqual([]);
  });
});
