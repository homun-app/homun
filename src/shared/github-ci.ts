// Reserved syntax outside the grammar of ordinary JSON paths. Local POST data
// is supplied by the caller and is never proof of a GitHub identity.
export const GITHUB_CI_FIELD = 'github:ci'

export function gitCiTarget(value: unknown) {
  if (typeof value !== 'string' || value.length > 256) return
  const match = /^([a-z0-9-]+\/[a-z0-9_.-]+)#([1-9]\d*):(success|failure|cancelled|timed_out|skipped|neutral|action_required|stale|startup_failure)$/.exec(value.trim().toLowerCase())
  if (!match || !Number.isSafeInteger(Number(match[2]))) return
  return { repository: match[1]!, pull: Number(match[2]), conclusion: match[3]! }
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function matchesGitCi(payload: unknown, value: string): boolean {
  const target = gitCiTarget(value)
  if (!target || !record(payload) || payload.action !== 'completed') return false
  const repo = payload.repository
  if (!record(repo) || typeof repo.full_name !== 'string' || repo.full_name.toLowerCase() !== target.repository) return false
  const sources = ['check_run', 'check_suite', 'workflow_run'].filter(key => Object.hasOwn(payload, key))
  if (sources.length !== 1) return false
  const source = payload[sources[0]!]
  if (!record(source) || source.status !== 'completed' || source.conclusion !== target.conclusion) return false
  const hasPull = (list: unknown) => Array.isArray(list) && list.some(entry => record(entry) && entry.number === target.pull)
  return hasPull(source.pull_requests) ||
    (sources[0] === 'check_run' && record(source.check_suite) && hasPull(source.check_suite.pull_requests))
}
