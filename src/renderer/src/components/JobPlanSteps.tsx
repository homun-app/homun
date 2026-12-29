// The steps a job said it would take, and where it is: the same list in the column and under the pointer in the chat.
import type { ReactNode } from 'react'
import { useLingui } from '@lingui/react/macro'
import type { JobPlan } from '../../../shared/types'
import { PanelStep, PanelSteps, type StepSign } from './ui/side-panel'

/** The first step that is not done is the one going on, while the job is. */
export function planSigns(plan: JobPlan, state: 'working' | 'waiting' | 'done' | 'stopped'): StepSign[] {
  return plan.steps.map((_, i) => state === 'done' || i < plan.done ? 'done' : state === 'stopped' ? 'stopped' : i > plan.done ? 'next' : state === 'waiting' ? 'waiting' : 'running')
}

export function JobPlanSteps({ plan, state }: { plan: JobPlan; state: Parameters<typeof planSigns>[1] }): ReactNode {
  const { t } = useLingui()
  const said: Record<StepSign, string> = { done: t`Fatto`, running: t`In corso`, waiting: t`Aspetta te`, failed: t`Non riuscito`, stopped: t`Interrotto`, next: t`Da fare` }
  const signs = planSigns(plan, state)
  return <PanelSteps open onToggle={() => undefined}>{plan.steps.map((step, i) => <PanelStep key={i} sign={signs[i]!} said={said[signs[i]!]}>{step}</PanelStep>)}</PanelSteps>
}
