// Local webhook selection only. Payload fields are neither credentials nor
// evidence of who sent the request.
export const GITHUB_PUSH_FIELD = 'github:push'

export function gitPushTarget(value: unknown) {
  if (typeof value !== 'string' || value.length > 256) return
  const match = /^([a-zA-Z0-9-]+\/[a-zA-Z0-9_.-]+):([a-zA-Z0-9._/+@-]+)$/.exec(value.trim())
  if (!match) return
  const branch = match[2]!
  if (branch.startsWith('-') || branch === '@' || branch.endsWith('.') || branch.includes('..')) return
  if (branch.split('/').some(part => !part || part.startsWith('.') || part.endsWith('.lock'))) return
  return { repository: match[1]!.toLowerCase(), branch }
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function matchesGitPush(payload: unknown, value: string): boolean {
  const target = gitPushTarget(value)
  if (!target || !record(payload) || payload.deleted !== false) return false
  const repo = payload.repository
  if (!record(repo) || typeof repo.full_name !== 'string' || !/^[a-zA-Z0-9_./-]+$/.test(repo.full_name)) return false
  return repo.full_name.toLowerCase() === target.repository && payload.ref === 'refs/heads/' + target.branch &&
    typeof payload.after === 'string' && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(payload.after) && !/^0+$/.test(payload.after)
}
