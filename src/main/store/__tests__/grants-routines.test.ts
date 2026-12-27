// Which consents reach the work nobody is watching: rows from before the change
// stay unanswered, a chat consent neither gives nor takes away the routine one.
import { afterAll, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { TEST_TMP_BASE } from '../../../test-tmp'

const TMP = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-grants-routines-'))
afterAll(() => rmSync(TMP, { recursive: true, force: true }))

it('keeps old rows unanswered and never widens a consent from the chat', async () => {
  const raw = new DatabaseSync(join(TMP, 'sandbot.db'))
  raw.exec('CREATE TABLE grants (id INTEGER PRIMARY KEY AUTOINCREMENT, tool TEXT NOT NULL, target TEXT NOT NULL, created_at INTEGER, scope TEXT, expires_at INTEGER, agent_id TEXT)')
  raw.exec("INSERT INTO grants(tool, target, created_at) VALUES('comando_mac', 'ls', 1)")
  raw.exec("INSERT INTO grants(tool, target, created_at, agent_id) VALUES('comando_mac', 'cat', 1, 'no-routines')")
  raw.exec("CREATE TABLE routines (agent_id TEXT NOT NULL, title TEXT NOT NULL, prompt TEXT NOT NULL, schedule TEXT NOT NULL, enabled INTEGER DEFAULT 1, last_run INTEGER, created_at INTEGER, id INTEGER PRIMARY KEY AUTOINCREMENT)")
  raw.exec("INSERT INTO routines(agent_id, title, prompt, schedule) VALUES('a', 'Report', 'report', '0 9 * * *')")
  raw.close()
  const store = await import('../db')
  store.setDataDir(TMP)
  const of = (target: string): number | null | undefined => store.listGrants().find(g => g.target === target)?.routines
  expect(of('ls')).toBeNull()
  expect(of('cat')).toBe(0)
  store.addGrant('comando_mac', 'ls', undefined, undefined, null, false)
  expect(of('ls')).toBeNull()

  store.addGrant('comando_mac', 'git status', undefined, undefined, 'a', false)
  expect(of('git status')).toBe(0)
  store.addGrant('comando_mac', 'git status', undefined, undefined, 'a', true)
  expect(of('git status')).toBe(1)
  store.addGrant('comando_mac', 'git status', undefined, undefined, 'a', false)
  expect(of('git status')).toBe(1)
})
