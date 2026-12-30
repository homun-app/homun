// The steps a job said it would take, from its own transcript: the last list wins, and so does the last count.
import type { JobPlan, TranscriptEntry } from './types'

const STEPS_MAX = 6
const STEP_CHARS = 80

export function jobPlan(entries: ReadonlyArray<Pick<TranscriptEntry, 'kind' | 'content' | 'meta'>>): JobPlan | null {
  let steps: string[] = []
  let done = 0
  for (const e of entries) {
    if (e.kind !== 'tool-call' || e.content !== 'update_job' || typeof e.meta?.arguments !== 'string') continue
    let said: { steps?: unknown; done?: unknown }
    try { said = JSON.parse(e.meta.arguments) as typeof said } catch { continue }
    if (!said || typeof said !== 'object') continue
    if (Array.isArray(said.steps)) {
      const next = said.steps.filter((s): s is string => typeof s === 'string' && s.trim() !== '').slice(0, STEPS_MAX).map((s) => s.trim().slice(0, STEP_CHARS))
      if (next.length > 0) steps = next
    }
    if (typeof said.done === 'number' && Number.isFinite(said.done)) done = Math.max(0, Math.floor(said.done))
  }
  return steps.length === 0 ? null : { steps, done: Math.min(done, steps.length) }
}
