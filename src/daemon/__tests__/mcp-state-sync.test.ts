// V3 (fase stato-vivo): la nota U5 arriva anche quando un server ESISTENTE
// diventa funzionante (o si rompe). Il daemon ricorda in settings, senza
// tabelle nuove, l'ULTIMO STATO NOTIFICATO di ogni server ('ok' / 'fail'):
// all'avvio e a ogni test periodico, se lo stato cambia — mai notificato,
// si ripara, si rompe — parte la nota ai bot abilitati, UNA volta sola per
// cambio. È il caso dei server importati con la beta.15, prima di U5: la
// nota partiva solo su import/aggiunta/modifica, mai quando un server già
// presente diventava funzionante (per esempio dopo un aggiornamento).
import { describe, expect, it, beforeAll, afterAll } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../test-tmp'

const { setDataDir, dataDir, getSetting, createAgent, db } = await import('../../main/store/db')
const {
  syncMcpServerStates,
  NOTIFIED_STATE_SETTING,
  isRemoteMcpServer,
  isNetworkErrorCategory,
  isNetworkOutageRound,
  nextMcpServerState
} = await import('../mcp-state-sync')
const { notifyMcpServerState } = await import('../api')

let root: string
beforeAll(() => {
  root = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-mcpstatesync-test-'))
  setDataDir(root)
  dataDir()
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

/** Le dipendenze iniettate: server, esiti dei test e stato notificato finti. */
const mk = (
  servers: Array<{ id: string; transport?: 'stdio' | 'http'; enabled?: boolean; needsAuth?: boolean }>,
  tests: Record<string, { ok: boolean; tools?: string[]; error?: string; category?: 'unreachable' | 'startup-error' | 'command-not-found' | 'access-denied' | 'invalid-response' | 'unknown-error' }>,
  store: Record<string, 'ok' | 'fail'>,
  notifyImpl?: () => Promise<void>,
  streaks: Record<string, number> = {}
) => {
  const notes: Array<{ cfg: { id: string }; test: { ok: boolean } }> = []
  const tested: string[] = []
  return {
    notes,
    tested,
    streaks,
    deps: {
      listServers: () => servers.map((s) => ({
        id: s.id,
        name: s.id,
        transport: s.transport ?? ('stdio' as const),
        ...(s.transport === 'http' ? { url: `https://${s.id}.example/mcp` } : { command: 'x' }),
        enabled: s.enabled ?? true,
        ...(s.needsAuth ? { needsAuth: { kind: 'key' as const, keys: ['K'] } } : {})
      })),
      testServer: async (id: string) => {
        tested.push(id)
        return tests[id] ?? { ok: false, error: 'manca' }
      },
      notify: async (cfg: { id: string }, test: { ok: boolean }) => {
        if (notifyImpl) await notifyImpl()
        notes.push({ cfg, test })
      },
      getNotified: () => store,
      setNotified: (m: Record<string, 'ok' | 'fail'>) => {
        for (const k of Object.keys(store)) delete store[k]
        for (const k of Object.keys(m)) store[k] = m[k]!
      },
      getFailStreaks: () => streaks,
      setFailStreaks: (m: Record<string, number>) => {
        for (const k of Object.keys(streaks)) delete streaks[k]
        for (const k of Object.keys(m)) streaks[k] = m[k]!
      }
    }
  }
}

describe('V3: syncMcpServerStates — la nota quando un server ESISTENTE cambia stato', () => {
  it('server importato senza notifica, poi il daemon parte e il server FUNZIONA → una nota; lo stato si ricorda', async () => {
    const store: Record<string, 'ok' | 'fail'> = {}
    const tests: Record<string, { ok: boolean; tools?: string[] }> = { 'srv-orion': { ok: true, tools: ['a', 'b'] } }
    const h = mk([{ id: 'srv-orion' }], tests, store)
    const r = await syncMcpServerStates(h.deps, undefined, undefined)
    expect(r).toEqual({ checked: 1, notes: 1 })
    expect(h.notes).toHaveLength(1)
    expect(h.notes[0]!.cfg.id).toBe('srv-orion')
    expect(store['srv-orion']).toBe('ok')
  })

  it('riavvio SENZA cambi → NESSUNA nuova nota', async () => {
    const store: Record<string, 'ok' | 'fail'> = {}
    const tests: Record<string, { ok: boolean; tools?: string[] }> = { 'srv-orion': { ok: true, tools: ['a'] } }
    const h = mk([{ id: 'srv-orion' }], tests, store)
    await syncMcpServerStates(h.deps, undefined, undefined)
    const r2 = await syncMcpServerStates(h.deps, undefined, undefined)
    expect(r2.notes).toBe(0)
    expect(h.notes).toHaveLength(1)
  })

  it('server che SI ROMPE (SC2): fail solo dopo DUE giri consecutivi, ok torna subito, nessuna raffica', async () => {
    const store: Record<string, 'ok' | 'fail'> = {}
    const tests: Record<string, { ok: boolean; tools?: string[]; error?: string; category?: 'unreachable' | 'startup-error' | 'command-not-found' | 'unknown-error' }> = { 'srv-mm': { ok: true, tools: ['a'] } }
    const h = mk([{ id: 'srv-mm' }], tests, store)
    await syncMcpServerStates(h.deps, undefined, undefined)
    expect(store['srv-mm']).toBe('ok')
    tests['srv-mm'] = { ok: false, error: 'boom', category: 'unreachable' }
    // primo fail: nessuna transizione
    const r2 = await syncMcpServerStates(h.deps, undefined, undefined)
    expect(r2.notes).toBe(0)
    expect(store['srv-mm']).toBe('ok')
    // secondo fail consecutivo: transizione a fail, una volta sola
    const r3 = await syncMcpServerStates(h.deps, undefined, undefined)
    expect(r3.notes).toBe(1)
    expect(h.notes[1]!.test.ok).toBe(false)
    expect(store['srv-mm']).toBe('fail')
    // terzo fail consecutivo: nessuna raffica
    const r4 = await syncMcpServerStates(h.deps, undefined, undefined)
    expect(r4.notes).toBe(0)
    expect(h.notes).toHaveLength(2)
    // ritorno a ok: vale subito
    tests['srv-mm'] = { ok: true, tools: ['a'] }
    const r5 = await syncMcpServerStates(h.deps, undefined, undefined)
    expect(r5.notes).toBe(1)
    expect(store['srv-mm']).toBe('ok')
    expect(h.notes).toHaveLength(3)
  })

  it('SC2: un fail isolato fra due ok non cambia stato', async () => {
    const store: Record<string, 'ok' | 'fail'> = {}
    const tests: Record<string, { ok: boolean; tools?: string[]; error?: string; category?: 'unreachable' | 'startup-error' }> = { 'srv-a': { ok: true, tools: ['t1'] } }
    const h = mk([{ id: 'srv-a', transport: 'http' }], tests, store)
    await syncMcpServerStates(h.deps, undefined, undefined)
    expect(store['srv-a']).toBe('ok')
    tests['srv-a'] = { ok: false, error: 'timeout', category: 'unreachable' }
    const rFail = await syncMcpServerStates(h.deps, undefined, undefined)
    expect(rFail.notes).toBe(0)
    expect(store['srv-a']).toBe('ok')
    tests['srv-a'] = { ok: true, tools: ['t1'] }
    const rBack = await syncMcpServerStates(h.deps, undefined, undefined)
    expect(rBack.notes).toBe(0)
    expect(store['srv-a']).toBe('ok')
    expect(h.streaks['srv-a']).toBeUndefined()
    // e un altro fail isolato dopo ok riparte da 1 (non cambia stato)
    tests['srv-a'] = { ok: false, error: 'timeout', category: 'unreachable' }
    const rFail2 = await syncMcpServerStates(h.deps, undefined, undefined)
    expect(rFail2.notes).toBe(0)
    expect(store['srv-a']).toBe('ok')
  })

  it('SC2 (rete giù): tutti i remoti (>= 2) in errore di rete nello stesso giro → nessun cambio di stato né streak', async () => {
    const store: Record<string, 'ok' | 'fail'> = { 'srv-r1': 'ok', 'srv-r2': 'ok', 'srv-local': 'ok' }
    const tests = {
      'srv-r1': { ok: false, error: 'fetch failed', category: 'unreachable' as const },
      'srv-r2': { ok: false, error: 'ENOTFOUND', category: 'unreachable' as const },
      'srv-local': { ok: true, tools: ['t1'] }
    }
    const h = mk(
      [{ id: 'srv-r1', transport: 'http' }, { id: 'srv-r2', transport: 'http' }, { id: 'srv-local', transport: 'stdio' }],
      tests,
      store
    )
    // anche su due giri consecutivi di rete giù nessuno stato cambia
    const r1 = await syncMcpServerStates(h.deps, undefined, undefined)
    const r2 = await syncMcpServerStates(h.deps, undefined, undefined)
    expect(r1.notes).toBe(0)
    expect(r2.notes).toBe(0)
    expect(store).toEqual({ 'srv-r1': 'ok', 'srv-r2': 'ok', 'srv-local': 'ok' })
    expect(h.streaks).toEqual({})
  })

  it('SC2: con UN SOLO server remoto in errore di rete vale la regola dei due giri', async () => {
    const store: Record<string, 'ok' | 'fail'> = { 'srv-solo': 'ok', 'srv-local': 'ok' }
    const tests = {
      'srv-solo': { ok: false, error: 'fetch failed', category: 'unreachable' as const },
      'srv-local': { ok: true, tools: ['t1'] }
    }
    const h = mk([{ id: 'srv-solo', transport: 'http' }, { id: 'srv-local', transport: 'stdio' }], tests, store)
    const r1 = await syncMcpServerStates(h.deps, undefined, undefined)
    expect(r1.notes).toBe(0)
    expect(store['srv-solo']).toBe('ok')
    const r2 = await syncMcpServerStates(h.deps, undefined, undefined)
    expect(r2.notes).toBe(1)
    expect(store['srv-solo']).toBe('fail')
  })

  it('SC2: funzioni pure isRemoteMcpServer, isNetworkErrorCategory, isNetworkOutageRound, nextMcpServerState', () => {
    expect(isRemoteMcpServer({ transport: 'stdio' })).toBe(false)
    expect(isRemoteMcpServer({ transport: 'http' })).toBe(true)
    expect(isNetworkErrorCategory('unreachable')).toBe(true)
    expect(isNetworkErrorCategory('access-denied')).toBe(false)
    expect(isNetworkErrorCategory('startup-error')).toBe(false)
    expect(isNetworkErrorCategory(undefined)).toBe(false)

    // 2 remoti tutti unreachable → rete giù
    expect(isNetworkOutageRound([
      { cfg: { transport: 'http' }, test: { ok: false, category: 'unreachable' } },
      { cfg: { transport: 'http' }, test: { ok: false, category: 'unreachable' } }
    ])).toBe(true)
    // 1 solo remoto → mai rete giù (vale la regola dei due giri)
    expect(isNetworkOutageRound([
      { cfg: { transport: 'http' }, test: { ok: false, category: 'unreachable' } }
    ])).toBe(false)
    // 1 unreachable + 1 access-denied → NON rete giù
    expect(isNetworkOutageRound([
      { cfg: { transport: 'http' }, test: { ok: false, category: 'unreachable' } },
      { cfg: { transport: 'http' }, test: { ok: false, category: 'access-denied' } }
    ])).toBe(false)
    // 1 unreachable + 1 ok → NON rete giù
    expect(isNetworkOutageRound([
      { cfg: { transport: 'http' }, test: { ok: false, category: 'unreachable' } },
      { cfg: { transport: 'http' }, test: { ok: true, tools: [] } }
    ])).toBe(false)
    // solo stdio → NON rete giù
    expect(isNetworkOutageRound([
      { cfg: { transport: 'stdio' }, test: { ok: false, category: 'unreachable' } },
      { cfg: { transport: 'stdio' }, test: { ok: false, category: 'unreachable' } }
    ])).toBe(false)

    // nextMcpServerState: altalena
    expect(nextMcpServerState('ok', 0, false)).toEqual({ nextState: 'ok', nextFailStreak: 1, changed: false })
    expect(nextMcpServerState('ok', 1, false)).toEqual({ nextState: 'fail', nextFailStreak: 2, changed: true })
    expect(nextMcpServerState('fail', 2, false)).toEqual({ nextState: 'fail', nextFailStreak: 3, changed: false })
    expect(nextMcpServerState('fail', 2, true)).toEqual({ nextState: 'ok', nextFailStreak: 0, changed: true })
    expect(nextMcpServerState('ok', 1, true)).toEqual({ nextState: 'ok', nextFailStreak: 0, changed: false })
    expect(nextMcpServerState(undefined, 0, true)).toEqual({ nextState: 'ok', nextFailStreak: 0, changed: true })
    expect(nextMcpServerState(undefined, 0, false)).toEqual({ nextState: undefined, nextFailStreak: 1, changed: false })
    expect(nextMcpServerState(undefined, 1, false)).toEqual({ nextState: 'fail', nextFailStreak: 2, changed: true })
  })

  it('i server SPENTI e needsAuth non si toccano (né test né nota)', async () => {
    const store: Record<string, 'ok' | 'fail'> = {}
    const h = mk([{ id: 'srv-ok' }, { id: 'srv-off', enabled: false }, { id: 'srv-auth', needsAuth: true }], { 'srv-ok': { ok: true, tools: ['a'] } }, store)
    const r = await syncMcpServerStates(h.deps, undefined, undefined)
    expect(r.checked).toBe(1)
    expect(h.tested).toEqual(['srv-ok'])
  })

  it('nota fallita → lo stato NON si segna: il prossimo giro riprova', async () => {
    const store: Record<string, 'ok' | 'fail'> = {}
    const h = mk([{ id: 'srv-n' }], { 'srv-n': { ok: true, tools: ['a'] } }, store, () => Promise.reject(new Error('queue piena')))
    const r = await syncMcpServerStates(h.deps, undefined, undefined)
    expect(r.notes).toBe(0)
    expect(store['srv-n']).toBeUndefined()
  })
})

describe('V3: notifyMcpServerState ricorda l\'ultimo stato notificato', () => {
  it('dopo la nota il setting mcp.serverNotifiedState porta il nuovo stato', async () => {
    createAgent('Bot stato')
    db().prepare('DELETE FROM jobs').run()
    await notifyMcpServerState({ id: 'srv-stato', name: 'stato', enabledFor: ['*'] }, { ok: true, tools: ['t1'] }, () => undefined, { poke: () => undefined } as never)
    expect(getSetting<Record<string, string>>(NOTIFIED_STATE_SETTING, {})['srv-stato']).toBe('ok')
    await notifyMcpServerState({ id: 'srv-stato', name: 'stato', enabledFor: ['*'] }, { ok: false, error: 'x', category: 'startup-error' }, () => undefined, { poke: () => undefined } as never)
    expect(getSetting<Record<string, string>>(NOTIFIED_STATE_SETTING, {})['srv-stato']).toBe('fail')
  })

  it('il daemon la chiama ALL\'AVVIO e dal tick periodico (guardia sul wiring)', () => {
    const RT = readFileSync(fileURLToPath(new URL('../runtime.ts', import.meta.url)), 'utf8')
    expect(RT).toMatch(/syncDaemonMcpServerStates/)
  })
})
