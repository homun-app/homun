import { createContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import type { PageMarks } from '../../../shared/types/library'
import { api } from '../store'
import { Text } from './ui/text'
import { Textarea } from './ui/textarea'
import { Button } from './ui/button'

export const PageChecks = createContext<{
  checks: PageMarks['checks']
  toggle: (key: string, value: boolean) => void
} | null>(null)

// Serialize saves even if the page closes before the IPC result arrives.
const pending = new Map<string, Promise<PageMarks>>()

export function PageReader({ id, version, children }: { id: string; version: number; children: ReactNode }) {
  const { t } = useLingui()
  const key = id + ':' + version
  const [marks, setMarks] = useState<PageMarks>()
  const [problem, setProblem] = useState(false)
  const [retry, setRetry] = useState(0)
  const [busy, setBusy] = useState(false)
  const current = useRef<PageMarks | undefined>(undefined)
  useEffect(() => {
    let live = true
    if (typeof api.pageMarks !== 'function') return
    const read = pending.get(key) ?? api.pageMarks(id, version)
    void read.then(data => {
      if (!live) return
      current.current = data
      setMarks(data)
    }).catch(() => { if (live) setProblem(true) })
    return () => { live = false }
  }, [id, key, retry, version])

  function save(next: PageMarks) {
    current.current = next
    setMarks(next)
    setProblem(false)
    setBusy(true)
    const previous = pending.get(key)
    const write = async () => {
      if (previous) await previous.catch(() => undefined)
      return api.pageMarks(id, version, next)
    }
    const job = write()
    pending.set(key, job)
    void job.catch(() => {
      if (current.current === next) setProblem(true)
    }).finally(() => {
      if (pending.get(key) === job) pending.delete(key)
      if (current.current === next) setBusy(false)
    })
  }
  return <>
    {marks && <details>
      <summary className="cursor-pointer"><Text as="span" tone="muted" size="small">{marks.note ? t`Nota personale` : t`Aggiungi nota personale`}</Text></summary>
      <Textarea className="mt-2" maxLength={8000} value={marks.note} aria-label={t`Nota personale`}
        onChange={event => save({ ...marks, note: event.target.value })} />
      <Text size="small" tone="muted"><Trans>Nota e spunte restano su questo dispositivo, solo per questa versione. Sono escluse dall’esportazione.</Trans></Text>
    </details>}
    {busy && <span className="sr-only" role="status">…</span>}
    {problem && <Text as="div" role="alert" size="small" tone="destructive">
      {marks ? t`Salvataggio non riuscito. Riprova.` : t`Non riesco a leggere le annotazioni.`}
      <Button variant="ghost" size="sm" onClick={() => {
        if (marks) save(marks)
        else { setProblem(false); setRetry(n => n + 1) }
      }}><Trans>Riprova</Trans></Button>
    </Text>}
    <PageChecks.Provider value={marks ? {
      checks: marks.checks,
      toggle: (field, value) => save({ ...marks, checks: { ...marks.checks, [field]: value } })
    } : null}>{children}</PageChecks.Provider>
  </>
}
