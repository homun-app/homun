import { expect, it } from 'vitest'
import { createModelProbeRunner, EMPTY_MODEL_PROBE, type ModelProbeAnswer, type ModelProbeState } from '../model-probe'

it('an answer about a key that was changed meanwhile is never shown', async () => {
  let state: ModelProbeState = EMPTY_MODEL_PROBE
  const probes = createModelProbeRunner((change) => { state = change(state) })
  let answer!: (a: ModelProbeAnswer) => void
  const old = probes.run(() => new Promise((resolve) => { answer = resolve }))
  expect(state.probing).toBe(true)
  probes.clear()
  answer({ ok: true, models: ['old'] })
  await old
  expect(state).toEqual(EMPTY_MODEL_PROBE)

  await probes.run(async () => ({ ok: true, models: ['new'] }))
  expect(state).toMatchObject({ ok: true, models: ['new'] })
})
