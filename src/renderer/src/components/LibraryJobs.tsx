// The jobs of all the bots, in the Library (mockups approved on 29 December 2026): who, and how it went,
// in one sentence. A click opens the job in the column on the right, and from there its chat.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { markHiddenCharacters } from '../../../shared/hidden-characters'
import type { ApprovalsCenterRow, GlobalActivityData } from '../../../shared/types'
import { Bot } from '../bot/Bot'
import { useBotInfo } from '../bot/use-bot'
import { activityPhrase } from '../lib/activity'
import { activityDurationMs, activityOutcome, durationWords, elapsedWords } from '../lib/activity-rows'
import { formatTime } from '../lib/i18n'
import { rowSign } from '../lib/job-signs'
import { libraryJobs, type LibraryJob } from '../lib/library-jobs'
import { requestText } from '../lib/ui-text'
import { capital, useWhen } from '../lib/use-when'
import { api, useStore } from '../store'
import { BotScreen } from './BotScreen'
import { DetailColumn } from './ui/detail-column'
import { JobSign, type JobState } from './ui/job-sign'
import { PanelAlert, PanelButton, PanelFacts, PanelStatus } from './ui/side-panel'
import { Text } from './ui/text'
import { PageRow } from './ui/wide-page'
import { useBrowser } from './TeamColumn'

const EVERY = 20_000

/** The jobs, read while the Library is open and again whenever a bot changes what it is doing. */
export function useLibraryJobs(initial?: GlobalActivityData): { jobs: LibraryJob[]; read: boolean; failed: boolean; again(): void } {
  const agents = useStore((s) => s.agents)
  const approvals = useStore((s) => s.approvalsAll)
  const [data, setData] = useState(initial ?? null)
  const [failed, setFailed] = useState(false)
  const again = useCallback(() => { void api.activityGlobal(300, true).then((all) => { setData(all); setFailed(false) }).catch(() => setFailed(true)) }, [])
  const busy = agents.map((a) => a.id + a.status).join()
  useEffect(() => {
    again()
    const clock = setInterval(again, EVERY)
    return () => clearInterval(clock)
  }, [again, busy])
  const jobs = useMemo(() => data === null ? [] : libraryJobs(data, agents.filter((a) => !a.parentId && !a.archivedAt && !a.deletedAt), new Set(approvals.flatMap((r) => r.squad ? [r.squad.id] : []))), [data, agents, approvals])
  return { jobs, read: data !== null, failed, again }
}

const requestOf = (j: LibraryJob, approvals: readonly ApprovalsCenterRow[]): ApprovalsCenterRow | undefined =>
  j.group === 'waiting' ? approvals.find((r) => j.team ? r.squad?.id === j.team.id : j.now && r.botId === j.agentId && !r.squad) : undefined

/** Who does it, and what it is doing, asks or did, in words. */
export function useJobWords(): { who(j: LibraryJob): string; says(j: LibraryJob): string; line(j: LibraryJob): string } {
  const { t, i18n } = useLingui()
  const agents = useStore((s) => s.agents)
  const approvals = useStore((s) => s.approvalsAll)
  const activity = useStore((s) => s.activity)
  const lang = i18n.locale === 'en' ? 'en' : 'it'
  const who = (j: LibraryJob): string => j.team?.name ?? agents.find((a) => a.id === j.agentId)?.name ?? ''
  const says = (j: LibraryJob): string => {
    if (j.group === 'waiting') {
      const request = requestOf(j, approvals)
      return request ? markHiddenCharacters(requestText(request, lang)) : t`Aspetta una tua risposta`
    }
    if (j.group === 'working') return !j.now ? t`In coda, comincia dopo` : j.team ? t`La squadra è al lavoro` : capital(i18n.t(activityPhrase(activity[j.agentId ?? ''] ?? null, 'present', lang))).replace(/…$/, '')
    if (j.row.status === 'cancelled' && j.stoppedByYou) return t`L’hai fermato tu`
    if ((j.row.status === 'done' || (j.row.status === 'failed' && j.row.reason !== 'unverified')) && j.said) return j.said
    return activityOutcome(j.row, (m) => i18n._(m)).text
  }
  return { who, says, line: (j) => j.from === 'routine' ? t`${who(j)}, da una routine · ${says(j)}` : `${who(j)} · ${says(j)}` }
}

const signOf = (j: LibraryJob): JobState => j.group === 'working' && !j.now ? 'queued' : rowSign(j.row)

export function JobRow({ job: j, on, onClick }: { job: LibraryJob; on: boolean; onClick(): void }): ReactNode {
  const { i18n } = useLingui()
  const { line } = useJobWords()
  return <PageRow testId="library-job" dataId={j.key} state={j.row.status} mark={<JobSign sign={signOf(j)} />} name={j.title} detail={line(j)} tone={j.group === 'waiting' ? 'waiting' : 'muted'} hint={j.title} on={on} onClick={onClick}
    when={j.group === 'done' ? formatTime(j.row.at) : j.row.startedAt > 0 ? elapsedWords(Date.now() - j.row.startedAt, (m) => i18n._(m)) : undefined} />
}

export function JobColumn({ job: j, onClose }: { job: LibraryJob; onClose(): void }): ReactNode {
  const { t, i18n } = useLingui()
  const when = useWhen()
  const { who, says } = useJobWords()
  const info = useBotInfo(j.agentId ?? '')
  const request = useStore((s) => requestOf(j, s.approvalsAll))
  const running = useBrowser(j.agentId ?? '') && j.now && !j.team && j.group === 'working'
  const sign = signOf(j)
  const over = j.group === 'done'
  const moment = (at: number): string => {
    const day = new Date(at).toDateString(), time = formatTime(at)
    return day === new Date().toDateString() ? t`oggi alle ${time}` : day === new Date(Date.now() - 86_400_000).toDateString() ? t`ieri alle ${time}` : t`${when(at)} alle ${time}`
  }
  const long = activityDurationMs(j.row)
  const chat = (): void => {
    const s = useStore.getState()
    if (j.team) { s.openGroup(j.team.id, j.team.message); return }
    if (!j.agentId) return
    const entry = /\/chat:(\d+)$/.exec(j.key)?.[1]
    void s.select(j.agentId, entry ? Number(entry) : undefined)
    if (j.row.taskId !== null) useStore.getState().openTask(j.row.taskId)
  }
  const answer = (): void => request ? useStore.getState().setApprovalsOpen(true, request.approvalId) : chat()
  return (
    <DetailColumn testId="library-job-column" titolo={j.title} chiudi={t`Chiudi la colonna`} onClose={onClose} foot={<PanelStatus end={<>
      <PanelButton data-testid="library-job-chat" onClick={chat}><Trans>Apri la chat</Trans></PanelButton>
      {j.group === 'waiting' && <PanelButton primary data-testid="library-job-answer" onClick={answer}><Trans>Rispondi</Trans></PanelButton>}
    </>} />}>
      <div className="flex items-center gap-2">
        {info && !j.team && <Bot family={info.avatar.family} color={info.avatar.color} primary={info.avatar.primary} state="idle" size={20} still />}
        <Text as="span" truncate className="flex-1">{who(j)}</Text>
        <JobSign sign={sign} />
        {over && <Text as="span" size="small" shrink={false} tone={sign === 'failed' ? 'destructive' : 'muted'}>{sign === 'failed' ? t`Non riuscito` : when(j.row.at)}</Text>}
      </div>
      {running && j.agentId && <BotScreen agentId={j.agentId} />}
      {sign === 'failed' ? <PanelAlert tone="bad">{says(j)}</PanelAlert>
        : sign === 'unsure' ? <PanelAlert tone="care"><Trans>L’azione potrebbe essere già avvenuta. Controlla prima di ripeterla.</Trans></PanelAlert>
        : <Text shrink={false} className="wrap-anywhere">{says(j)}</Text>}
      {sign === 'unsure' && j.said && <Text shrink={false} className="wrap-anywhere">{j.said}</Text>}
      <PanelFacts flat rows={[
        j.row.startedAt > 0 && { label: t`Cominciato`, value: moment(j.row.startedAt) },
        over && long !== null && { label: t`Durata`, value: durationWords(long, (m) => i18n._(m)) ?? t`Meno di un minuto` },
        { label: t`Da`, value: j.from === 'routine' ? t`Routine` : j.from === 'bot' ? t`Un altro bot` : t`Te` }
      ]} />
    </DetailColumn>
  )
}
