// SC1 (fase sveglie-connettori): lo stato dell'infrastruttura (sync periodico,
// mcp:save, mcp:replace-secret) NON sveglia i bot (0 job user-message).
// Aggiorna connectors.state per la UI, emette { type: 'connectors' } e il bot
// abilitato riceve UNA riga di contesto al suo prossimo turno (senza bolla in
// chat, tramite meta.mcpStateNotes → history.ts come readingPage G2/G6).
// I percorsi della card (aggiunta dalla card di un bot e offer_enable_plugin)
// restano identici: lì il bot sta aspettando e il turno parte.
import { describe, expect, it, beforeAll, afterAll, beforeEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../test-tmp'
import type { TranscriptEntry } from '../../shared/types'
import type { McpServerConfig } from '../../main/mcp'
import type { McpStateTestResult } from '../mcp-state-sync'

const { setDataDir, dataDir, getSetting, setSetting, createAgent, appendEntry, db } = await import('../../main/store/db')
const {
  syncMcpServerStates,
  NOTIFIED_STATE_SETTING,
  SERVER_SEEN_BY_AGENT_SETTING,
  FAIL_STREAKS_SETTING,
  consumeMcpServerStateNotes
} = await import('../mcp-state-sync')
const { notifyMcpServerState, resolveEnablePluginCard, syncDaemonMcpServerStates } = await import('../api/notify')
const { buildApiMethods } = await import('../api')
const { buildMessages } = await import('../../main/agent/history')
const mcpMod = await import('../../main/mcp')

let root: string
beforeAll(() => {
  root = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-sveglie-sc1-'))
  setDataDir(root)
  dataDir()
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

beforeEach(() => {
  db().prepare('DELETE FROM jobs').run()
  setSetting(NOTIFIED_STATE_SETTING, {})
  setSetting(SERVER_SEEN_BY_AGENT_SETTING, {})
  setSetting(FAIL_STREAKS_SETTING, {})
  setSetting('connectors.state', {})
  mcpMod.saveServers([])
})

const userMessageJobs = (): Array<{ agent_id: string; payload_json: string }> =>
  db().prepare("SELECT agent_id, payload_json FROM jobs WHERE kind = 'user-message'").all() as Array<{ agent_id: string; payload_json: string }>

describe('SC1: eventi di infrastruttura → 0 job, UI aggiornata, riga al turno dopo', () => {
  it('syncMcpServerStates: ok → fail → fail → ok: 0 job, stato UI aggiornato, 1 solo fail dopo il 2° giro', async () => {
    createAgent('Bot A')
    createAgent('Bot B')
    const srv: McpServerConfig = { id: 'srv-sync', name: 'orion-moon', toolSlug: 'orion_moon', transport: 'http', url: 'https://orion.example/mcp', enabled: true, enabledFor: ['*'] }
    mcpMod.saveServers([srv])
    const events: Array<{ type: string }> = []
    let pokes = 0
    const emit = (e: { type: string }) => { events.push(e) }
    const worker = { poke: () => { pokes++ } } as never
    let outcome: McpStateTestResult = {
      ok: true,
      tools: ['mcp__orion_moon__a', 'mcp__orion_moon__b']
    }
    const deps = {
      listServers: () => mcpMod.listServers(),
      testServer: async () => outcome,
      notify: (cfg: McpServerConfig, test: McpStateTestResult, e: unknown, w: unknown) =>
        notifyMcpServerState(cfg, test, e as typeof emit, w as typeof worker),
      getNotified: () => getSetting<Record<string, 'ok' | 'fail'>>(NOTIFIED_STATE_SETTING, {}),
      setNotified: (s: Record<string, 'ok' | 'fail'>) => setSetting(NOTIFIED_STATE_SETTING, s),
      getFailStreaks: () => getSetting<Record<string, number>>(FAIL_STREAKS_SETTING, {}),
      setFailStreaks: (s: Record<string, number>) => setSetting(FAIL_STREAKS_SETTING, s)
    }

    // giro 1: ok
    const r1 = await syncMcpServerStates(deps, emit, worker)
    expect(r1).toEqual({ checked: 1, notes: 1 })
    expect(getSetting<Record<string, { status?: string }>>('connectors.state', {})['srv-sync']?.status).toBe('connected')

    // giro 2: 1° fail → nessuna transizione
    outcome = { ok: false, error: 'fetch failed', category: 'unreachable' }
    const r2 = await syncMcpServerStates(deps, emit, worker)
    expect(r2).toEqual({ checked: 1, notes: 0 })
    expect(getSetting<Record<string, string>>(NOTIFIED_STATE_SETTING, {})['srv-sync']).toBe('ok')
    expect(getSetting<Record<string, { status?: string }>>('connectors.state', {})['srv-sync']?.status).toBe('connected')

    // giro 3: 2° fail consecutivo → fail registrato e connectors.state = error
    const r3 = await syncMcpServerStates(deps, emit, worker)
    expect(r3).toEqual({ checked: 1, notes: 1 })
    expect(getSetting<Record<string, string>>(NOTIFIED_STATE_SETTING, {})['srv-sync']).toBe('fail')
    expect(getSetting<Record<string, { status?: string; category?: string }>>('connectors.state', {})['srv-sync']).toMatchObject({
      status: 'error',
      category: 'unreachable'
    })

    // giro 4: ritorno a ok → vale subito
    outcome = { ok: true, tools: ['mcp__orion_moon__a', 'mcp__orion_moon__b', 'mcp__orion_moon__c'] }
    const r4 = await syncMcpServerStates(deps, emit, worker)
    expect(r4).toEqual({ checked: 1, notes: 1 })
    expect(getSetting<Record<string, string>>(NOTIFIED_STATE_SETTING, {})['srv-sync']).toBe('ok')
    expect(getSetting<Record<string, { status?: string; toolsCount?: number }>>('connectors.state', {})['srv-sync']).toMatchObject({
      status: 'connected',
      toolsCount: 3
    })

    // 0 job accodati, 0 poke, eventi { type: 'connectors' } emessi ai 3 cambi
    expect(userMessageJobs()).toHaveLength(0)
    expect(pokes).toBe(0)
    expect(events.filter((e) => e.type === 'connectors')).toHaveLength(3)
  })

  it('mcp:save di un server con 13 bot abilitati: 0 job accodati', async () => {
    for (let i = 0; i < 13; i++) createAgent(`Bot ${i}`)
    const events: Array<{ type: string }> = []
    let pokes = 0
    const methods = buildApiMethods(
      (e) => events.push(e as { type: string }),
      { poke: () => { pokes++ } } as never
    )
    const fakeScript = join(process.cwd(), 'scripts', 'fake-plugin-mcp.mjs')
    await methods['mcp:save']!([
      {
        id: 'srv-13',
        name: 'orion-moon',
        toolSlug: 'orion',
        transport: 'stdio',
        command: process.execPath,
        args: [fakeScript],
        enabled: true,
        enabledFor: ['*']
      }
    ])
    // aspetta che il test automatico di mcp:save completi
    for (let i = 0; i < 40; i++) {
      if (getSetting<Record<string, string>>(NOTIFIED_STATE_SETTING, {})['srv-13'] === 'ok') break
      await new Promise((r) => setTimeout(r, 50))
    }
    expect(userMessageJobs()).toHaveLength(0)
    expect(pokes).toBe(0)
    expect(getSetting<Record<string, string>>(NOTIFIED_STATE_SETTING, {})['srv-13']).toBe('ok')
    expect(events.some((e) => e.type === 'connectors')).toBe(true)
  })

  it('al turno dopo: il bot abilitato riceve UNA riga con lo stato più recente (e basta); il turno ancora dopo no; il bot non abilitato no', async () => {
    const enabledBot = createAgent('Abilitato')
    const otherBot = createAgent('Non abilitato')
    const srv: McpServerConfig = {
      id: 'srv-ctx',
      name: 'orion-moon',
      toolSlug: 'orion-moon',
      transport: 'http',
      url: 'https://orion.example/mcp',
      enabled: true,
      enabledFor: [enabledBot.id]
    }
    mcpMod.saveServers([srv])

    // il server va giù e poi su PRIMA del turno: il bot deve vedere SOLO l'ultimo stato (ok), una volta
    await notifyMcpServerState(srv, { ok: false, error: 'boom', category: 'unreachable' }, () => undefined, { poke: () => undefined } as never)
    await notifyMcpServerState(srv, { ok: true, tools: Array.from({ length: 15 }, (_, i) => `mcp__orion-moon__t${i}`) }, () => undefined, { poke: () => undefined } as never)

    // turno 1 del bot abilitato
    const lines1 = consumeMcpServerStateNotes(enabledBot.id, mcpMod.listServers(), mcpMod.serverToolsPrefix)
    expect(lines1).toEqual([
      'Server MCP "orion-moon" connected: 15 tools available (mcp__orion-moon__* — find them with find_tools({query: "orion-moon"})).'
    ])

    // entra nella cronologia del modello tramite meta.mcpStateNotes, senza bolla in chat
    const entries: TranscriptEntry[] = [
      { id: 1, agentId: enabledBot.id, kind: 'message', role: 'user', content: 'ciao', meta: { mcpStateNotes: lines1 }, createdAt: 1000 }
    ]
    const msgs = buildMessages('SYS', entries)
    expect(msgs[1]!.content).toContain(lines1[0]!)
    expect(msgs[1]!.content).toContain('ciao')
    expect(entries[0]!.content).toBe('ciao')

    // turno 2 del bot abilitato: non riceve più la riga
    const lines2 = consumeMcpServerStateNotes(enabledBot.id, mcpMod.listServers(), mcpMod.serverToolsPrefix)
    expect(lines2).toEqual([])

    // bot NON abilitato per quel server: nessuna riga
    const linesOther = consumeMcpServerStateNotes(otherBot.id, mcpMod.listServers(), mcpMod.serverToolsPrefix)
    expect(linesOther).toEqual([])

    // meta.mcpStateNotes malformato non rompe la storia (come readingPage G2/G6)
    const malformed: TranscriptEntry[] = [
      { id: 2, agentId: enabledBot.id, kind: 'message', role: 'user', content: 'ciao', meta: { mcpStateNotes: [123, '', null] }, createdAt: 2000 }
    ]
    const msgsMal = buildMessages('SYS', malformed)
    expect(msgsMal[1]!.content).not.toContain('123')
    expect(msgsMal[1]!.content).toContain('ciao')
  })

  it('percorsi della card intatti: «Attiva» su offer_enable_plugin accoda il turno di ripresa (PLUGIN_ENABLED_RESUME) per QUEL bot', async () => {
    const bot = createAgent('Bot card')
    const other = createAgent('Altro bot')
    const srv: McpServerConfig = {
      id: 'srv-card-enable',
      name: 'orion-moon',
      transport: 'stdio',
      command: process.execPath,
      args: ['-e', 'process.exit(0)'],
      enabled: false,
      disabledReason: 'user',
      enabledFor: ['*']
    }
    // usiamo il finto server MCP della suite plugin per far riuscire testServer
    const fakeScript = join(process.cwd(), 'scripts', 'fake-plugin-mcp.mjs')
    mcpMod.saveServers([{ ...srv, args: [fakeScript] }])

    const card = appendEntry({
      agentId: bot.id,
      kind: 'send-message',
      role: 'assistant',
      content: 'Attivo orion-moon?',
      meta: { message: { type: 'enable-plugin', pluginId: srv.id, name: srv.name, reason: 'serve' } }
    })
    let pokes = 0
    const res = await resolveEnablePluginCard(bot.id, card.id, 'enable', () => undefined, { poke: () => { pokes++ } } as never)
    expect(res.status).toBe('activated')
    expect(pokes).toBe(1)
    const jobs = userMessageJobs()
    expect(jobs).toHaveLength(1)
    expect(jobs[0]!.agent_id).toBe(bot.id)
    expect(jobs.some((j) => j.agent_id === other.id)).toBe(false)
    const payload = JSON.parse(jobs[0]!.payload_json) as { initiator?: string; text: string }
    expect(payload.initiator).toBe('PLUGIN_ENABLED_RESUME')
    // il bot che ha già avuto la ripresa NON riceve una nota duplicata al turno successivo
    expect(consumeMcpServerStateNotes(bot.id, mcpMod.listServers(), mcpMod.serverToolsPrefix)).toEqual([])
    // l'altro bot abilitato sì, al suo prossimo turno
    const otherLines = consumeMcpServerStateNotes(other.id, mcpMod.listServers(), mcpMod.serverToolsPrefix)
    expect(otherLines).toHaveLength(1)
    expect(otherLines[0]).toContain('Server MCP "orion-moon" connected')
  })

  it('percorsi della card intatti: aggiunta dalla card di un bot (connectors:resolve-mcp-server) accoda 1 job per QUEL bot', async () => {
    const bot = createAgent('Bot proposta')
    const other = createAgent('Bot spettatore')
    const card = appendEntry({
      agentId: bot.id,
      kind: 'send-message',
      role: 'assistant',
      content: 'Aggiungi server MCP',
      meta: {
        message: { type: 'mcp-server', id: 'url:http://127.0.0.1:1/nope', name: 'Test Card' }
      }
    })
    let pokes = 0
    const methods = buildApiMethods(() => undefined, { poke: () => { pokes++ } } as never)
    await (methods['connectors:resolve-mcp-server']!([bot.id, card.id, 'add']) as Promise<unknown>).catch(() => undefined)
    const jobs = userMessageJobs()
    expect(jobs.filter((j) => j.agent_id === bot.id)).toHaveLength(1)
    expect(jobs.filter((j) => j.agent_id === other.id)).toHaveLength(0)
    expect(pokes).toBeGreaterThanOrEqual(1)
  })
})

const closedLoopbackPort = async (): Promise<number> =>
  new Promise((resolve, reject) => {
    const srv = createServer()
    srv.once('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      srv.close((err) => (err ? reject(err) : resolve(port)))
    })
  })

describe('SC4: syncDaemonMcpServerStates tiene i dati freschi su ok e ripristina solo su fail', () => {
  it('ok → ok con toolsCount cambiato (3 → 5) aggiorna connectors.state.toolsCount a 5 e pulisce un vecchio error, con 0 job e 0 cambi in mcp.serverNotifiedState', async () => {
    createAgent('Bot SC4')
    const fakeScript = join(process.cwd(), 'scripts', 'fake-plugin-mcp.mjs')
    const srv: McpServerConfig = {
      id: 'srv-sc4-ok',
      name: 'plugin-demo',
      toolSlug: 'plugin_demo',
      transport: 'stdio',
      command: process.execPath,
      args: [fakeScript],
      enabled: true,
      enabledFor: ['*']
    }
    mcpMod.saveServers([srv])
    setSetting(NOTIFIED_STATE_SETTING, { 'srv-sc4-ok': 'ok' })
    setSetting('connectors.state', { 'srv-sc4-ok': { status: 'connected', toolsCount: 3 } })

    const events: Array<{ type: string }> = []
    let pokes = 0
    const emit = (e: { type: string }) => { events.push(e) }
    const worker = { poke: () => { pokes++ } } as never

    try {
      const r1 = await syncDaemonMcpServerStates(emit as never, worker)
      expect(r1).toEqual({ checked: 1, notes: 0 })
      expect(getSetting<Record<string, { status?: string; toolsCount?: number; error?: string; category?: string }>>('connectors.state', {})['srv-sc4-ok']).toEqual({
        status: 'connected',
        toolsCount: 5
      })
      expect(getSetting<Record<string, string>>(NOTIFIED_STATE_SETTING, {})).toEqual({ 'srv-sc4-ok': 'ok' })
      expect(userMessageJobs()).toHaveLength(0)
      expect(pokes).toBe(0)
      expect(events.some((e) => e.type === 'connectors')).toBe(true)

      // anche un vecchio error residuo su un server ok → ok viene ripulito
      setSetting('connectors.state', {
        'srv-sc4-ok': { status: 'error', error: 'vecchio errore', category: 'unreachable', toolsCount: 3 }
      })
      const r2 = await syncDaemonMcpServerStates(emit as never, worker)
      expect(r2).toEqual({ checked: 1, notes: 0 })
      expect(getSetting<Record<string, { status?: string; toolsCount?: number; error?: string; category?: string }>>('connectors.state', {})['srv-sc4-ok']).toEqual({
        status: 'connected',
        toolsCount: 5
      })
      expect(getSetting<Record<string, string>>(NOTIFIED_STATE_SETTING, {})).toEqual({ 'srv-sc4-ok': 'ok' })
      expect(userMessageJobs()).toHaveLength(0)
      expect(pokes).toBe(0)
    } finally {
      mcpMod.disconnectServer('srv-sc4-ok')
    }
  })

  it('1° fail dopo ok lascia connectors.state com\'era (2° fail consecutivo lo porta a error)', async () => {
    const srv: McpServerConfig = {
      id: 'srv-sc4-fail',
      name: 'rotto-sc4',
      transport: 'stdio',
      command: '/non/esiste/sc4-prog',
      args: [],
      enabled: true,
      enabledFor: ['*']
    }
    mcpMod.saveServers([srv])
    setSetting(NOTIFIED_STATE_SETTING, { 'srv-sc4-fail': 'ok' })
    setSetting('connectors.state', { 'srv-sc4-fail': { status: 'connected', toolsCount: 3 } })

    const events: Array<{ type: string }> = []
    let pokes = 0
    const emit = (e: { type: string }) => { events.push(e) }
    const worker = { poke: () => { pokes++ } } as never

    // 1° fail: connectors.state non si sporca
    const r1 = await syncDaemonMcpServerStates(emit as never, worker)
    expect(r1).toEqual({ checked: 1, notes: 0 })
    expect(getSetting<Record<string, { status?: string; toolsCount?: number; error?: string }>>('connectors.state', {})['srv-sc4-fail']).toEqual({
      status: 'connected',
      toolsCount: 3
    })
    expect(getSetting<Record<string, string>>(NOTIFIED_STATE_SETTING, {})['srv-sc4-fail']).toBe('ok')
    expect(getSetting<Record<string, number>>(FAIL_STREAKS_SETTING, {})['srv-sc4-fail']).toBe(1)
    expect(userMessageJobs()).toHaveLength(0)
    expect(pokes).toBe(0)

    // 2° fail consecutivo: ora il cambio è confermato e connectors.state passa a error
    const r2 = await syncDaemonMcpServerStates(emit as never, worker)
    expect(r2).toEqual({ checked: 1, notes: 1 })
    expect(getSetting<Record<string, { status?: string; category?: string }>>('connectors.state', {})['srv-sc4-fail']).toMatchObject({
      status: 'error',
      category: 'command-not-found'
    })
    expect(getSetting<Record<string, string>>(NOTIFIED_STATE_SETTING, {})['srv-sc4-fail']).toBe('fail')
    expect(userMessageJobs()).toHaveLength(0)
    expect(pokes).toBe(0)
  })

  it('giro «rete giù» (>= 2 remoti unreachable) lascia connectors.state com\'era', async () => {
    const port = await closedLoopbackPort()
    const srv1: McpServerConfig = {
      id: 'srv-sc4-net1',
      name: 'remoto-1',
      transport: 'http',
      url: `http://127.0.0.1:${port}/mcp`,
      enabled: true,
      enabledFor: ['*']
    }
    const srv2: McpServerConfig = {
      id: 'srv-sc4-net2',
      name: 'remoto-2',
      transport: 'http',
      url: `http://127.0.0.1:${port}/mcp`,
      enabled: true,
      enabledFor: ['*']
    }
    mcpMod.saveServers([srv1, srv2])
    setSetting(NOTIFIED_STATE_SETTING, { 'srv-sc4-net1': 'ok', 'srv-sc4-net2': 'ok' })
    setSetting('connectors.state', {
      'srv-sc4-net1': { status: 'connected', toolsCount: 4 },
      'srv-sc4-net2': { status: 'connected', toolsCount: 7 }
    })

    let pokes = 0
    const r = await syncDaemonMcpServerStates((() => undefined) as never, { poke: () => { pokes++ } } as never)
    expect(r).toEqual({ checked: 2, notes: 0 })
    expect(getSetting<Record<string, { status?: string; toolsCount?: number }>>('connectors.state', {})['srv-sc4-net1']).toEqual({
      status: 'connected',
      toolsCount: 4
    })
    expect(getSetting<Record<string, { status?: string; toolsCount?: number }>>('connectors.state', {})['srv-sc4-net2']).toEqual({
      status: 'connected',
      toolsCount: 7
    })
    expect(getSetting<Record<string, string>>(NOTIFIED_STATE_SETTING, {})).toEqual({
      'srv-sc4-net1': 'ok',
      'srv-sc4-net2': 'ok'
    })
    expect(getSetting<Record<string, number>>(FAIL_STREAKS_SETTING, {})).toEqual({})
    expect(userMessageJobs()).toHaveLength(0)
    expect(pokes).toBe(0)
  })
})
