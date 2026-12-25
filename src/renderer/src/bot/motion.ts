// Fase 16 (U1): hook e listener globali per il movimento della mascotte.
import { useEffect, useState } from 'react'

/** true se l'utente ha chiesto il movimento ridotto (matchMedia). */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(
    () =>
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
        : false
  )
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = (): void => setReduced(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  return reduced
}

let subscribers = 0

function syncVisibility() {
  document.documentElement.classList.toggle('bots-paused', document.hidden)
}

export function onBotsVisibility() {
  if (++subscribers === 1) {
    syncVisibility()
    document.addEventListener('visibilitychange', syncVisibility)
  }
  return () => {
    if (--subscribers === 0) document.removeEventListener('visibilitychange', syncVisibility)
  }
}
