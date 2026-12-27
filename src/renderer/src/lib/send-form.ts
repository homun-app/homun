// A form that saves may be gone when the answer comes: the person closed it, or opened another one.
import { useEffect, useRef } from 'react'

/** Tells, at any later moment, whether the component that asked is no longer on the screen. */
export function useGone(): () => boolean {
  const gone = useRef(false)
  useEffect(() => { gone.current = false; return () => { gone.current = true } }, [])
  return useRef(() => gone.current).current
}

/**
 * Saves a form. How it ends touches the form only while it is still there: it never closes the one opened
 * meanwhile, and a failure is told to the page (`lost`) instead of getting lost with the form.
 */
export async function sendForm(gone: () => boolean, work: () => Promise<unknown>, end: {
  close(): void
  failed(error: unknown): void
  lost(error: unknown): void
  /** always, also when the form is gone: what the page shows is old */
  saved(): void | Promise<void>
}): Promise<void> {
  try { await work() } catch (e) {
    if (gone()) end.lost(e)
    else end.failed(e)
    return
  }
  if (!gone()) end.close()
  await end.saved()
}
