// The computer of the bots on Windows: its own steps and words, and nothing that belongs to the Mac.
import './render-helper-install'
import { createElement } from 'react'
import { expect, it } from 'vitest'
import { findAll, parseHtml, renderHtml, setStoreStateForRender } from './render-helper'
import { useStore } from '../store'
import { computerNotice } from '../lib/computer-notice'
import type { BoxSetupState, EngineStatusInfo } from '../../../shared/types'

const { EngineSection, modeChoices } = await import('../components/settings/EngineSection')
const { GuideComputerStep } = await import('../components/GuideComputerStep')

const setup = (patch: Partial<BoxSetupState> = {}): BoxSetupState => ({
  phase: 'idle', bytes: null, total: null, buildPhase: null, error: null, startedAt: null, skipped: [], phaseStartedAt: null, neededBytes: 1, system: 'windows', ...patch
})
const status = (patch: Partial<EngineStatusInfo> = {}): EngineStatusInfo => ({
  setting: 'auto', chosen: null, appleState: 'unsupported', wslcState: 'not-installed', dockerRunning: false, testPrefixInvalid: false, ...patch
})
const settings = (st: EngineStatusInfo): string => {
  setStoreStateForRender(useStore, { boxSetup: null })
  return renderHtml(createElement(EngineSection, { initial: st }))
}

it('the settings offer the engine of Windows, not the one of Apple', () => {
  const html = settings(status())
  expect(html).toContain('engine-install')
  expect(html).toContain('value="wslc"')
  expect(html).not.toMatch(/Apple|macOS|\bMac\b/)
  expect(settings(status({ chosen: 'wslc', wslcState: 'ready' }))).toContain('Acceso')
  expect(settings(status({ wslcState: 'unsupported' }))).toContain('Windows 11')
})

it('running commands on the PC itself, which does not work, is offered only while it is the choice in force', () => {
  expect(modeChoices('box', true)).toEqual(['box'])
  expect(modeChoices('host', true)).toEqual(['box', 'host'])
  expect(modeChoices('box', false)).toEqual(['box', 'host'])
})

it('the panel of the bot is silent when it is ready, and offers the preparation when it is missing', () => {
  expect(computerNotice(status({ chosen: 'wslc', wslcState: 'ready' }), null)).toEqual({ kind: 'none' })
  expect(computerNotice(status(), null)).toMatchObject({ kind: 'engine', action: 'install' })
  expect(computerNotice(status({ chosen: 'docker', dockerRunning: true }), null)).toEqual({ kind: 'none' })
})

it('the guide says what happens on Windows and shows two steps', () => {
  const guide = (boxSetup: BoxSetupState): string => {
    setStoreStateForRender(useStore, { boxSetup, boxSetupPlan: ['installer', 'image'] })
    return renderHtml(createElement(GuideComputerStep))
  }
  expect(guide(setup())).toContain('Installo WSL')
  const html = guide(setup({ phase: 'awaiting-installer' }))
  const rows = findAll(parseHtml(html), (n) => /^box-setup-row-/.test(n.attrs['data-testid'] ?? ''))
  expect(rows.map((n) => n.attrs['data-testid'])).toEqual(['box-setup-row-installer', 'box-setup-row-image'])
  expect(guide(setup()) + html).not.toMatch(/Apple|macOS|\bMac\b/)
})
