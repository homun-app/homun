import { reserveProfileCall } from '../store/profile-usage'
import { reserveMissionCall, recordModelUsage, type ModelUsageRecord } from '../store/db'
import { currentMission, inMission } from '../store/mission-context'
import { currentWork } from '../store/work-context'
import type { LlmChunk, llmStream } from './llm'

type Route = Pick<ModelUsageRecord, 'agentId' | 'providerId' | 'providerKind' | 'model' | 'source'>

// Count one logical call, including an interrupted attempt before fallback.
// Token sums are reported quantities only. Missing usage never implies free.
export function recordCall(route: Route, usage: LlmChunk['usage']) {
  if (!usage && !currentMission() && !currentWork()) return
  recordModelUsage({ ...route, input: usage?.input ?? 0, output: usage?.output ?? 0,
    cacheRead: usage?.cacheRead ?? 0, cacheWrite: usage?.cacheWrite ?? 0, costUsd: usage?.costUsd ?? null })
}

export function beginCall(route: Route) {
  const profile = reserveProfileCall(route)
  const root = profile ? undefined : currentMission()
  // Dedicated profiles own their receipt. Personal reviews share the
  // mission reservation lifecycle without creating a mission link.
  const tracked = !profile && (root !== undefined || route.source === 'review')
  let reservation = tracked ? reserveMissionCall(route) : undefined
  function finish(usage: LlmChunk['usage'], stream?: ReturnType<typeof llmStream>) {
    if (profile) profile(usage)
    else if (tracked) reservation?.(usage ?? stream?.failedUsage)
    else recordCall(route, usage ?? (currentWork() ? stream?.failedUsage : undefined))
  }
  finish.observe = (stream: ReturnType<typeof llmStream>) => {
    if (!tracked) return
    stream.observeRetries?.(receipt => {
      reservation?.(receipt)
      reservation = undefined
      // An interrupted backoff must not create another charge. A failed
      // reservation stops dispatch and cannot reuse the previous receipt.
      return () => { reservation = inMission(root, () => reserveMissionCall(route)) }
    })
  }
  return finish
}

export async function drainMissionCall(route: Route, stream: ReturnType<typeof llmStream>) {
  const finishCall = beginCall(route)
  finishCall.observe(stream)
  let usage: LlmChunk['usage']
  try {
    const response = await stream.drain()
    usage = response.usage
    return response
  } finally {
    finishCall(usage, stream)
  }
}
