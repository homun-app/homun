import { describe, expect, it } from 'vitest'
import type { GroupInfo } from '../../../shared/types'
import { addressedDraft, TeamDrafts, draftKey } from '../lib/team-drafts'

const team: GroupInfo = {
  id: 1, createdAt: 42, coordinatorId: 'lia', name: 'Team', description: '', createdBy: 'user',
  members: [{ agentId: 'lia', name: 'Lia', coordinator: true }], lastMessageAt: null, autonomy: 'ask'
}

describe('in-memory team drafts', () => {
  it('isolates teams and windows while keeping the same team across navigation', () => {
    const drafts = new TeamDrafts()
    const key = draftKey(team)
    drafts.get(key).setState({ text: 'Private' })
    expect(drafts.get(draftKey({ ...team, id: 2 })).getState().text).toBe('')
    expect(new TeamDrafts().get(key).getState().text).toBe('')
    drafts.prune([{ ...team, name: 'Renamed' }])
    expect(drafts.get(key).getState().text).toBe('Private')
  })
  it.each([{ coordinatorId: 'other' }, { deletedAt: 1 }, { archivedAt: 1 }, { createdAt: 43 }, { members: [] }])('drops stale draft after %o', change => {
    const drafts = new TeamDrafts()
    const key = draftKey(team)
    drafts.get(key).setState({ text: 'Private' })
    drafts.prune([{ ...team, ...change }])
    expect(drafts.get(key).getState().text).toBe('')
  })
})

it('keeps recipient drafts, files, map and send state isolated across navigation and pruning', () => {
  const drafts = new TeamDrafts()
  const key = draftKey(team)
  const root = drafts.get(key)
  root.setState({ text: 'report', mapText: 'status', files: [{ name: 'local.xlsx' } as never] })
  const first = addressedDraft(root, 'a')
  expect(first.getState().files).toEqual([])
  first.setState({ text: 'check', sending: true })
  expect(addressedDraft(root, 'b').getState().text).toBe('')
  expect(addressedDraft(root, null).getState()).toMatchObject({
    text: 'report', mapText: 'status', files: [{ name: 'local.xlsx' }], sending: false
  })
  expect(addressedDraft(drafts.get(key), 'a').getState().text).toBe('check')
  drafts.prune([])
  expect(addressedDraft(drafts.get(key), 'a').getState().text).toBe('')
})
