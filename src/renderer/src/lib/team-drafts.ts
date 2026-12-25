import { createStore } from 'zustand/vanilla'
import type { GroupInfo } from '../../../shared/types'
import type { Draft } from '../components/ui/draft-sheets'

export function draftKey(group: GroupInfo) {
  return JSON.stringify([group.id, group.createdAt, group.coordinatorId, group.members.map(m => m.agentId).sort()])
}

export function newComposer() {
  return createStore(() => ({ mapText: '', text: '', files: [] as Draft[], sending: false, error: '' }))
}

export type Composer = ReturnType<typeof newComposer>

// Owned by a single renderer window. Never persist File objects or draft text.
export class TeamDrafts {
  private sessions = new Map<string, Composer>()
  get(key: string) {
    let store = this.sessions.get(key)
    if (!store) {
      store = newComposer()
      this.sessions.set(key, store)
    }
    return store
  }
  prune(groups: GroupInfo[]) {
    const live = new Set(groups.filter(g => !g.deletedAt && !g.archivedAt).map(draftKey))
    for (const key of this.sessions.keys()) if (!live.has(key)) this.sessions.delete(key)
  }
}

// Secondary drafts share the lifetime of the team (including membership changes).
const recipients = new WeakMap<Composer, Map<string, Composer>>()
export function addressedDraft(team: Composer, specialist: string | null) {
  if (!specialist) return team
  const stores = recipients.get(team) ?? new Map<string, Composer>()
  recipients.set(team, stores)
  const draft = stores.get(specialist) ?? newComposer()
  stores.set(specialist, draft)
  return draft
}
