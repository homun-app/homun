import { expect, it, afterAll } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../../test-tmp'
import { setDataDir, db, createAgent, updateAgent, instructionHistory, saveInstructions, setAgentDeleted, setAgentArchived, deleteAgent, listAgents } from '../db'

const dir = mkdtempSync(join(TEST_TMP_BASE + '/', 'sandbot-versions-'))
setDataDir(dir)
afterAll(() => rmSync(dir, { recursive: true, force: true }))

it('keeps twenty previous instructions per bot and rejects a stale restore', () => {
  const { id } = createAgent('Ada', '0')
  const other = createAgent('Bea')
  for (let i = 1; i <= 21; i++) updateAgent(id, { description: String(i) })
  updateAgent(id, { name: 'New', description: '21' })
  expect(instructionHistory(other.id)).toEqual([])
  expect(instructionHistory(id).map(v => v.body)).toEqual(Array.from({ length: 20 }, (_, i) => String(20 - i)))
  expect(saveInstructions(id, '20', '1')).toBe(false)
  expect(saveInstructions(id, '21', '1')).toBe(true)
  expect(instructionHistory(id)[0].body).toBe('21')
  expect(saveInstructions(id, '1', '21')).toBe(true)
  expect(listAgents().find(a => a.id === id)?.description).toBe('21')
  expect(instructionHistory(id)[0].replacedAt).toBeGreaterThan(Date.now() - 5000)
})

it('preserves empty entries, hides removed bots, excludes children and purges on final delete', () => {
  const { id } = createAgent('C')
  const child = createAgent('D', '', { parentId: id })
  updateAgent(child.id, { description: 'child' })
  expect(saveInstructions(child.id, 'child', 'other')).toBe(false)
  expect(saveInstructions(id, '', 'secret')).toBe(true)
  expect(saveInstructions(id, 'secret', '')).toBe(true)
  for (const mark of [setAgentArchived, setAgentDeleted]) {
    mark(id, Date.now())
    expect(instructionHistory(id)).toEqual([])
    expect(saveInstructions(id, '', 'other')).toBe(false)
    mark(id, null)
    expect(instructionHistory(id).map(v => v.body)).toEqual(['secret', ''])
  }
  expect(JSON.stringify(listAgents())).not.toContain('secret')
  deleteAgent(id)
  expect(db().prepare('SELECT * FROM instruction_history WHERE agent_id IN (?,?)').all(id, child.id)).toEqual([])
})
