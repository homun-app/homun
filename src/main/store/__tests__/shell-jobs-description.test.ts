// C1 (fase comandi leggibili): colonna description in shell_jobs —
// migrazione idempotente sui DB esistenti senza la colonna, e pulizia del testo.
import { describe, expect, it, afterEach, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { TEST_TMP_BASE } from '../../../test-tmp'
import { cleanShellDescription, createShellJob, getShellJob, SHELL_DESCRIPTION_MAX_CHARS } from '../shell-jobs'

const tmpDirs: string[] = []
function makeTmpDir(): string {
  const d = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-shell-desc-'))
  tmpDirs.push(d)
  return d
}

afterEach(() => {
  while (tmpDirs.length) rmSync(tmpDirs.pop()!, { recursive: true, force: true })
})

describe('C1: pulizia della descrizione (cleanShellDescription)', () => {
  it('trasforma gli a capo in spazi e toglie gli spazi ai bordi', () => {
    expect(cleanShellDescription("  Scarica l'annuncio\ndella moto\r\nin corso  ")).toBe("Scarica l'annuncio della moto in corso")
    expect(cleanShellDescription('Prima\n\nSeconda\t\tTerza')).toBe('Prima Seconda Terza')
  })

  it('tronca a 80 caratteri con «…» su testi lunghi (200 caratteri)', () => {
    const long = 'a'.repeat(200)
    const out = cleanShellDescription(long)
    expect(out).not.toBeNull()
    expect(out!.length).toBe(SHELL_DESCRIPTION_MAX_CHARS)
    expect(out!.endsWith('…')).toBe(true)
    expect(out).toBe('a'.repeat(79) + '…')

    const exact = 'b'.repeat(80)
    expect(cleanShellDescription(exact)).toBe(exact)
  })

  it('restituisce null per stringa vuota, solo spazi o valori non stringa', () => {
    expect(cleanShellDescription('')).toBeNull()
    expect(cleanShellDescription('   \n\t  ')).toBeNull()
    expect(cleanShellDescription(null)).toBeNull()
    expect(cleanShellDescription(undefined)).toBeNull()
    expect(cleanShellDescription(123)).toBeNull()
  })
})

describe('C1: migrazione della colonna shell_jobs.description', () => {
  it('un DB senza la colonna la riceve all\'avvio e un secondo avvio non fallisce', async () => {
    const dir = makeTmpDir()
    const dbPath = join(dir, 'sandbot.db')

    // Costruisce a mano un DB vecchio con shell_jobs SENZA la colonna description
    const legacy = new DatabaseSync(dbPath)
    legacy.exec(`
      CREATE TABLE shell_jobs (
        id TEXT PRIMARY KEY,
        agent_id TEXT NOT NULL,
        command TEXT NOT NULL,
        secret_names TEXT NOT NULL DEFAULT '[]',
        mode TEXT NOT NULL,
        pid INTEGER,
        log_path TEXT NOT NULL,
        started_at INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'running',
        exit_code INTEGER,
        finished_at INTEGER,
        awaited INTEGER NOT NULL DEFAULT 0,
        notified INTEGER NOT NULL DEFAULT 0
      );
      INSERT INTO shell_jobs(id, agent_id, command, secret_names, mode, pid, log_path, started_at, status)
      VALUES('sh-legacy', 'a1', 'ls /workspace', '[]', 'box', NULL, '.sandbot/shells/sh-legacy.log', 1000, 'done');
    `)
    legacy.close()

    // Primo avvio dello store reale: aggiunge la colonna senza perdere la riga vecchia
    vi.resetModules()
    const store1 = await import('../db')
    store1.setDataDir(dir)
    const conn1 = store1.db()
    const cols1 = conn1.prepare("SELECT name FROM pragma_table_info('shell_jobs')").all() as Array<{ name: string }>
    expect(cols1.some((c) => c.name === 'description')).toBe(true)
    expect(getShellJob(conn1, 'sh-legacy')?.description).toBeNull()

    createShellJob(conn1, {
      id: 'sh-new', agent_id: 'a1', command: 'npm test',
      description: 'Esegue i test del progetto',
      secret_names: [], mode: 'box', pid: null, log_path: '.sandbot/shells/sh-new.log', started_at: 2000
    })
    expect(getShellJob(conn1, 'sh-new')?.description).toBe('Esegue i test del progetto')
    conn1.close()

    // Secondo avvio (idempotente): non fallisce e preserva i dati
    vi.resetModules()
    const store2 = await import('../db')
    store2.setDataDir(dir)
    const conn2 = store2.db()
    expect(getShellJob(conn2, 'sh-legacy')?.description).toBeNull()
    expect(getShellJob(conn2, 'sh-new')?.description).toBe('Esegue i test del progetto')
    conn2.close()
  })
})
