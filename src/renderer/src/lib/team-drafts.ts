import { createStore } from 'zustand/vanilla'
import type { GroupInfo } from '../../../shared/types'
import type { Draft } from '../components/ui/draft-sheets'

export function draftKey(group: GroupInfo) {
  return JSON.stringify([group.id, group.createdAt, group.coordinatorId, group.members.map(m => m.agentId).sort()])
}

export function newComposer() {
  return createStore(() => ({ text: '', files: [] as Draft[], sending: false, error: '' }))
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
