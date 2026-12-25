import { afterEach, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../../test-tmp'
import { appendEntry, createAgent, db, setDataDir } from '../../store/db'
import * as memory from '../../memory/engine'
import { uiText, UI } from '../../ui-language'
import { auxiliaryTurn } from '../auxiliary-turn'

const root = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-aux-access-'))
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  db().close()
  rmSync(root, { recursive: true, force: true })
})

it('isolates managed history, stops a slow request on revocation and rejects a stale request before send', async () => {
  setDataDir(root)
  const bot = createAgent('Alfa')
  const grants = [{ id: 'one', subject: memory.botActor(bot.id), actions: ['read'], inForce: true }]
  const engine = { reader: vi.fn(), grants: { list: async () => ({ preset: 'gestisci', grants }) } }
  vi.spyOn(memory, 'memoryEngine').mockResolvedValue(engine as unknown as Awaited<ReturnType<typeof memory.memoryEngine>>)
  const add = () => appendEntry({ agentId: bot.id, role: 'user', kind: 'message', content: 'Private' })
  const before = add()
  const access = await auxiliaryTurn(bot)
  expect(access.floor).toBe(before.id)
  const last = add()
  vi.useFakeTimers()
  const err = uiText(UI.memoryAccessChanged)
  const answer = access.run(async signal => new Promise<string>((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason))
    grants.length = 0
  }))
  const check = expect(answer).rejects.toThrow(err)
  await vi.advanceTimersByTimeAsync(300)
  await check
  expect(vi.getTimerCount()).toBe(0)
  const call = vi.fn()
  await expect(access.run(call)).rejects.toThrow(err)
  expect(call).not.toHaveBeenCalled()
  grants.push({ id: 'two', subject: memory.botActor(bot.id), actions: ['read'], inForce: true })
  expect((await auxiliaryTurn(bot)).floor).toBe(last.id)
})
