// R9 (fase ritocchi-beta31): il browser principale del bot non deve mai mostrare
// «Restore pages? Chromium didn't shut down correctly». Strada 2: prima di
// avviare il browser principale nel container (come utente 1001, dentro
// DOCKER_BROWSER_DESKTOP_WRAPPER_SH, identico per Docker e Apple container e
// senza toccare il Dockerfile né ricostruire l'immagine), ripulisce
// profile.exit_type = "Normal" e profile.exited_cleanly = true in
// ./profile/Default/Preferences.
import { describe, expect, it, afterEach } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../../test-tmp'
import * as browserArgv from '../docker-argv/browser'
import { appleBrowserMcpArgv } from '../apple-container-argv/browser'

const dirs: string[] = []
const makeTmp = (): string => {
  const d = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-r9-prefs-'))
  dirs.push(d)
  return d
}

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true })
})

describe('R9: cleanChromiumPreferencesJson (funzione pura)', () => {
  const cleanFn = (browserArgv as Record<string, unknown>).cleanChromiumPreferencesJson as (raw: string) => string | null

  it('esporta cleanChromiumPreferencesJson', () => {
    expect(typeof cleanFn).toBe('function')
  })

  it('corregge exit_type=Crashed ed exited_cleanly=false preservando tutti gli altri campi', () => {
    const raw = JSON.stringify({
      browser: { window_placement: { left: 0, top: 0 } },
      profile: {
        name: 'Default',
        exit_type: 'Crashed',
        exited_cleanly: false,
        content_settings: { exceptions: { cookies: {} } }
      }
    })
    const out = cleanFn(raw)
    expect(out).not.toBeNull()
    const parsed = JSON.parse(out!)
    expect(parsed.profile.exit_type).toBe('Normal')
    expect(parsed.profile.exited_cleanly).toBe(true)
    expect(parsed.profile.name).toBe('Default')
    expect(parsed.profile.content_settings).toEqual({ exceptions: { cookies: {} } })
    expect(parsed.browser).toEqual({ window_placement: { left: 0, top: 0 } })
  })

  it('corregge anche stati parziali o senza oggetto profile', () => {
    const onlyExit = JSON.parse(cleanFn(JSON.stringify({ profile: { exit_type: 'SessionEnded', exited_cleanly: true } }))!)
    expect(onlyExit.profile).toEqual({ exit_type: 'Normal', exited_cleanly: true })

    const onlyFlag = JSON.parse(cleanFn(JSON.stringify({ profile: { exit_type: 'Normal', exited_cleanly: false } }))!)
    expect(onlyFlag.profile).toEqual({ exit_type: 'Normal', exited_cleanly: true })

    const noProfile = JSON.parse(cleanFn(JSON.stringify({ intl: { accept_languages: 'it' } }))!)
    expect(noProfile.profile).toEqual({ exit_type: 'Normal', exited_cleanly: true })
    expect(noProfile.intl).toEqual({ accept_languages: 'it' })
  })

  it('restituisce null se già pulito (nessuna riscrittura inutile)', () => {
    const raw = JSON.stringify({ profile: { exit_type: 'Normal', exited_cleanly: true } })
    expect(cleanFn(raw)).toBeNull()
  })

  it('restituisce null su JSON corrotto o non oggetto (non lancia mai)', () => {
    expect(cleanFn('{non valido')).toBeNull()
    expect(cleanFn('')).toBeNull()
    expect(cleanFn('null')).toBeNull()
    expect(cleanFn('[1,2,3]')).toBeNull()
    expect(cleanFn('"ciao"')).toBeNull()
  })
})

describe('R9: script nel wrapper desktop (Docker + Apple container, utente 1001, zero rebuild immagine)', () => {
  const scriptJs = (browserArgv as Record<string, unknown>).DOCKER_BROWSER_CLEAN_PREFS_NODE_JS as string

  it('DOCKER_BROWSER_DESKTOP_WRAPPER_SH esegue la pulizia Preferences PRIMA di exec playwright-mcp', () => {
    expect(typeof scriptJs).toBe('string')
    expect(scriptJs).not.toContain("'")
    const wrap = browserArgv.DOCKER_BROWSER_DESKTOP_WRAPPER_SH
    const cleanIdx = wrap.indexOf(scriptJs)
    const execIdx = wrap.indexOf('exec playwright-mcp')
    expect(cleanIdx).toBeGreaterThan(0)
    expect(cleanIdx).toBeLessThan(execIdx)
    // solo per il browser principale, MAI nel wrapper headless dei figli (--isolated)
    expect(browserArgv.DOCKER_BROWSER_WRAPPER_SH).not.toContain(scriptJs)
  })

  it('sia Docker sia Apple container lanciano il browser principale come 1001 con lo stesso wrapper', () => {
    const dockerArgv = browserArgv.dockerBrowserMcpArgv('agent_x', 18765)
    const appleArgv = appleBrowserMcpArgv('agent_x', 18765, { gateway: '192.0.15.1' }, 'sandbot-box')
    expect(dockerArgv[dockerArgv.indexOf('-u') + 1]).toBe(browserArgv.BROWSER_USER)
    expect(appleArgv[appleArgv.indexOf('-u') + 1]).toBe(browserArgv.BROWSER_USER)
    expect(dockerArgv[dockerArgv.indexOf('-c') + 1]).toBe(browserArgv.DOCKER_BROWSER_DESKTOP_WRAPPER_SH)
    expect(appleArgv[appleArgv.indexOf('-c') + 1]).toBe(browserArgv.DOCKER_BROWSER_DESKTOP_WRAPPER_SH)
  })

  it('eseguito con node -e su una cartella profilo reale: ripulisce, preserva il resto, ignora assenti/corrotti/symlink', () => {
    // 1) crashed → pulito e atomico (nessun .tmp residuo)
    const d1 = makeTmp()
    const defDir = join(d1, 'profile', 'Default')
    mkdirSync(defDir, { recursive: true })
    const prefs = join(defDir, 'Preferences')
    writeFileSync(prefs, JSON.stringify({ keep: 42, profile: { exit_type: 'Crashed', exited_cleanly: false, name: 'Bot' } }))
    execFileSync(process.execPath, ['-e', scriptJs], { cwd: d1 })
    const parsed = JSON.parse(readFileSync(prefs, 'utf8'))
    expect(parsed).toEqual({ keep: 42, profile: { exit_type: 'Normal', exited_cleanly: true, name: 'Bot' } })
    expect(readdirSync(defDir)).toEqual(['Preferences'])

    // 2) file assente (primo avvio) → esce 0, non crea nulla
    const d2 = makeTmp()
    execFileSync(process.execPath, ['-e', scriptJs], { cwd: d2 })
    expect(readdirSync(d2)).toEqual([])

    // 3) JSON corrotto → esce 0, file invariato
    const d3 = makeTmp()
    mkdirSync(join(d3, 'profile', 'Default'), { recursive: true })
    writeFileSync(join(d3, 'profile', 'Default', 'Preferences'), '{corrotto')
    execFileSync(process.execPath, ['-e', scriptJs], { cwd: d3 })
    expect(readFileSync(join(d3, 'profile', 'Default', 'Preferences'), 'utf8')).toBe('{corrotto')

    // 4) symlink → ignorato, bersaglio non toccato (regola P2)
    const d4 = makeTmp()
    const target = join(d4, 'outside.json')
    writeFileSync(target, JSON.stringify({ profile: { exit_type: 'Crashed', exited_cleanly: false } }))
    mkdirSync(join(d4, 'profile', 'Default'), { recursive: true })
    symlinkSync(target, join(d4, 'profile', 'Default', 'Preferences'))
    execFileSync(process.execPath, ['-e', scriptJs], { cwd: d4 })
    expect(JSON.parse(readFileSync(target, 'utf8')).profile.exit_type).toBe('Crashed')
  })
})
