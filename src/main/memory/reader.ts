import {
  botActor, ensureSearchCells, memoryCell, memoryEngine,
  type EngrammaCell, type EngrammaSearchInput
} from './engine'

// Only the daemon resolves the speaking bot. A target cell never supplies identity.
// The pinned pre-grants engine is single-user. A Reader failure must propagate.
export async function readableCell(agent: string, name: string):
  Promise<Pick<EngrammaCell, 'list' | 'get' | 'history'> | null> {
  const engine = await memoryEngine()
  const actor = botActor(agent)
  if (!engine.reader) return memoryCell(name, actor)
  const reader = engine.reader(actor)
  if (!(await reader.cells()).includes(name)) return null
  return {
    list: filter => reader.list(name, filter),
    get: id => reader.get(name, id),
    history: id => reader.history(name, id)
  }
}

export async function searchAsBot(agent: string, names: string[], query: EngrammaSearchInput) {
  const engine = await memoryEngine()
  if (!engine.reader) {
    await ensureSearchCells(agent)
    return engine.search(names, query)
  }
  const reader = engine.reader(botActor(agent))
  const allowed = new Set(await reader.cells())
  const cells = names.filter(name => allowed.has(name))
  return cells.length ? reader.search(cells, query) : []
}
