// The steps a bot really took in one job, on the mockups approved on 29 December 2026. While it works,
// the last ones and the one going on; a finished job is one line. What did not work is always in
// sight. Only what was done: nothing here is a forecast.
import { useEffect, useState, type ReactNode } from 'react'
import { useLingui } from '@lingui/react/macro'
import { markHiddenCharacters } from '../../../shared/hidden-characters'
import type { MemberWork, MemberWorkStep } from '../../../shared/types'
import { activityPhrase } from '../lib/activity'
import { api } from '../store'
import { PanelStep, PanelSteps, type StepSign } from './ui/side-panel'

type Shown = { step: MemberWorkStep; sign: StepSign }
interface Line { text: string; sign: StepSign; times: number }

/** A step without a result is going on only while the job is, and nothing after it has finished. */
export function signsOf(work: MemberWork, waiting: boolean): Shown[] {
  const lastDone = work.steps.findLastIndex((s) => s.doneAt !== null)
  return work.steps.map((step, i) => ({
    step,
    sign: step.failed ? 'failed' : step.doneAt !== null ? 'done' : step.stopped || !work.running || i < lastDone ? 'stopped' : waiting ? 'waiting' : 'running'
  }))
}

/** The same thing done twice in a row is one line. */
export function joined(lines: ReadonlyArray<Pick<Line, 'text' | 'sign'>>): Line[] {
  const out: Line[] = []
  for (const { text, sign } of lines) {
    const last = out.at(-1)
    if (last && last.text === text && last.sign === sign) last.times++
    else out.push({ text, sign, times: 1 })
  }
  return out
}

/** Which lines stay when the list is closed: at work the last ones, afterwards only what did not work. */
export function inShort(lines: readonly Line[], working: boolean): Line[] {
  return working ? lines.slice(-3) : lines.filter((l) => l.sign === 'failed' || l.sign === 'stopped').slice(-3)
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
    return h ? (m % 60 ? t`${h} h ${m % 60} min` : t`${h} h`) : m ? (s % 60 ? t`${m} min ${s % 60} s` : t`${m} min`) : t`${s} s`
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
  const elapsed = useElapsed()
  const [open, setOpen] = useState(false)
  const rows = signsOf(work, waiting)
  if (rows.length === 0) return null
  const working = work.running && !waiting
  const lines = joined(rows.map((row) => ({ text: phrase(row), sign: row.sign })))
  const short = inShort(lines, working)
  const total = rows.length
  const done = rows.filter((r) => r.sign === 'done').length
  const failed = rows.filter((r) => r.sign === 'failed').length
  const well = done === 1 ? t`1 passo fatto` : t`${done} passi fatti`
  const time = !work.running && work.startedAt && work.endedAt && work.endedAt - work.startedAt >= 1000 ? elapsed(work.startedAt, work.endedAt) : null
  const all = total === 1 ? t`1 passo` : t`${total} passi`
  const title = working || done < total
    ? [done > 0 || failed === 0 ? well : '', failed === 0 ? '' : failed === 1 ? t`1 non riuscito` : t`${failed} non riusciti`].filter(Boolean).join(', ')
    : time ? `${all}, ${time}` : well
  const note: Partial<Record<StepSign, string>> = { failed: t`Non riuscito`, stopped: t`Interrotto` }
  const said: Record<StepSign, string> = { done: t`Fatto`, running: t`In corso`, waiting: t`Aspetta te`, failed: t`Non riuscito`, stopped: t`Interrotto`, next: t`Da fare` }
  return (
    <PanelSteps title={(working && short.length === lines.length) || (waiting && done + failed === 0) ? undefined : title} open={open} onToggle={() => setOpen(!open)}>
      {(open ? lines : short).map((line, i) => <PanelStep key={i} sign={line.sign} note={note[line.sign]} said={said[line.sign]}>{line.times > 1 ? t`${line.text}, ${line.times} volte` : line.text}</PanelStep>)}
    </PanelSteps>
  )
}
