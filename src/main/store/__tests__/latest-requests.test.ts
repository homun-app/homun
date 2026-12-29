// What the Library reads of a chat: enough to tell the jobs, never the arguments nor the answers of the tools.
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { TEST_TMP_BASE } from '../../../test-tmp'
import * as store from '../db'

let dir: string
beforeAll(() => { dir = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-latest-requests-')); store.setDataDir(dir); store.db() })
afterAll(() => { rmSync(dir, { recursive: true, force: true }) })

it('gives the last rows of one bot in order, without what the tools received and answered', () => {
  const a = store.createAgent('Lia', '').id, b = store.createAgent('Ugo', '').id
  const add = (agentId: string, kind: string, role: string, content: string, meta: object = {}): number => store.appendEntry({ agentId, kind, role, content, meta } as never).id
  add(a, 'message', 'user', 'vecchia')
  add(b, 'message', 'user', 'di un altro')
  const asked = add(a, 'message', 'user', 'Cerca i prezzi')
  const call = add(a, 'tool-call', 'assistant', 'run-command', { id: 'x', name: 'run-command', arguments: '{"command":"cat segreto.txt"}', squadId: 7 })
  add(a, 'tool-result', 'system', 'la risposta dello strumento', { callId: 'x' })
  add(a, 'thinking', 'assistant', 'un pensiero')
  const said = add(a, 'send-message', 'assistant', 'x'.repeat(50_000))
  const rows = store.latestRequests(a, 3)
  expect(rows.map((r) => r.id)).toEqual([asked, call, said])
  expect(rows[1]!.meta).toMatchObject({ squadId: 7 })
  expect(rows[2]!.content.length).toBeLessThan(5_000)
  expect(JSON.stringify(rows)).not.toMatch(/segreto|la risposta dello strumento|un pensiero|di un altro/)
})
