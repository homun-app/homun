import { afterEach, expect, it, vi } from 'vitest'
import { botActor, type EngrammaEngine } from '../engine'
import { readableCell, searchAsBot } from '../reader'
import { locateMemoryNote } from '../memory-store'
import { readHistoryWindow, searchHistory } from '../history-store'

const mocks = vi.hoisted(() => ({ engine: vi.fn(), entries: vi.fn() }))
vi.mock('../engine', async importOriginal => ({
  ...await importOriginal<typeof import('../engine')>(), memoryEngine: mocks.engine
}))
vi.mock('../../store/db', () => ({ getEntries: mocks.entries }))
afterEach(() => vi.clearAllMocks())

function setup(names: string[]) {
  const reader = { cells: vi.fn(async () => names), search: vi.fn(async () => []),
    get: vi.fn(), list: vi.fn(async () => []), history: vi.fn() }
  const engine = { reader: vi.fn(() => reader), search: vi.fn(), cell: vi.fn(),
    grants: { of: vi.fn(async () => []) } }
  mocks.engine.mockResolvedValue(engine as unknown as EngrammaEngine)
  return { reader, engine }
}

it('restricts a mixed recall and all-history search before ranking', async () => {
  const { engine, reader } = setup(['bot-a', 'storia-a', 'other'])
  await searchAsBot('a', ['bot-a', 'utente'], {text:'test'})
  expect(reader.search).toHaveBeenCalledWith(['bot-a'], {text:'test'})
  Object.assign(engine, {modelStatus: async () => ({present:false})})
  await searchHistory('test','a','all')
  expect(reader.search).toHaveBeenLastCalledWith(['storia-a'], expect.objectContaining({text:'test'}))
  expect(engine.search).not.toHaveBeenCalled()
  expect(engine.reader.mock.calls).toEqual([['homun:bot-a'], ['homun:bot-a']])
})

it('does not open an administrative cell on denial, empty set or mid-read revocation', async () => {
  const {engine,reader}=setup([])
  expect(await readableCell('a','utente')).toBeNull()
  expect(await searchAsBot('a',['utente'],{text:'test'})).toEqual([])
  expect(reader.search).not.toHaveBeenCalled()
  reader.cells.mockResolvedValue(['utente'])
  reader.get.mockRejectedValue(new Error('NOT_GRANTED'))
  await expect(locateMemoryNote('a','01MA4HCVBQKGDKG21TH33C1WQM')).rejects.toThrow('NOT_GRANTED')
  expect(engine.cell).not.toHaveBeenCalled()
})

it('uses the speaker to authorize a transcript before touching the local store', async () => {
  const {engine}=setup([])
  expect(await readHistoryWindow('target',1,5,'speaker')).toBeNull()
  expect(engine.grants.of).toHaveBeenCalledWith('homun:bot-speaker','storia-target')
  expect(mocks.entries).not.toHaveBeenCalled()
})

it('rejects actor aliases before normalization or truncation', () => {
  for (const id of ['','BOT','a.b','a/b','a'.repeat(65)]) expect(()=>botActor(id)).toThrow()
  expect(botActor('agent_123')).toBe('homun:bot-agent_123')
})
