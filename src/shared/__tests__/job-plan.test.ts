import { expect, it } from 'vitest'
import { jobPlan } from '../job-plan'
import type { TranscriptEntry } from '../types'

const call = (args: unknown): TranscriptEntry => ({ id: 1, agentId: 'a', kind: 'tool-call', role: 'assistant', content: 'update_job', meta: { arguments: typeof args === 'string' ? args : JSON.stringify(args) }, createdAt: 1 })

it('keeps the last list and the last count, and never more done than planned', () => {
  expect(jobPlan([call({ steps: ['Cerco', 'Confronto', 'Scrivo'] }), call({ done: 1 }), call({ news: 'prima notizia' })])).toEqual({ steps: ['Cerco', 'Confronto', 'Scrivo'], done: 1 })
  expect(jobPlan([call({ steps: ['Uno', 'Due'], done: 9 })])).toEqual({ steps: ['Uno', 'Due'], done: 2 })
})

it('says nothing when the job said nothing, or something that is not a list', () => {
  expect(jobPlan([])).toBeNull()
  expect(jobPlan([call('{'), call('null'), call({ steps: 'Cerco' }), call({ steps: [' ', 3] }), call({ done: 2 })])).toBeNull()
})
