import { describe, expect, it } from 'vitest'
import { gitReviewEvent, gitReviewTarget } from '../github-review'

function makePayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    action: 'submitted',
    review: { id: 262289401, state: 'approved', body: 'LGTM', user: { login: 'octocat' } },
    pull_request: { number: 42 },
    repository: { full_name: 'owner/repo' },
    sender: { login: 'octocat' },
    ...overrides,
  }
}

describe('gitReviewTarget', () => {
  it('parses approved targets', () => {
    expect(gitReviewTarget('owner/repo#42:approved')).toEqual({
      owner: 'owner',
      repo: 'repo',
      number: 42,
      state: 'approved',
    })
  })

  it('parses changes_requested targets', () => {
    expect(gitReviewTarget('owner/repo#42:changes_requested')).toEqual({
      owner: 'owner',
      repo: 'repo',
      number: 42,
      state: 'changes_requested',
    })
  })

  it('normalizes owner and repo to lowercase', () => {
    expect(gitReviewTarget('Owner/Repo#42:approved')).toEqual({
      owner: 'owner',
      repo: 'repo',
      number: 42,
      state: 'approved',
    })
  })

  it('rejects invalid targets', () => {
    for (const value of [
      undefined,
      null,
      42,
      '',
      'owner/repo#42',
      'owner/repo#42:comment',
      'owner/repo#42:APPROVED',
      'owner/repo#42:dismissed',
      'owner/repo#0:approved',
      'owner/repo#-1:approved',
      'owner/repo#042:approved',
      'owner/repo#1.5:approved',
      'owner/repo#9007199254740993:approved',
      'owner#42:approved',
      'owner/repo/extra#42:approved',
      ' owner/repo#42:approved',
      'owner/repo#42:approved ',
      'owner/repo #42:approved',
    ]) {
      expect(gitReviewTarget(value)).toBeUndefined()
    }
  })
})

describe('gitReviewEvent', () => {
  it('matches an approved review without a root number', () => {
    expect(gitReviewEvent(makePayload(), 'owner/repo#42:approved')).toEqual({
      repository: 'owner/repo',
      pull: 42,
      event: 'review',
      state: 'approved',
      reviewId: 262289401,
    })
  })

  it('matches a changes_requested review', () => {
    const payload = makePayload({ review: { id: 7, state: 'changes_requested' } })
    expect(gitReviewEvent(payload, 'owner/repo#42:changes_requested')).toEqual({
      repository: 'owner/repo',
      pull: 42,
      event: 'review',
      state: 'changes_requested',
      reviewId: 7,
    })
  })

  it('matches repository.full_name case-insensitively', () => {
    const payload = makePayload({ repository: { full_name: 'OWNER/REPO' } })
    expect(gitReviewEvent(payload, 'Owner/Repo#42:approved')).toEqual({
      repository: 'owner/repo',
      pull: 42,
      event: 'review',
      state: 'approved',
      reviewId: 262289401,
    })
  })

  it('accepts a matching root number', () => {
    expect(gitReviewEvent(makePayload({ number: 42 }), 'owner/repo#42:approved')).toBeDefined()
  })

  it('rejects a mismatching root number', () => {
    for (const number of [41, 0, -1, 42.5, '42', null]) {
      expect(gitReviewEvent(makePayload({ number }), 'owner/repo#42:approved')).toBeUndefined()
    }
  })

  it('rejects non-object payloads', () => {
    for (const payload of [null, undefined, 'submitted', 42, [], true]) {
      expect(gitReviewEvent(payload, 'owner/repo#42:approved')).toBeUndefined()
    }
  })

  it('rejects actions other than submitted', () => {
    for (const action of ['edited', 'dismissed', 'SUBMITTED', '', undefined, null]) {
      expect(gitReviewEvent(makePayload({ action }), 'owner/repo#42:approved')).toBeUndefined()
    }
  })

  it('rejects comment payloads', () => {
    const payload = makePayload({ comment: { id: 1, body: 'approved' } })
    expect(gitReviewEvent(payload, 'owner/repo#42:approved')).toBeUndefined()
  })

  it('rejects issue payloads', () => {
    const payload = makePayload({ issue: { number: 42 } })
    expect(gitReviewEvent(payload, 'owner/repo#42:approved')).toBeUndefined()
  })

  it('rejects repository mismatches', () => {
    for (const fullName of ['other/repo', 'owner/other', 'ownerrepo', 'owner/repo/', '']) {
      expect(
        gitReviewEvent(makePayload({ repository: { full_name: fullName } }), 'owner/repo#42:approved'),
      ).toBeUndefined()
    }
  })

  it('rejects missing or invalid repository.full_name', () => {
    for (const repository of [undefined, null, {}, { full_name: 42 }, { full_name: null }]) {
      expect(gitReviewEvent(makePayload({ repository }), 'owner/repo#42:approved')).toBeUndefined()
    }
  })

  it('rejects pull number mismatches', () => {
    expect(gitReviewEvent(makePayload({ pull_request: { number: 43 } }), 'owner/repo#42:approved')).toBeUndefined()
    expect(gitReviewEvent(makePayload(), 'owner/repo#43:approved')).toBeUndefined()
  })

  it('rejects invalid pull_request.number values', () => {
    for (const number of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, '42', null, undefined]) {
      expect(gitReviewEvent(makePayload({ pull_request: { number } }), 'owner/repo#42:approved')).toBeUndefined()
    }
  })

  it('rejects missing pull_request or review', () => {
    for (const key of ['pull_request', 'review']) {
      expect(gitReviewEvent(makePayload({ [key]: undefined }), 'owner/repo#42:approved')).toBeUndefined()
      expect(gitReviewEvent(makePayload({ [key]: null }), 'owner/repo#42:approved')).toBeUndefined()
    }
  })

  it('rejects review.state mismatches', () => {
    for (const state of ['changes_requested', 'APPROVED', 'commented', 'dismissed', undefined]) {
      expect(
        gitReviewEvent(makePayload({ review: { id: 262289401, state } }), 'owner/repo#42:approved'),
      ).toBeUndefined()
    }
  })

  it('rejects invalid review.id values', () => {
    for (const id of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, '262289401', null, undefined]) {
      expect(
        gitReviewEvent(makePayload({ review: { id, state: 'approved' } }), 'owner/repo#42:approved'),
      ).toBeUndefined()
    }
  })

  it('rejects invalid config values', () => {
    for (const value of ['owner/repo#42', 'owner/repo#42:comment', 'owner/repo#42:APPROVED', '']) {
      expect(gitReviewEvent(makePayload(), value)).toBeUndefined()
    }
  })

  it('returns only the review event fields without user text', () => {
    const result = gitReviewEvent(makePayload(), 'owner/repo#42:approved')
    expect(result).toBeDefined()
    expect(Object.keys(result!).sort()).toEqual(['event', 'pull', 'repository', 'reviewId', 'state'])
    expect(JSON.stringify(result)).not.toContain('LGTM')
    expect(JSON.stringify(result)).not.toContain('octocat')
  })
})
