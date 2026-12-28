// The built-in model is shut down after ten idle minutes, counted from the end of its last
// answer. The whole path of a turn, with a stand-in for the engine: an HTTP server on 127.0.0.1.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createServer, type Server, type ServerResponse } from 'node:http'
import type { ProviderConfig } from '../../shared/types'
import type { LocalModelServerDeps } from '../local-model-server'

const engine = vi.hoisted(() => ({ now: 0, port: 0 }))
vi.mock('../local-model-server', async (importOriginal) => {
  const real = await importOriginal<typeof import('../local-model-server')>()
  const deps: LocalModelServerDeps = {
    now: () => engine.now, sleep: async () => undefined,
    spawn: () => {
      const exit: Array<(code: number) => void> = []
      return { pid: 1, kill: () => { for (const f of exit) f(0) }, on: (ev: string, f: never) => { if (ev === 'exit') exit.push(f) } }
    },
    fetch: async () => ({ ok: true, status: 200 }), findFreePort: async () => engine.port, newApiKey: () => 'key-test',
    processPathOf: async () => null, killPid: () => undefined, logLine: () => undefined,
    readFileText: () => null, writeFileText: () => undefined, removeFile: () => undefined, fileSize: () => null
  }
  return { ...real, createLocalModelServer: (o: Parameters<typeof real.createLocalModelServer>[0]) =>
    real.createLocalModelServer({ ...o, deps, logPath: undefined }) }
})
const { ensureLocalTurnProvider, localModelIdleTick, resetLocalModelServer } = await import('../local-model')
const { piLlmStream } = await import('../../main/agent/llm-pi')

const MINUTE = 60_000
const piece = (delta: object, finish: string | null = null): string =>
  'data: ' + JSON.stringify({ id: 'x', object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason: finish }] }) + '\n\n'

describe('the built-in model while it answers', () => {
  let http: Server
  let answers: ServerResponse[] = []
  beforeAll(async () => {
    http = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.write(piece({ reasoning_content: 'hmm' }))
      answers.push(res)
    })
    await new Promise<void>((r) => http.listen(0, '127.0.0.1', r))
    engine.port = (http.address() as { port: number }).port
  })
  afterAll(() => new Promise<void>((r) => { http.closeAllConnections(); http.close(() => r()) }))
  beforeEach(() => { resetLocalModelServer(); answers = []; engine.now = 1_000_000 })

  /** A request that has started to answer. */
  const ask = async () => {
    const provider = await ensureLocalTurnProvider({ id: 'homun-local', name: 'Local', kind: 'homun-local', baseUrl: '', apiKey: '', enabled: true } as ProviderConfig)
    const stop = new AbortController()
    const it = piLlmStream(provider, 'qwen3.5-4b', [{ role: 'user', content: 'x' }], [], stop.signal)[Symbol.asyncIterator]()
    expect((await it.next()).value).toEqual({ reasoningDelta: 'hmm' })
    return { it, stop }
  }
  const rest = async (it: AsyncIterator<unknown>): Promise<void> => { while (!(await it.next()).done); }
  /** Still on for ten minutes after the end, then off. */
  const idleFromHere = async (): Promise<void> => {
    await new Promise((r) => setTimeout(r, 50))
    engine.now += 9 * MINUTE
    expect(localModelIdleTick()).toBe(false)
    engine.now += 2 * MINUTE
    expect(localModelIdleTick()).toBe(true)
  }

  it('is not shut down, and the ten minutes start when the answer ends', async () => {
    const { it } = await ask()
    engine.now += 25 * MINUTE
    expect(localModelIdleTick()).toBe(false)
    answers[0]!.end(piece({ content: 'ok' }) + piece({}, 'stop') + 'data: [DONE]\n\n')
    await rest(it)
    await idleFromHere()
  })

  it('the same when the answer fails halfway', async () => {
    const { it } = await ask()
    engine.now += 25 * MINUTE
    expect(localModelIdleTick()).toBe(false)
    answers[0]!.destroy()
    await expect(rest(it)).rejects.toThrow()
    await idleFromHere()
  })

  it('the same when it is stopped and nobody reads the rest', async () => {
    const { stop } = await ask()
    engine.now += 25 * MINUTE
    expect(localModelIdleTick()).toBe(false)
    stop.abort()
    await idleFromHere()
  })

  it('one answer that ends does not free the model while another goes on', async () => {
    const a = await ask(), b = await ask()
    a.stop.abort()
    await new Promise((r) => setTimeout(r, 50))
    engine.now += 25 * MINUTE
    expect(localModelIdleTick()).toBe(false)
    b.stop.abort()
    await idleFromHere()
  })
})
