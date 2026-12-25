import type { TranscriptEntry } from '../../shared/types'

// Filter before limiting. Outputs can lack their opening's metadata, so a
// non-private opening closes the window even if the opening itself is omitted.
export function auxiliaryHistory(entries: TranscriptEntry[], purpose: 'question' | 'routine') {
  let direct = false
  return entries.filter(e => {
    const m = e.meta
    const scoped = m?.taskId != null || m?.missionRoot != null || m?.groupId != null ||
      m?.groupChain != null || m?.initiator != null || m?.fromAgentId != null ||
      m?.routineTitle != null || m?.routineId != null
    if (e.kind === 'message' && e.role === 'user') {
      direct = !scoped && !m?.held && !m?.agentSend
      return direct
    }
    if (e.kind === 'event' && m?.turnEnd) direct = false
    if (!direct || scoped || m?.agentSend || m?.held || e.role !== 'assistant') return false
    return e.kind === (purpose === 'question' ? 'send-message' : 'tool-call')
  }).slice(purpose === 'question' ? -20 : -40)
}
