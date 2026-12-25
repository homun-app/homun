import { expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, copyFileSync, mkdtempSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../test-tmp'

async function open(dir: string) {
  vi.resetModules()
  const store = await import('../../main/store/db')
  store.setDataDir(dir)
  const db = store.db()
  const folders = await import('../../main/store/agent-folders')
  const watches = await import('../folder-watch')
  return { db, store, folders, watches }
}

it('blocks a stale queue and only delivers the still authorized folder once', async () => {
  const tmp = realpathSync(mkdtempSync(join(TEST_TMP_BASE, 'recovery-queue-')))
  const dir = join(tmp, 'data')
  const file = join(dir, 'sandbot.db')
  const old = join(tmp, 'old.db')
  const current = join(tmp, 'current.db')
  let session = await open(dir)
  const emit = vi.fn()
  try {
    const agent = session.store.createAgent('Buyer').id
    const watch = (label: string) => {
      const root = mkdtempSync(join(tmp, label))
      const grant = session.folders.addAgentFolder(agent, root)
      const trigger = session.watches.bindFolderWatch(agent, {
        type: 'folder_watch', root, addedAt: grant.added_at, intervalMin: 5, extension: 'csv'
      })
      const routine = session.store.createRoutine(agent, label, 'List changes', '', { trigger })
      return { root, id: routine.id }
    }
    const a = watch('A')
    const b = watch('B')
    const step = 300_000
    const now = Date.now() + 2 * step
    const tick = (at: number) => session.watches.tickFolderWatches({ db: session.db, emit }, at)
    await tick(now - step)
    writeFileSync(join(a.root, 'only-a.csv'), 'SYNTHETIC-CONTENT-A')
    writeFileSync(join(b.root, 'only-b.csv'), 'SYNTHETIC-CONTENT-B')
    await tick(now)
    const queued = () => session.db.prepare("SELECT id FROM jobs WHERE kind='routine-run' AND status='queued'").all()
    expect(queued()).toHaveLength(2)
    session.db.close()
    copyFileSync(file, old)
    session = await open(dir)
    expect(session.folders.removeAgentFolder(agent, a.root)).toBe(true)
    session.db.close()
    renameSync(file, current)
    copyFileSync(old, file)
    vi.resetModules()
    const { runDaemonRuntime } = await import('../runtime')
    const onServer = vi.fn()
    await expect(runDaemonRuntime({ dataDir: dir, buildId: 'offline', getVersion: () => '0', onServer }))
      .rejects.toThrow('current permissions')
    expect(onServer).not.toHaveBeenCalled()
    expect(existsSync(join(dir, 'daemon.lock'))).toBe(false)
    renameSync(current, file)
    session = await open(dir)
    const { claimDueJobs, completeJob } = await import('../../main/store/jobs')
    const { makeJobRunner } = await import('../run-job')
    const delivered: string[] = []
    const runner = makeJobRunner(session.db, async (id, text) => {
      expect(id).toBe(agent)
      expect(text).not.toContain('SYNTHETIC-CONTENT')
      delivered.push(text)
    })
    for (let n = 0; n < 2; n++) {
      const [job] = claimDueJobs(session.db, now + step, 60_000, 1)
      expect(job.kind).toBe('routine-run')
      await runner(job, emit)
      expect(completeJob(session.db, job, now + step)).toBe(true)
    }
    expect(delivered).toEqual([expect.stringContaining('only-b.csv')])
    expect(delivered[0]).not.toContain('only-a.csv')
    session.db.close()
    session = await open(dir)
    await tick(now + 2 * step)
    expect(queued()).toEqual([])
    expect(session.store.getRoutine(a.id)?.enabled).toBe(0)
    expect(session.store.getRoutine(b.id)?.enabled).toBe(1)
  } finally {
    if (session.db.isOpen) session.db.close()
    rmSync(tmp, { recursive: true, force: true })
  }
})

it('stops a misplaced registry backup before opening a database or acquiring the daemon lock', async () => {
  const dir = mkdtempSync(join(TEST_TMP_BASE, 'offline-memory-'))
  try {
    mkdirSync(join(dir, 'memory'))
    writeFileSync(join(dir, 'memory', 'DO-NOT-RESTORE.txt'), '')
    vi.resetModules()
    const { runDaemonRuntime } = await import('../runtime')
    await expect(runDaemonRuntime({ dataDir: dir, buildId: 'offline', getVersion: () => '0' }))
      .rejects.toThrow('DO-NOT-RESTORE.txt')
    expect(existsSync(join(dir, 'daemon.lock'))).toBe(false)
    expect(existsSync(join(dir, 'sandbot.db'))).toBe(false)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
