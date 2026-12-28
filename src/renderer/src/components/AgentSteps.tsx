// The steps a bot really took in one job for a team, on the mockups approved on 27 December 2026.
// In short: the last one done and the one going on; a finished job is one line. What did not
// work is always in sight. Only what was done: nothing here is a forecast.
import { useEffect, useState, type ReactNode } from 'react'
import { useLingui } from '@lingui/react/macro'
import { markHiddenCharacters } from '../../../shared/hidden-characters'
import type { MemberWork, MemberWorkStep } from '../../../shared/types'
import { activityPhrase } from '../lib/activity'
import { api } from '../store'
import { PanelStep, PanelSteps, type StepSign } from './ui/side-panel'

type Shown = { step: MemberWorkStep; sign: StepSign }

/** A step without a result is going on only while the job is, and nothing after it has finished. */
export function signsOf(work: MemberWork, waiting: boolean): Shown[] {
  const lastDone = work.steps.findLastIndex((s) => s.doneAt !== null)
  return work.steps.map((step, i) => ({
    step,
    sign: step.failed ? 'failed' : step.doneAt !== null ? 'done' : !work.running || i < lastDone ? 'stopped' : waiting ? 'waiting' : 'running'
  }))
}

/** Which rows stay when the list is closed. */
export function inShort(rows: readonly Shown[], running: boolean): Shown[] {
  if (!running) return rows.filter((r) => r.sign !== 'done').slice(-3)
  const now = rows.findIndex((r) => r.sign === 'running' || r.sign === 'waiting')
  return now < 0 ? rows.slice(-1) : rows.slice(Math.max(0, now - 1))
}

/** The jobs of a bot for this team, read again whenever something moves and every few seconds while it works. */
export function useMemberWork(groupId: number, id: string, working: boolean, ...moved: unknown[]): { works: MemberWork[]; now: number } {
  const [works, setWorks] = useState<MemberWork[]>([])
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!working) return
    setNow(Date.now())
    const clock = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(clock)
  }, [working])
  const turn = working ? Math.floor(now / 3000) : 0
  useEffect(() => {
    let live = true
    void api.groupMemberWork(groupId, id).then((all) => { if (live) setWorks(all) }).catch(() => undefined)
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupId, id, working, turn, ...moved])
  return { works, now }
}

/** «2 min 9 s»; «adesso» until the first line of the job is written. */
export function useElapsed(): (startedAt: number | null | undefined, now: number) => string {
  const { t } = useLingui()
  return (startedAt, now) => {
    if (!startedAt) return t`adesso`
    const s = Math.max(0, Math.floor((now - startedAt) / 1000)), m = Math.floor(s / 60), h = Math.floor(m / 60)
    return h ? t`${h} h ${m % 60} min` : m ? t`${m} min ${s % 60} s` : t`${s} s`
  }
}

/** A step in words. The sign, or the time, already says that it is going on. */
export function useStepPhrase(): (row: Shown) => string {
  const { i18n } = useLingui()
  return ({ step, sign }) => {
    const words = markHiddenCharacters(i18n.t(activityPhrase(step, sign === 'done' ? 'past' : 'present', i18n.locale === 'en' ? 'en' : 'it')))
    return words.charAt(0).toUpperCase() + words.slice(1).replace(/…$/, '')
  }
}

export function AgentSteps({ work, waiting = false }: { work: MemberWork; waiting?: boolean }): ReactNode {
  const { t } = useLingui()
  const phrase = useStepPhrase()
  const [open, setOpen] = useState(false)
  const rows = signsOf(work, waiting)
  if (rows.length === 0) return null
  const short = inShort(rows, work.running)
  const total = rows.length
  const done = rows.filter((r) => r.sign === 'done').length
  const failed = rows.filter((r) => r.sign === 'failed').length
  const well = done === 1 ? t`1 passo fatto` : t`${done} passi fatti`
  const title = work.running
    ? [done > 0 || failed === 0 ? (done === 0 ? t`Primo passo` : well) : '', failed === 0 ? '' : failed === 1 ? t`1 non riuscito` : t`${failed} non riusciti`].filter(Boolean).join(' · ')
    : done === total ? (total === 1 ? well : t`${total} passi, tutti fatti`) : done === 1 ? t`1 passo fatto su ${total}` : t`${done} passi fatti su ${total}`
  const note: Partial<Record<StepSign, string>> = { failed: t`Non riuscito`, stopped: t`Interrotto`, waiting: t`Aspetta te` }
  const said: Record<StepSign, string> = { done: t`Fatto`, running: t`In corso`, waiting: t`Aspetta te`, failed: t`Non riuscito`, stopped: t`Interrotto` }
  return (
    <PanelSteps title={title} open={open} more={short.length < total ? (open ? t`Mostra meno` : t`Mostra tutti`) : undefined} onToggle={() => setOpen(!open)}>
      {(open ? rows : short).map((row) => <PanelStep key={rows.indexOf(row)} sign={row.sign} note={note[row.sign]} said={said[row.sign]}>{phrase(row)}</PanelStep>)}
    </PanelSteps>
  )
}
