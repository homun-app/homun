import { expect, it, vi } from 'vitest'
import { copyFileSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../../test-tmp'

async function open(dir: string, profile?: string) {
  vi.resetModules()
  const store = await import('../db')
  store.setDataDir(dir, profile)
  const db = store.db()
  const folders = await import('../agent-folders')
  return { store, db, folders }
}

it('blocks an old database before publishing it, keeps the current routine and revocations on two restarts', async () => {
  const dir = mkdtempSync(join(TEST_TMP_BASE, 'revocations-'))
  const file = join(dir, 'sandbot.db')
  const witness = join(dir, 'permissions-checkpoint.sqlite')
  const old = join(dir, 'old')
  const current = join(dir, 'current')
  let session = await open(dir)
  try {
    const id = session.store.createAgent('Alfa', '').id
    session.folders.addAgentFolder(id, '/a')
    session.folders.addAgentFolder(id, '/b')
    const routine = session.store.createRoutine(id, 'Check', 'Count', '0 9 * * *')
    session.db.close()
    copyFileSync(file, old)
    session = await open(dir)
    expect(session.folders.removeAgentFolder(id, '/a')).toBe(true)
    session.db.close()
    renameSync(file, current)
    copyFileSync(old, file)
    await expect(open(dir)).rejects.toThrow('current permissions')
    const failed = await import('../db')
    expect(() => failed.db()).toThrow('current permissions')
    renameSync(current, file)
    session = await open(dir)
    session.store.updateRoutine(routine.id, { enabled: 0 })
    session.db.prepare('UPDATE routines SET paused_for_away=1 WHERE id=?').run(routine.id)
    session.db.close()
    copyFileSync(file, old)
    session = await open(dir)
    session.store.pauseRoutinesOfAgent(id)
    session.db.close()
    renameSync(file, current)
    copyFileSync(old, file)
    await expect(open(dir)).rejects.toThrow('current permissions')
    renameSync(current, file)
    renameSync(witness, witness + '.saved')
    await expect(open(dir)).rejects.toThrow('current permissions')
    renameSync(witness + '.saved', witness)
    for (let n = 0; n < 2; n++) {
      session = await open(dir)
      expect(session.folders.findAgentFolder(id, '/a')).toBeNull()
      expect(session.folders.findAgentFolder(id, '/b')).toBeTruthy()
      expect(session.store.getRoutine(routine.id)?.enabled).toBe(0)
      session.db.close()
    }
  } finally {
    if (session.db.isOpen) session.db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

it('accepts a pre-savepoint copy after rollback but blocks it after committed grant removal', async () => {
  const dir = mkdtempSync(join(TEST_TMP_BASE, 'revocation-grant-'))
  const file = join(dir, 'sandbot.db')
  const old = join(dir, 'old.db')
  let session = await open(dir)
  try {
    session.store.addGrant('read', 'synthetic')
    const id = Number(session.db.prepare('SELECT id FROM grants').get()!.id)
    session.db.close()
    copyFileSync(file, old)
    session = await open(dir)
    session.db.exec('SAVEPOINT sp')
    session.store.removeGrant(id)
    session.db.exec('ROLLBACK TO sp; RELEASE sp')
    expect(session.db.prepare('SELECT count(*) AS c FROM grants').get()!.c).toBe(1)
    session.db.close()
    copyFileSync(old, file)
    session = await open(dir)
    session.store.removeGrant(id)
    session.db.close()
    copyFileSync(old, file)
    await expect(open(dir)).rejects.toThrow('current permissions')
  } finally {
    if (session.db.isOpen) session.db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

it.each(['permissions', 'approvals.mode', 'approvals.bot.alfa', 'agent.teamModels.alfa'])('detects an older policy for %s', async key => {
  const dir = mkdtempSync(join(TEST_TMP_BASE, 'revocation-policy-'))
  const file = join(dir, 'sandbot.db')
  const old = join(dir, 'old.db')
  let session = await open(dir)
  try {
    session.store.setSetting(key, 'full')
    session.db.close()
    copyFileSync(file, old)
    session = await open(dir)
    session.store.setSetting(key, 'ask')
    session.db.close()
    copyFileSync(old, file)
    await expect(open(dir)).rejects.toThrow('current permissions')
  } finally {
    if (session.db.isOpen) session.db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

it.each([true, false])('blocks rollback of both databases, legacy pair %s', async legacy => {
  const profile = mkdtempSync(join(TEST_TMP_BASE, 'profile-'))
  const dir = join(profile, 'data')
  mkdirSync(dir)
  let s: Awaited<ReturnType<typeof open>> | undefined
  try {
    s = await open(dir, legacy ? undefined : profile)
    const id = s.store.createAgent('A', '').id
    s.folders.addAgentFolder(id, '/a')
    s.db.close()
    const db = join(dir, 'sandbot.db'), ck = join(dir, 'permissions-checkpoint.sqlite')
    const legacyDb = join(profile, 'legacy.db'), legacyCk = join(profile, 'legacy-checkpoint.sqlite')
    copyFileSync(db, legacyDb)
    copyFileSync(ck, legacyCk)
    s = await open(dir, profile)
    s.db.exec('SAVEPOINT change')
    expect(s.folders.removeAgentFolder(id, '/a')).toBe(true)
    s.db.exec('ROLLBACK TO change; RELEASE change')
    s.db.close()
    s = await open(dir, profile)
    expect(s.folders.removeAgentFolder(id, '/a')).toBe(true)
    s.db.close()
    const curDb = join(profile, 'current.db'), curCk = join(profile, 'current-checkpoint.sqlite')
    copyFileSync(db, curDb)
    copyFileSync(ck, curCk)
    copyFileSync(legacyDb, db)
    copyFileSync(legacyCk, ck)
    await expect(open(dir, profile)).rejects.toThrow(/current permissions/)
    copyFileSync(curDb, db)
    copyFileSync(curCk, ck)
    const anchor = join(profile, 'permissions-profile.sqlite')
    await expect(open(dir)).rejects.toThrow(/current permissions/)
    renameSync(anchor, anchor + '.saved')
    await expect(open(dir, profile)).rejects.toThrow(/current permissions/)
    renameSync(anchor + '.saved', anchor)
    for (let i = 0; i < 2; i++) {
      s = await open(dir, profile)
      expect(s.folders.findAgentFolder(id, '/a')).toBeNull()
      s.db.close()
    }
  } finally {
    if (s && s.db.isOpen) s.db.close()
    rmSync(profile, { recursive: true, force: true })
  }
})
