import { it, expect } from 'vitest'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../../test-tmp'
import { createAgent, saveProviders, setDataDir, setSetting, modelUsageSummary } from '../../store/db'
import { screenKey } from '../../../shared/screen-model'
import { chooseScreen, readScreen, screenMessage } from '../screen-reader'

it('sends only an isolated goal and screenshot to the confirmed service and accounts for it', async () => {
  const dir = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-screen-model-'))
  const requests: string[] = []
  const server = createServer((req, res) => {
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'eye:cloud', digest: 'abc' }] }))
    if (req.url === '/api/show') return res.end(JSON.stringify({ capabilities: ['vision'] }))
    let raw = ''
    req.on('data', chunk => { raw += chunk })
    req.on('end', () => {
      requests.push(raw)
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      const chunks = [
        { choices: [{ index: 0, delta: { content: 'Visible text' }, finish_reason: null }] },
        { choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 70, completion_tokens: 5, total_tokens: 75 } }
      ]
      res.end(chunks.map(c => 'data: ' + JSON.stringify({ id: 'x', object: 'chat.completion.chunk', ...c }) + '\n\n').join('') + 'data: [DONE]\n\n')
    })
  })
  try {
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const port = (server.address() as { port: number }).port
    setDataDir(dir)
    const agent = createAgent('Vision test')
    const provider = { id: 'eye', kind: 'ollama' as const, name: 'Test', baseUrl: 'http://127.0.0.1:' + port, enabled: true, apiKey: '' }
    saveProviders([provider])
    const routes = [{ providerId: 'eye', model: 'eye:cloud' }]
    setSetting(screenKey, routes)
    const price = (input: number) => setSetting('providers.modelPrices', { eye: { 'eye:cloud': { input, output: 12 } } })
    price(2)
    const choice = await chooseScreen(routes)
    expect(choice).toBeDefined()
    const png = Buffer.from([137,80,78,71,13,10,26,10,0,0,0,13]).toString('base64')
    const goal = 'Check screen'
    const send = () => readScreen(agent.id, routes, choice!, goal, png, new AbortController().signal, async () => {})
    expect(JSON.stringify(screenMessage(choice!, goal, false))).not.toContain('127.0.0.1')
    expect(await send()).toBe('Visible text')
    const body = JSON.parse(requests[0]!)
    expect(body.messages).toHaveLength(2)
    expect(JSON.stringify(body.messages[1])).toContain(png)
    expect(JSON.stringify(body.messages[1])).toContain(goal)
    expect(body.tools ?? []).toHaveLength(0)
    expect(modelUsageSummary()[0]).toMatchObject({ model: 'eye:cloud', input: 70, output: 5 })
    price(3)
    await expect(send()).rejects.toThrow(/changed/)
    price(2)
    saveProviders([{ ...provider, apiKey: 'synthetic-new-account' }])
    await expect(send()).rejects.toThrow(/changed/)
    expect(requests).toHaveLength(1)
  } finally {
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
    rmSync(dir, { recursive: true, force: true })
  }
})
