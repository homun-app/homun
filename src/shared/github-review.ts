export const GITHUB_REVIEW_FIELD = 'github:review'

const TARGET_PATTERN =
  /^([A-Za-z0-9-]+)\/([A-Za-z0-9_.-]+)#([1-9]\d*):(approved|changes_requested)$/

type ReviewState = 'approved' | 'changes_requested'

export interface GitReviewTarget {
  owner: string
  repo: string
  number: number
  state: ReviewState
}

export interface GitReviewEvent {
  repository: string
  pull: number
  event: 'review'
  state: ReviewState
  reviewId: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isPositiveSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

export function gitReviewTarget(value: unknown): GitReviewTarget | undefined {
  if (typeof value !== 'string' || value.length > 256) return undefined
  const match = TARGET_PATTERN.exec(value)
  if (!match) return undefined
  const number = Number(match[3])
  if (!isPositiveSafeInteger(number) || String(number) !== match[3]) return undefined
  return {
    owner: match[1]!.toLowerCase(),
    repo: match[2]!.toLowerCase(),
    number,
    state: match[4] as ReviewState,
  }
}

export function gitReviewEvent(payload: unknown, value: string): GitReviewEvent | undefined {
  const target = gitReviewTarget(value)
  if (!target) return undefined
  if (!isRecord(payload)) return undefined
  if (payload.action !== 'submitted') return undefined
  if ('comment' in payload || 'issue' in payload) return undefined
  if (!isRecord(payload.repository)) return undefined
  const fullName = payload.repository.full_name
  if (typeof fullName !== 'string' || !/^[a-zA-Z0-9_./-]+$/.test(fullName)) return undefined
  if (fullName.toLowerCase() !== `${target.owner}/${target.repo}`) return undefined
  if (!isRecord(payload.pull_request)) return undefined
  const pull = payload.pull_request.number
  if (!isPositiveSafeInteger(pull) || pull !== target.number) return undefined
  if (!isRecord(payload.review)) return undefined
  if (payload.review.state !== target.state) return undefined
  const reviewId = payload.review.id
  if (!isPositiveSafeInteger(reviewId)) return undefined
  if ('number' in payload && payload.number !== pull) return undefined
  return {
    repository: `${target.owner}/${target.repo}`,
    pull,
    event: 'review',
    state: target.state,
    reviewId,
  }
}
