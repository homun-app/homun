// Fase avviso-motore (AM2): box:engine-status è l'UNICA lettura del pannello
// del bot — deve portare ciò che prima il pannello prendeva dalle due RPC di
// Docker (box:docker-status e il suo «Riprova», box:docker-retry):
//   · la riga del prefisso di prova non valido (M10: testPrefixInvalid);
//   · una lettura FRESCA — la cache dei percorsi si azzera a ogni lettura,
//     così un Docker Desktop installato dopo la prima sonda si vede.
// Il prefisso il modulo lo legge al CARICAMENTO: qui la variabile è già in
// ambiente prima degli import (come in test-box-prefix.test.ts). Nessuno
// spawn: la sonda dei fatti del motore è sostituita (CLI runner finta), mai
// il `container` vero del Mac.
import { describe, expect, it, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { TEST_TMP_BASE } from '../../test-tmp'
import { join } from 'node:path'

// il prefisso NON valido è in ambiente quando i moduli si caricano
process.env.SANDBOT_TEST_BOX_PREFIX = 'cfbox'

// quante volte la lettura azzera la cache dei percorsi (quella vera, sotto)
const h = vi.hoisted(() => ({ azzeramenti: 0 }))
vi.mock('../../main/tool-paths', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../main/tool-paths')>()
  return {
    ...actual,
    invalidateToolCache: () => {
      h.azzeramenti++
      actual.invalidateToolCache()
    }
  }
})

vi.mock('../../main/agent/permissions', () => ({
  check: async () => ({ kind: 'allow', via: 'rule' }),
  grantStanding: async () => undefined,
  targetKey: (tool: string) => tool
}))

const { setDataDir, dataDir, db } = await import('../../main/store/db')
const engine = await import('../../main/sandbox/engine')
const { buildApiMethods } = await import('../api')

// nessun `container` vero: la CLI non risponde (non installato)
engine.engineProbeDeps.runCli = async () => ({ stdout: '', stderr: '', exitCode: 1 })

import type { JobWorker } from '../worker'
const api: Record<string, (p: unknown[]) => unknown> = buildApiMethods(() => undefined, { poke: () => undefined } as unknown as JobWorker)

beforeAll(() => {
  const dir = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-box-engine-avviso-test-'))
  setDataDir(dir)
  dataDir()
  db()
})
afterAll(() => {
  rmSync(dataDir(), { recursive: true, force: true })
  delete process.env.SANDBOT_TEST_BOX_PREFIX
})

interface EngineStatus {
  setting: string
  appleState: string
  dockerRunning: boolean
  testPrefixInvalid: boolean
}

describe('AM2: box:engine-status, l’unica lettura del pannello del bot', () => {
  // la macchina descritta è FISSA (darwin, arm64, macOS 26), mai quella vera
  beforeEach(() => {
    vi.stubEnv('SANDBOT_TEST_FAKE_PLATFORM', 'darwin')
    vi.stubEnv('SANDBOT_TEST_FAKE_ARCH', 'arm64')
    vi.stubEnv('SANDBOT_TEST_FAKE_MACOS_MAJOR', '26')
  })
  afterEach(() => vi.unstubAllEnvs())

  it('porta testPrefixInvalid (M10): true con il prefisso di prova non valido — lo stato del motore resta quello di prima', async () => {
    const r = (await api['box:engine-status']!([])) as EngineStatus
    expect(r.testPrefixInvalid).toBe(true)
    expect(r.setting).toBe('auto')
    expect(r.appleState).toBe('not-installed')
    expect(typeof r.dockerRunning).toBe('boolean')
  })

  it('anche box:engine-set restituisce lo stesso oggetto (con testPrefixInvalid)', async () => {
    const r = (await api['box:engine-set']!(['auto'])) as EngineStatus
    expect(r.testPrefixInvalid).toBe(true)
  })

  it('ogni lettura è FRESCA: la cache dei percorsi si azzera (prima lo faceva solo il «Riprova» di box:docker-retry)', async () => {
    const prima = h.azzeramenti
    await api['box:engine-status']!([])
    await api['box:engine-status']!([])
    await api['box:engine-set']!(['auto'])
    expect(h.azzeramenti - prima).toBe(3)
  })
})
