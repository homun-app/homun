import { useState } from 'react'
import { useStore } from '../store'

/** Both draft surfaces keep the reviewed version until the daemon commits. */
export function useDraftActions(agent: string, entry: number, stored: string) {
  const update = useStore(s => s.draftUpdate)
  const send = useStore(s => s.draftSend)
  const discard = useStore(s => s.draftDiscard)
  const refresh = useStore(s => s.refreshSquadData)
  const [edit, setEdit] = useState<{ original: string; body: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [review, setReview] = useState<{connection:string; token:string; scope:string} | null>(null)
  const scope = JSON.stringify([agent, entry, stored, edit])
  const expected = edit?.original ?? stored

  async function commit(action: () => Promise<boolean | undefined>) {
    if (busy) return
    setReview(null)
    setBusy(true)
    setFailed(false)
    try {
      const result = await action()
      if (result) setEdit(null)
      else if (result === false) setFailed(true)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
      refresh({ forceBadges: true })
    }
  }

  function dispatch(token?: string) {
    if (edit && !edit.body.trim()) return
    void commit(async () => {
      const result = await send(agent, entry, expected, edit?.body, token)
      if (!result.review) return result.ok
      setReview({ ...result.review, scope })
      return undefined
    })
  }
  return {
    connection: review?.scope === scope ? review.connection : undefined,
    keep() { setReview(null) },
    confirm() { if (review?.scope === scope) dispatch(review.token) },
    busy, failed, editing: !!edit, body: edit?.body ?? stored,
    startEdit() { setReview(null); setFailed(false); setEdit({ original: stored, body: stored }) },
    cancel() { setReview(null); setFailed(false); setEdit(null) },
    setBody(body: string) { setReview(null); setEdit(current => current && { ...current, body }) },
    save() { if (edit?.body.trim()) void commit(() => update(agent, entry, expected, edit.body)) },
    send() { dispatch() },
    discard() { void commit(() => discard(agent, entry, expected)) }
  }
}
