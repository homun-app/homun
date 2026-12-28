import { expect, it, vi } from 'vitest'
import type { Agent, GroupInfo, GroupMessageInfo, TranscriptEntry } from '../../../shared/types'
import { searchSoon, sources, searchMessages } from '../lib/message-search'

const scope = [{ id: 'a', name: 'A' }, { id: 8, name: 'Team' }]
const row = { agentId: 'a', id: 12, role: 'user', kind: 'message', content: 'Listino', meta: null, createdAt: 12 } as TranscriptEntry
const post = { groupId: 8, id: 4, authorKind: 'user', text: 'Listino', createdAt: 45 } as GroupMessageInfo
it('searches only active conversations and ordinary visible messages', async () => {
  expect(sources([...scope.slice(0,1), {id:'child', parentId:'a'}, {id:'old', archivedAt:42}] as Agent[],
    [scope[1], {id: 9, deletedAt:55}] as GroupInfo[])).toEqual(scope)
  const result = await searchMessages({
    getEntries: async () => [row, {...row, agentId:'b'}, {...row, kind:'thinking'},
      {...row, kind:'send-message', meta:{held:true}}, {...row, kind:'send-message', meta:{message:{type:'draft'}}},
      ...[{initiator:'BOT_INTRO'}, {initiator:'ROUTINE'}, {taskId:1}, {groupId:8}, {respondedTo:5}].map(meta=>({...row,meta}))],
    groupMessages: async () => [post, {...post, groupId: 5}, {...post, privateReply: true}, {...post, authorKind:'artifact'}]
  },scope,'listino',()=>false)
  expect(result.hits.map(h => h.post)).toEqual([4,12])
})
it('caps hits, reports a locked conversation and never echoes private errors', async () => {
  const result = await searchMessages({
    getEntries: async () => Array.from({length:31},(_,i)=>({...row,id:i,createdAt:i})),
    groupMessages: async () => { throw Error('private data') }
  }, scope,'listino',()=>false)
  expect(result).toMatchObject({more:true,incomplete:true})
  expect(result.hits).toHaveLength(25)
  expect(result.hits[0].post).toBe(30)
  expect(JSON.stringify(result)).not.toContain('private data')
})
it('stops after a cancelled read', async () => {
  const groupMessages = vi.fn()
  let cancelled = false
  expect((await searchMessages({getEntries: async () => { cancelled=true; return [row] }, groupMessages},
    scope,'Listino',()=>cancelled)).hits).toEqual([])
  expect(groupMessages).not.toHaveBeenCalled()
})

it('waits for a pause, and drops a search that a newer word has replaced', async () => {
  vi.useFakeTimers()
  const looked: string[] = []
  const shown: string[] = []
  const answers = new Map<string, () => void>()
  const search = (word: string) => searchSoon((stale) => {
    looked.push(word)
    return new Promise<string>((done) => answers.set(word, () => done(`${word} ${stale() ? 'stale' : 'fresh'}`)))
  }, (found) => { shown.push(found) })

  // still typing: the first word is never looked for
  const dropFirst = search('li')
  await vi.advanceTimersByTimeAsync(249)
  dropFirst()
  const dropSecond = search('lis')
  await vi.advanceTimersByTimeAsync(249)
  expect(looked).toEqual([])
  await vi.advanceTimersByTimeAsync(1)
  expect(looked).toEqual(['lis'])

  // replaced while it reads: it can tell, and its late answer is not shown
  dropSecond()
  search('listini')
  await vi.advanceTimersByTimeAsync(250)
  answers.get('listini')!()
  answers.get('lis')!()
  await vi.advanceTimersByTimeAsync(0)
  expect(looked).toEqual(['lis', 'listini'])
  expect(shown).toEqual(['listini fresh'])
  vi.useRealTimers()
})
