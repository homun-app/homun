// Fase rilascio — correzioni (K3): il contratto del NOME dell'app, letto dal
// package.json che Electron usa in sviluppo (app.getName() deriva da
// productName di primo livello; build.productName basta solo all'impacchettato).
// Test PURO su file: niente Electron, niente rete.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const pkg = JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', '..', 'package.json'), 'utf8')) as {
  productName?: string
  name: string
  build: { productName?: string; executableName?: string; mac?: { icon?: string; extendInfo?: Record<string, string>; executableName?: string } }
}

describe('fase rilascio — correzioni (K3): il nome dell app', () => {
  it('productName "Homun" a livello RADICE: in sviluppo app.getName() è Homun', () => {
    // Electron: app.getName() = productName di primo livello se presente
    // (il campo dentro build vale solo per l'impacchettatore). Senza questo,
    // in sviluppo il nome sarebbe "homun" e la voce di safeStorage sarebbe
    // «homun Safe Storage» invece di «Homun Safe Storage»: due chiavi diverse
    // sulla stessa cartella dati (il caso di K1).
    expect(pkg.productName).toBe('Homun')
    expect(pkg.build.productName).toBe('Homun')
  })

  it('NESSUN executableName: rinominerebbe anche la CARTELLA .app in homun.app', () => {
    // electron-builder: productFilename = executableName ?? productName —
    // con executableName "homun" il bundle nasceva homun.app (minuscolo) e
    // copiato in /Applications sostituirebbe Homun.app di Homun 2
    expect(pkg.build.executableName).toBeUndefined()
    expect(pkg.build.mac?.executableName).toBeUndefined()
  })

  it('l icona di build.mac è quella di Homun (build/icon.png)', () => {
    expect(pkg.build.mac?.icon).toBe('build/icon.png')
    expect(pkg.name).toBe('homun') // il modulo npm non cambia
  })

  it('NESSUNA descrizione microfono/camera in extendInfo (funzioni inesistenti, A5 nega i permessi)', () => {
    const extend = pkg.build.mac?.extendInfo ?? {}
    expect(Object.keys(extend)).not.toContain('NSMicrophoneUsageDescription')
    expect(Object.keys(extend)).not.toContain('NSCameraUsageDescription')
  })

  it('la cartella dati resta sandbot qualunque sia il nome dell\'app (paths.ts la fissa)', async () => {
    const { userDataDir } = await import('../paths')
    expect(userDataDir('Homun', '/Users/test/Library/Application Support')).toBe('/Users/test/Library/Application Support/sandbot')
  })
})

describe('licenza AGPL: ciò che viaggia con l app', () => {
  const root = join(import.meta.dirname, '..', '..', '..')
  const read = (f: string): string => readFileSync(join(root, f), 'utf8')
  const lock = JSON.parse(read('package-lock.json')) as { packages: Record<string, { version?: string; license?: string }> }
  const conf = JSON.parse(read('package.json')) as {
    license: string
    build: { extraResources: { from: string; to: string }[] }
  }

  it('LICENSE, package.json e lock dicono la stessa licenza', () => {
    expect(read('LICENSE')).toContain('GNU AFFERO GENERAL PUBLIC LICENSE')
    expect(conf.license).toBe('AGPL-3.0-or-later')
    expect(lock.packages['']?.license).toBe('AGPL-3.0-or-later')
  })

  it('la licenza e gli avvisi di terzi entrano nel bundle', () => {
    const from = conf.build.extraResources.map((r) => r.from)
    expect(from).toContain('LICENSE')
    expect(from).toContain('THIRD_PARTY_NOTICES.md')
  })

  it('ogni elkjs del lock si può distribuire con GPL (la 0.9.3 è solo EPL-2.0, incompatibile)', () => {
    const elk = Object.entries(lock.packages).filter(([p]) => p.endsWith('node_modules/elkjs'))
    expect(elk.length).toBeGreaterThan(0)
    for (const [, v] of elk) expect(v.license).toContain('GPL-3.0-or-later')
  })
})
