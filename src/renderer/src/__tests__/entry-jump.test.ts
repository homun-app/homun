import { stubApiMethod } from './render-helper-install'
import { describe, expect, it } from 'vitest'
import { useStore } from '../store'

const entry = { id: 8, agentId: 'trains', kind: 'message', role: 'user', content: 'Station', meta: null, createdAt: 12 }

describe('direct chat search navigation', () => {
  it('resolves a target only inside the requested chat and clears it on a normal visit', async () => {
    stubApiMethod('getEntries', () => [entry])
    stubApiMethod('listSubagents', () => [])
    await useStore.getState().select('trains', 8)
    expect(useStore.getState().entryJump).toEqual({ agentId: 'trains', entryId: 8, state: 'ready' })
    await useStore.getState().select('trains')
    expect(useStore.getState().entryJump).toBeUndefined()
    await useStore.getState().select('hotels', 8)
    expect(useStore.getState().entryJump?.state).toBe('missing')
    stubApiMethod('getEntries', () => [{ ...entry, meta: { groupId: 4 } }])
    await useStore.getState().select('trains', 8)
    expect(useStore.getState().entryJump?.state).toBe('missing')
  })

  it('does not expose errors and ignores a late response from a previous selection', async () => {
    stubApiMethod('getEntries', async () => { throw new Error('private data') })
    await useStore.getState().select('trains', 8)
    expect(useStore.getState().entryJump).toEqual({ agentId: 'trains', entryId: 8, state: 'failed' })
    let finish!: () => void
    stubApiMethod('getEntries', () => new Promise(resolve => { finish = () => resolve([entry]) }))
    const stale = useStore.getState().select('trains', 8)
    stubApiMethod('getEntries', () => [])
    await useStore.getState().select('hotels', 2)
    finish()
    await stale
    expect(useStore.getState().entryJump).toEqual({ agentId: 'hotels', entryId: 2, state: 'missing' })
    expect(useStore.getState().entries).toEqual([])
  })
})
