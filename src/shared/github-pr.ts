export const GITHUB_PR_FIELD = 'github:pr'

export function gitPrTarget(value: unknown) {
  if (typeof value !== 'string' || value.length > 256) return
  const match = /^([a-zA-Z0-9-]+\/[a-zA-Z0-9_.-]+)#([1-9]\d*):([a-zA-Z]+)$/.exec(value.trim())
  if (!match || !Number.isSafeInteger(Number(match[2]))) return
  const event = match[3]!.toLowerCase()
  if (event !== 'opened' && event !== 'closed' && event !== 'merged') return
  return { repository: match[1]!.toLowerCase(), pull: Number(match[2]), event }
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// Return only the configured fields after matching the local sender's data.
// Never pass free-form pull request text to the job through this filter.
export function gitPrEvent(payload: unknown, value: string) {
  const target = gitPrTarget(value)
  if (!target || !record(payload) || 'issue' in payload || 'review' in payload) return
  const { repository, pull_request: pr } = payload
  if (!record(repository) || !record(pr)) return
  const name = repository.full_name
  if (typeof name !== 'string' || !/^[a-zA-Z0-9_./-]+$/.test(name) || name.toLowerCase() !== target.repository) return
  if (payload.number !== target.pull || pr.number !== target.pull) return
  const opening = target.event === 'opened'
  if (payload.action !== (opening ? 'opened' : 'closed') || pr.state !== (opening ? 'open' : 'closed')) return
  if (pr.merged !== (target.event === 'merged')) return
  return target
}
