import './render-helper-install'
import { createElement } from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { OnboardingStatus } from '../../../shared/types'
import { renderHtml, setStoreStateForRender } from './render-helper'
import { useStore } from '../store'

// Invoke the actual navigation handlers during server rendering so React
// can render the resulting local state without a browser.
const clicks = vi.hoisted(() => [] as string[])
const save = vi.hoisted(() => vi.fn(async () => true))
vi.mock('react/jsx-dev-runtime', async (orig) => {
  const jsx = await orig<typeof import('react/jsx-dev-runtime')>()
  const buttons = new Map<string, () => void>()
  return {
    ...jsx,
    jsxDEV(...args: Parameters<typeof jsx.jsxDEV>) {
      const props = args[1] as { 'data-testid'?: string; onClick?: () => void }
      if (clicks[0] === 'select-model' && args[0] === GuideModelStep) {
        const panel = args[1] as import('../components/GuideModelStep').GuideModelStepProps
        panel.registerContinue(save)
        panel.onReadyChange(true)
      }
      const id = props['data-testid']
      if (id && props.onClick) buttons.set(id, props.onClick)
      if (id === 'guide-view') {
        const click = clicks.shift()
        if (click && click !== 'select-model') buttons.get(click)!()
        buttons.clear()
      }
      return jsx.jsxDEV(...args)
    }
  }
})
const { GuideModelStep } = await import('../components/GuideModelStep')
const { GuideView } = await import('../components/GuideView')

function backFrom(step: 'computer' | 'approvals', computer: boolean, ...then: string[]) {
  const onboarding: OnboardingStatus = {
    needed: true, modelReady: false, guideOpen: true,
    sequence: computer ? ['welcome', 'model', 'computer', 'approvals', 'chat'] : ['welcome', 'model', 'approvals', 'chat'],
    state: { step, done: ['welcome'], skipped: ['model'], startedAt: 1 }
  }
  const advance = vi.fn()
  setStoreStateForRender(useStore, { onboarding, onboardingAdvance: advance, guideReadyAt: null })
  clicks.splice(0, clicks.length, 'guide-back', ...then)
  return { html: renderHtml(createElement(GuideView)), advance }
}

describe('Back in the setup guide', () => {
  it('goes directly to the model when the computer is unavailable', () => {
    expect(backFrom('approvals', false).html).toContain('guide-step-model')
  })

  it('shows just the step being revisited', () => {
    expect(backFrom('approvals', true).html).toContain('guide-step-computer')
    const { html } = backFrom('computer', true)
    expect(html).toContain('guide-step-model')
    expect(html).not.toContain('guide-step-computer')
  })

  it('saves the chosen model on Continue even when returning from another step', () => {
    const { advance } = backFrom('approvals', false, 'select-model', 'guide-continue')
    expect(save).toHaveBeenCalledOnce()
    expect(advance).not.toHaveBeenCalled()
  })

  it('lets the user skip again without advancing the wrong step', () => {
    const { html, advance } = backFrom('computer', true, 'guide-skip')
    expect(advance).not.toHaveBeenCalled()
    expect(html).toContain('guide-step-computer')
    expect(html).not.toContain('guide-step-model')
  })
})
