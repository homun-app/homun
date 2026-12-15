import { expect, it } from 'vitest'
import { isAbsolute, join } from 'node:path'
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, statSync } from 'node:fs'
import { TEST_TMP_BASE } from '../../test-tmp'
import { QWEN_35_4B } from '../../main/agent/local-catalog'
import { downloadLocalModel } from '../../main/agent/local-model'
import { createLocalModelServer, prodDeps } from '../local-model-server'

// A reset during a multi-GB transfer can leave a valid partial file.
// Reuse the production Range downloader and the same deadline across attempts.
async function fetchCatalog(dir: string) {
  const signal = AbortSignal.timeout(540000)
  for (let attempt = 1; ; attempt++) {
    try {
      return await downloadLocalModel({ fetch, modelsDir: () => dir, entry: QWEN_35_4B, signal })
    } catch (error) {
      const cause = error instanceof Error ? error.cause as NodeJS.ErrnoException | undefined : undefined
      const transient = ['UND_ERR_SOCKET', 'ECONNRESET', 'ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT', 'EAI_AGAIN'].includes(cause?.code ?? '') ||
        (error instanceof Error && /^model download failed \(HTTP (429|5\d\d)\)$/.test(error.message))
      if (attempt >= 3 || signal.aborted || !transient) throw error
      console.log('Retrying interrupted model transfer', attempt)
      await new Promise(resolve => setTimeout(resolve, 3000 * attempt))
    }
  }
}

// Opt-in on the disposable Windows preview only. Use the same downloader and
// pinned SHA-256 as the app, with no persistent model cache or provider account.
it.skipIf(process.env.HOMUN_TEST_FULL_MODEL !== '1')('installed CPU server answers with the complete catalog model', async () => {
  expect(process.platform).toBe('win32')
  expect(process.env.GITHUB_ACTIONS).toBe('true')
  const serverBin = process.env.HOMUN_TEST_LLAMA_BIN ?? ''
  expect(isAbsolute(serverBin) && statSync(serverBin).isFile()).toBe(true)
  const dir = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-qwen-'))
  const pidFile = join(dir, 'server.pid')
  const started = Date.now()
  try {
    const { path } = await fetchCatalog(dir)
    expect(statSync(path).size).toBe(QWEN_35_4B.sizeBytes)
    const ready = Date.now()
    console.log('Verified pinned GGUF bytes', QWEN_35_4B.sizeBytes, 'download and verification ms', ready - started)
    const server = createLocalModelServer({
      deps: prodDeps(dir, dir), serverBin, modelFile: path, pidFile, healthTimeoutMs: 180000
    })
    try {
      const { baseUrl, apiKey } = await server.ensureRunning()
      const startupMs = Date.now() - ready
      const entry = QWEN_35_4B
      const ms = (start: number) => Math.round(performance.now() - start)
      expect(baseUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)

      const chat = (key?: string) => fetch(baseUrl + '/v1/chat/completions', {
        method: 'POST', signal: AbortSignal.timeout(90000),
        headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) },
        body: JSON.stringify({
          model: entry.id,
          messages: [{ role: 'user', content: 'Reply with just the number. What is 6 times 7?' }],
          temperature: 0, top_k: 1, seed: 0, max_tokens: 48,
          chat_template_kwargs: { enable_thinking: false }
        })
      })
      expect((await chat()).status, 'without the key').toBe(401)
      const tAnswer = performance.now()
      const response = await chat(apiKey)
      const answerMs = ms(tAnswer)
      expect(response.status).toBe(200)
      const body = await response.json()
      const choice = body.choices?.[0]
      const content = typeof choice?.message?.content === 'string' ? choice.message.content : ''
      const reasoning = typeof choice?.message?.reasoning_content === 'string' ? choice.message.reasoning_content : ''
      const tokens = body.usage?.completion_tokens ?? 0
      console.log('[llama-catalog-installed] ' + JSON.stringify({
        startupMs, answerMs, completionTokens: tokens,
        tokensPerSecond: body.timings?.predicted_per_second ?? null, finishReason: choice?.finish_reason ?? null
      }))
      // Never print completion text, even when an assertion fails.
      expect(/\b42\b/.test(content), 'correct arithmetic answer').toBe(true)
      expect(tokens, 'completion tokens').toBeGreaterThan(0)
      expect(reasoning.trim().length, 'no reasoning_content').toBe(0)
      expect(content.includes('<think>'), 'no <think> in the content').toBe(false)

      // ---- fermato DAVVERO: niente pidfile, la porta non risponde più ----
      await server.stop()
      expect(existsSync(pidFile)).toBe(false)
      await expect(fetch(baseUrl + '/health', { signal: AbortSignal.timeout(2000) })).rejects.toThrow()
    } finally {
      await server.stop()
    }
    if (process.env.HOMUN_TEST_STAGE_CHAT === '1') {
      const staging = join(process.env.RUNNER_TEMP!, 'homun-qwen-chat')
      mkdirSync(staging)
      renameSync(path, join(staging, QWEN_35_4B.file))
    }
  } finally {
    rmSync(dir, {recursive: true, force: true, maxRetries: 4})
  }
}, 900000)
