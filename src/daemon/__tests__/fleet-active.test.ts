import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { TEST_TMP_BASE } from '../../test-tmp'

it.each(['archived', 'deleted'] as const)('keeps an owned %s coordinator out of the active fleet until restored', async state => {
  vi.resetModules()
  const store = await import('../../main/store/db')
  const dir = mkdtempSync(join(TEST_TMP_BASE, 'fleet-active-'))
  store.setDataDir(dir)
  const connection = store.db()
  try {
    const groups = await import('../../main/store/groups')
    const { listAgentsTool, updateAgentTool, deleteAgentTool } = await import('../../main/agent/tools/agents')
    const owner = store.createAgent('Ada')
    const target = store.createAgent('RemovedReviewer', 'Original role', { createdBy: owner.id })
    const active = store.createAgent('ActiveBuyer', 'Purchasing', { createdBy: owner.id })
    const main = store.createAgent('PrimaryBot', 'Contact', { createdBy: owner.id })
    store.setSetting('mainAgentId', main.id)
    const group = groups.createGroup('Project team', '', owner.id, [target.id, active.id], target.id)
    store.appendEntry({ agentId: target.id, kind: 'message', role: 'user', content: 'Synthetic private history' })
    groups.addGroupMessage({
      groupId: group.id, authorKind: 'agent', authorId: target.id, authorName: target.name, text: 'Synthetic team history'
    })
    const chat = store.getEntries(target.id)
    const history = groups.groupMessages(group.id)
    expect(chat).toHaveLength(1)
    expect(history).toHaveLength(1)

    const roster = async () => (await listAgentsTool(owner.id, 'list_agents', {}, {})).output
    const edit = (agentId: string) => updateAgentTool(owner.id, 'update_agent', { agentId, name: 'UpdatedReviewer', role: 'New role' }, {})
    const remove = (agentId: string) => deleteAgentTool(owner.id, 'delete_agent', { agentId }, {})
    const initial = await roster()
    expect(initial).toContain(target.id)
    expect(initial).toContain(target.name)
    expect(initial).toContain(group.name)
    expect(groups.getGroup(group.id)?.coordinator_id).toBe(target.id)
    expect(groups.groupMemberIds(group.id)).toContain(target.id)

    const change = state === 'archived' ? store.setAgentArchived : store.setAgentDeleted
    const at = Date.now()
    change(target.id, at)
    const removed = store.getAgent(target.id)
    expect(removed).toMatchObject({ createdBy: owner.id, [state === 'archived' ? 'archivedAt' : 'deletedAt']: at })
    const output = await roster()
    expect(output).not.toContain(target.id)
    expect(output).not.toContain(target.name)
    expect(output).not.toContain('Original role')
    expect(output).toContain(active.id)
    expect(output).toContain(main.id)
    const team = output.split('\n').find(line => line.includes(group.name))
    expect(team).toContain(active.name)
    expect(team).not.toContain(target.id)
    expect(team).not.toContain(target.name)

    // The creator may remember a valid id. Recheck availability at execution.
    const rejectedEdit = await edit(target.id)
    expect(rejectedEdit.meta.updatedAgentId).toBeUndefined()
    expect(rejectedEdit.output).toMatch(/not available|unavailable|not found|archived|removed|inactive|not active/i)
    expect(store.getAgent(target.id)).toEqual(removed)
    const rejectedDelete = await remove(target.id)
    expect(rejectedDelete.meta.deletedAgentId).toBeUndefined()
    expect(rejectedDelete.output).toMatch(/not available|unavailable|not found|archived|removed|inactive|not active/i)
    expect(store.getAgent(target.id)).toEqual(removed)
    expect(store.getEntries(target.id)).toEqual(chat)
    expect(groups.groupMessages(group.id)).toEqual(history)
    expect(groups.getGroup(group.id)?.coordinator_id).toBe(target.id)
    expect(groups.groupMemberIds(group.id)).toContain(target.id)
    expect(connection.prepare('SELECT id FROM jobs WHERE agent_id=?').all(target.id)).toEqual([])

    // Ownership does not override the special protection of the main bot.
    const before = store.getAgent(main.id)
    expect((await edit(main.id)).meta.updatedAgentId).toBeUndefined()
    expect((await remove(main.id)).meta.deletedAgentId).toBeUndefined()
    expect(store.getAgent(main.id)).toEqual(before)

    change(target.id, null)
    const restored = await roster()
    expect(restored).toContain(target.id)
    expect(restored.split('\n').find(line => line.includes(group.name))).toContain(target.name)
    expect((await edit(target.id)).meta.updatedAgentId).toBe(target.id)
    expect(store.getAgent(target.id)).toMatchObject({ name: 'UpdatedReviewer', description: 'New role' })
    expect(store.getEntries(target.id)).toEqual(chat)
    expect(groups.groupMessages(group.id)).toEqual(history)
    expect(store.getAgent(active.id)?.name).toBe(active.name)
  } finally {
    connection.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
