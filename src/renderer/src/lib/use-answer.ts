// An answer that must first save something: the request goes on only when that worked, and a failure is said.
import { useRef, useState } from 'react'
import { ipcErrorMessage } from './ipc-error'

export function useAnswer(): { busy: boolean; error: string | null; answer(work: () => Promise<unknown>): Promise<void> } {
  const running = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const answer = async (work: () => Promise<unknown>): Promise<void> => {
    if (running.current) return
    running.current = true
    setBusy(true)
    setError(null)
    try {
      await work()
    } catch (e) {
      setError(ipcErrorMessage(e))
    }
    running.current = false
    setBusy(false)
  }
  return { busy, error, answer }
}
