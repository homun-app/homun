import { createStore } from 'zustand/vanilla'
import { prepareDraft, type DraftPart } from '../../../shared/chat-draft'
import type { ReadingPageRef } from '../../../shared/types'

interface Attempt {
  nonce: string
  page?: ReadingPageRef
}

type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

interface Draft {
  remember(attempt?: Attempt): void
  text: string
  files: DraftPart[]
  busy: boolean
  issue?: string
  revision: number
  attempt?: Attempt
  edit(text: string): void
  replaceFiles(files: DraftPart[]): void
}

export function newDirectDraft(id: string | null = null,
  storage: DraftStorage | undefined = typeof localStorage === 'undefined' ? undefined : localStorage
) {
  const key = id && 'sandbot:draft:' + id
  const retryKey = 'sandbot:retry:' + id
  const text = (key && storage?.getItem(key)) || ''
  const nonce = text && storage?.getItem(retryKey)
  function persist(write: (store: DraftStorage) => void) {
    if (!storage || !key) return
    try { write(storage) }
    catch { console.warn('[composer] Draft storage unavailable') }
  }
  return createStore<Draft>((set, get) => ({
    text, files: [], busy: false, revision: 0,
    attempt: nonce ? { nonce } : undefined,
    remember(attempt) {
      set({ attempt })
      // Only a plain draft can be reconstructed after restarting the renderer.
      persist(store => {
        if (attempt && !attempt.page && !get().files.length) store.setItem(retryKey, attempt.nonce)
        else store.removeItem(retryKey)
      })
    },
    edit(next) {
      if (next === get().text) return
      set(s => ({ text: next, revision: s.revision + 1, attempt: undefined, issue: undefined }))
      if (key) persist(store => {
        store.removeItem(retryKey)
        if (next) store.setItem(key, next)
        else store.removeItem(key)
      })
    },
    replaceFiles(files) {
      set(s => ({ files, revision: s.revision + 1, attempt: undefined, issue: undefined }))
      persist(store => store.removeItem(retryKey))
    }
  }))
}
export type DirectDraft = ReturnType<typeof newDirectDraft>

type Send = (body: string, images: string[] | undefined, nonce: string) => Promise<number | undefined>
const accepted = (id: unknown) => Number.isSafeInteger(id) && Number(id) > 0

export async function deliverDirect(session: DirectDraft, page: ReadingPageRef | undefined,
  send: Send, receipt: (nonce: string) => Promise<number | null>
): Promise<'accepted' | 'refused' | 'unknown' | 'busy'> {
  const { text, files, busy, revision, attempt } = session.getState()
  if (busy || !text.trim()) return 'busy'
  const nonce = attempt?.nonce ?? crypto.randomUUID()
  session.setState({ busy: true, issue: undefined })
  try {
    let job: number | null | undefined
    if (attempt && (attempt.page?.id !== page?.id || attempt.page?.version !== page?.version)) {
      // Navigation changed the payload. Resolve the old send before offering a new one.
      job = await receipt(nonce)
    } else {
      const payload = prepareDraft(text, files)
      session.getState().remember({ nonce, page })
      try {
        job = await send(payload.text, payload.images, nonce)
      } catch {
        job = await receipt(nonce)
        if (!accepted(job)) return 'unknown'
      }
    }
    if (session.getState().revision === revision) {
      session.getState().remember()
      if (accepted(job)) {
        session.getState().edit('')
        session.getState().replaceFiles([])
      }
    }
    return accepted(job) ? 'accepted' : 'refused'
  } catch {
    return 'unknown'
  } finally {
    session.setState({ busy: false })
  }
}
