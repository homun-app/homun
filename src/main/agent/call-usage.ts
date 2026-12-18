import { reserveProfileCall } from '../store/profile-usage'
import { recordModelUsage, type ModelUsageRecord } from '../store/db'
import { currentMission } from '../store/mission-context'
import type { LlmChunk, llmStream } from './llm'

type Route = Pick<ModelUsageRecord, 'agentId' | 'providerId' | 'providerKind' | 'model' | 'source'>

// Count one logical call, including an interrupted attempt before fallback.
// Token sums are reported quantities only. Missing usage never implies free.
export function recordCall(route: Route, usage: LlmChunk['usage']) {
  if (!usage && !currentMission()) return
  recordModelUsage({ ...route, input: usage?.input ?? 0, output: usage?.output ?? 0,
    cacheRead: usage?.cacheRead ?? 0, cacheWrite: usage?.cacheWrite ?? 0, costUsd: usage?.costUsd ?? null })
}

export function beginCall(route: Route) {
  return reserveProfileCall(route) ?? ((usage: LlmChunk['usage']) => recordCall(route, usage))
}

export async function drainMissionCall(route: Route, stream: ReturnType<typeof llmStream>) {
  const finishCall = beginCall(route)
  let usage: LlmChunk['usage']
  try {
    const response = await stream.drain()
    usage = response.usage
    return response
  } finally {
    finishCall(usage)
  }
}
