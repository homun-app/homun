// U5 / SC1 (fase sveglie-connettori): dopo import/aggiunta/modifica o sync
// periodico, notifyMcpServerState NON accoda più job user-message (0 sveglie).
// Aggiorna connectors.state + mcp.serverNotifiedState ed emette { type: 'connectors' };
// i BOT ABILITATI ricevono la riga di contesto al loro prossimo turno tramite
// consumeMcpServerStateNotes (una volta sola, senza bolla in chat).
import { describe, expect, it, beforeAll, afterAll, beforeEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../test-tmp'

const { setDataDir, dataDir, createAgent, getSetting, setSetting, db } = await import('../../main/store/db')
const { notifyMcpServerState } = await import('../api')
const {
  consumeMcpServerStateNotes,
  NOTIFIED_STATE_SETTING,
  SERVER_SEEN_BY_AGENT_SETTING
} = await import('../mcp-state-sync')
const mcpMod = await import('../../main/mcp')

let root: string
beforeAll(() => {
  root = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-mcpnote-test-'))
  setDataDir(root)
  dataDir()
})
afterAll(() => rmSync(root, { recursive: true, force: true }))
beforeEach(() => {
  db().prepare('DELETE FROM jobs').run()
  setSetting(NOTIFIED_STATE_SETTING, {})
  setSetting(SERVER_SEEN_BY_AGENT_SETTING, {})
  setSetting('connectors.state', {})
  mcpMod.saveServers([])
})

/** i job user-message accodati (le note di sistema). */
const userMessageJobs = (): Array<{ agent_id: string; payload_json: string }> =>
  db().prepare("SELECT agent_id, payload_json FROM jobs WHERE kind = 'user-message'").all() as Array<{ agent_id: string; payload_json: string }>

describe('U5 / SC1: notifyMcpServerState — 0 sveglie, riga di contesto ai bot abilitati al turno dopo', () => {
  it('server collegato: 0 job accodati, stato UI aggiornato, i bot con enabledFor ["*"] ricevono la riga con il NUMERO di strumenti al turno dopo', async () => {
    const a = createAgent('Competitoor')
    const srv = { id: 'srv-orion', name: 'orion-moon', toolSlug: 'orion_moon', transport: 'http' as const, url: 'https://orion.example/mcp', enabled: true, enabledFor: ['*'] }
    mcpMod.saveServers([srv])
    let pokes = 0
    const events: Array<{ type: string }> = []
    await notifyMcpServerState(
      srv,
      { ok: true, tools: ['mcp__orion_moon__a', 'mcp__orion_moon__b', 'mcp__orion_moon__c', 'mcp__orion_moon__d', 'mcp__orion_moon__e', 'mcp__orion_moon__f', 'mcp__orion_moon__g', 'mcp__orion_moon__h', 'mcp__orion_moon__i', 'mcp__orion_moon__j', 'mcp__orion_moon__k', 'mcp__orion_moon__l'] },
      (e) => events.push(e as { type: string }),
      { poke: () => pokes++ } as never
    )
    expect(userMessageJobs()).toHaveLength(0)
    expect(pokes).toBe(0)
    expect(events.some((e) => e.type === 'connectors')).toBe(true)
    expect(getSetting<Record<string, { status?: string; toolsCount?: number }>>('connectors.state', {})['srv-orion']).toMatchObject({ status: 'connected', toolsCount: 12 })

    const lines = consumeMcpServerStateNotes(a.id, mcpMod.listServers(), mcpMod.serverToolsPrefix)
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatch(/^Server MCP "orion-moon" connected/)
    expect(lines[0]).toContain('12 tools')
    expect(lines[0]).toContain('mcp__orion_moon__')
    expect(lines[0]).toContain('find_tools')
  })

  it('server che NON parte: 0 job accodati, la riga al turno dopo dice «does not start» con la sola categoria X2 e connectors.state porta l\'errore per la UI', async () => {
    const a = createAgent('Bot della posta')
    const srv = { id: 'srv-mm', name: 'mattermost', transport: 'stdio' as const, command: 'npx', enabled: true, enabledFor: [a.id] }
    mcpMod.saveServers([srv])
    await notifyMcpServerState(
      srv,
      { ok: false, error: 'comando "npx" non trovato: usa il percorso completo', category: 'command-not-found' },
      () => undefined,
      { poke: () => undefined } as never
    )
    expect(userMessageJobs()).toHaveLength(0)
    expect(getSetting<Record<string, { status?: string; error?: string; category?: string }>>('connectors.state', {})['srv-mm']).toMatchObject({
      status: 'error',
      error: 'comando "npx" non trovato: usa il percorso completo',
      category: 'command-not-found'
    })
    const lines = consumeMcpServerStateNotes(a.id, mcpMod.listServers(), mcpMod.serverToolsPrefix)
    expect(lines).toEqual(['Server MCP "mattermost" does not start: command not found.'])
    expect(lines[0]).not.toContain('usa il percorso completo')
  })

  it('SOLO i bot per cui il server è abilitato (enabledFor), non tutti', async () => {
    const a1 = createAgent('Abilitato')
    const a2 = createAgent('Non abilitato')
    const srv = { id: 'srv-priv', name: 'privato', transport: 'stdio' as const, command: 'x', enabled: true, enabledFor: [a1.id] }
    mcpMod.saveServers([srv])
    await notifyMcpServerState(
      srv,
      { ok: true, tools: ['mcp__privato__x'] },
      () => undefined,
      { poke: () => undefined } as never
    )
    expect(userMessageJobs()).toHaveLength(0)
    expect(consumeMcpServerStateNotes(a1.id, mcpMod.listServers(), mcpMod.serverToolsPrefix)).toHaveLength(1)
    expect(consumeMcpServerStateNotes(a2.id, mcpMod.listServers(), mcpMod.serverToolsPrefix)).toHaveLength(0)
  })

  it('la riga arriva UNA volta sola al turno successivo e non si ripete al turno ancora dopo', async () => {
    const a = createAgent('Bot unico')
    const srv = { id: 'srv-uno', name: 'uno', transport: 'stdio' as const, command: 'x', enabled: true, enabledFor: ['*'] }
    mcpMod.saveServers([srv])
    await notifyMcpServerState(srv, { ok: true, tools: ['t1'] }, () => undefined, { poke: () => undefined } as never)
    expect(userMessageJobs()).toHaveLength(0)
    expect(consumeMcpServerStateNotes(a.id, mcpMod.listServers(), mcpMod.serverToolsPrefix)).toHaveLength(1)
    expect(consumeMcpServerStateNotes(a.id, mcpMod.listServers(), mcpMod.serverToolsPrefix)).toHaveLength(0)
  })
})
