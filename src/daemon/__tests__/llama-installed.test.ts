import { expect, it } from 'vitest'
import { join } from 'node:path'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { TEST_TMP_BASE } from '../../test-tmp'
import { createLocalModelServer, prodDeps } from '../local-model-server'

// Opt in only on a disposable install with a pinned, tiny fixture.
const bin = process.env.HOMUN_TEST_LLAMA_BIN
const model = process.env.HOMUN_TEST_LLAMA_GGUF
it.skipIf(!bin || !model)('installed server generates tokens over authenticated loopback and stops', async () => {
  const dir = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-llama-'))
  const pidFile = join(dir, 'server.pid')
  const server = createLocalModelServer({
    deps: prodDeps(dir, dir), serverBin: bin!, modelFile: model!, pidFile,
    healthTimeoutMs: 30000
  })
  try {
    const {baseUrl, apiKey} = await server.ensureRunning()
    expect(baseUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
    const request = (key?: string) => fetch(baseUrl + '/completion', {
      method: 'POST', signal: AbortSignal.timeout(10000),
      headers: { 'Content-Type': 'application/json', ...(key ? {Authorization: 'Bearer ' + key} : {}) },
      body: JSON.stringify({prompt: 'Once upon a time', n_predict: 4, temperature: 0})
    })
    expect((await request()).status).toBe(401)
    const response = await request(apiKey)
    expect(response.ok).toBe(true)
    expect((await response.json()).tokens_predicted).toBeGreaterThan(0)
    await server.stop()
    expect(existsSync(pidFile)).toBe(false)
    await expect(fetch(baseUrl + '/health', {signal: AbortSignal.timeout(2000)})).rejects.toThrow()
  } finally {
    await server.stop()
    rmSync(dir, {recursive: true, force: true})
  }
}, 60000)
