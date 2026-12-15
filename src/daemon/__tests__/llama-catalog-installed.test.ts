import { expect, it } from 'vitest'
import { isAbsolute, join } from 'node:path'
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { TEST_TMP_BASE } from '../../test-tmp'
import { QWEN_35_4B } from '../../main/agent/local-catalog'
import { downloadLocalModel } from '../../main/agent/local-model'
import { createLocalModelServer, prodDeps } from '../local-model-server'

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
    const { path } = await downloadLocalModel({
      fetch, modelsDir: () => dir, entry: QWEN_35_4B, signal: AbortSignal.timeout(540000)
    })
    expect(statSync(path).size).toBe(QWEN_35_4B.sizeBytes)
    const ready = Date.now()
    console.log('Verified pinned GGUF bytes', QWEN_35_4B.sizeBytes, 'download and verification ms', ready - started)
    const server = createLocalModelServer({
      deps: prodDeps(dir, dir), serverBin, modelFile: path, pidFile, healthTimeoutMs: 180000
    })
    try {
      const { baseUrl, apiKey } = await server.ensureRunning()
      const loaded = Date.now()
      const res = await fetch(baseUrl + '/v1/chat/completions', {
        method: 'POST', signal: AbortSignal.timeout(90000),
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey },
        body: JSON.stringify({ model: QWEN_35_4B.id, temperature: 0, max_tokens: 48, stream: false,
          chat_template_kwargs: { enable_thinking: false },
          messages: [{ role: 'user', content: 'Reply with just the number. What is 6 times 7?' }] })
      })
      expect(res.status).toBe(200)
      const reply = await res.json()
      const content = reply.choices?.[0]?.message?.content
      expect(typeof content === 'string' && /\b42\b/.test(content)).toBe(true)
      expect(reply.usage?.completion_tokens).toBeGreaterThan(0)
      console.log('Qwen catalog answer verified. Load ms', loaded - ready, 'response ms', Date.now() - loaded,
        'completion tokens', reply.usage.completion_tokens)
    } finally {
      await server.stop()
    }
    expect(existsSync(pidFile)).toBe(false)
  } finally {
    rmSync(dir, {recursive: true, force: true, maxRetries: 4})
  }
}, 900000)
