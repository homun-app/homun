// The routines of all the bots, in the Library (mockups approved on 29 December 2026): the switch pauses
// them. They are written, changed and suggested in Settings, in the page that was already there.
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import type { RoutineInfo } from '../../../shared/types'
import type { PollDraft } from '../../../shared/types/routines'
import { formatDate } from '../lib/i18n'
import { ROUTINE_IDEAS } from '../lib/routine-ideas'
import { useRoutineWords } from '../lib/use-routine-words'
import { api, useStore } from '../store'
import { RoutineCalendar } from './RoutineCalendar'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from './ui/dropdown-menu'
import { ChevronLeft, ChevronRight, Ellipsis, RefreshCw } from './ui/glyphs'
import { PanelAlert, PanelButton, PanelIcon } from './ui/side-panel'
import { Switch } from './ui/switch'
import { Text } from './ui/text'
import { PageEmpty, PageGroup, PageIdea, PageIdeas, PageMark, PageRow } from './ui/wide-page'

export interface PreparedRoutine { agentId: string; value: PollDraft }

/** Every routine of the bots you have, and what they prepared in a chat. */
export function useLibraryRoutines(initial?: RoutineInfo[]): { rows: RoutineInfo[] | null; prepared: PreparedRoutine[]; failed: boolean; again(): Promise<void> } {
  const ids = useStore((s) => s.agents.filter((a) => !a.parentId && !a.archivedAt && !a.deletedAt).map((a) => a.id).join('\n'))
  // what was written in Settings is seen as soon as they close
  const settings = useStore((s) => s.settingsOpen)
  const [rows, setRows] = useState(initial ?? null)
  const [prepared, setPrepared] = useState<PreparedRoutine[]>([])
  const [failed, setFailed] = useState(false)
  const again = useCallback(async (): Promise<void> => {
    const mine = ids.split('\n').filter(Boolean)
    try {
      const all = await api.listRoutines()
      setRows(all.filter((r) => mine.includes(r.agent_id)))
      setFailed(false)
    } catch { setFailed(true) }
    const drafts = await Promise.all(mine.map(async (agentId) => ({ agentId, value: await api.settingsGet<PollDraft | null>(`routine.draft.${agentId}`, null).catch(() => null) })))
    setPrepared(drafts.filter((d): d is PreparedRoutine => !!d.value))
  }, [ids])
  useEffect(() => {
    if (settings) return
    void again()
    const clock = setInterval(() => void again(), 60_000)
    return () => clearInterval(clock)
  }, [again, settings])
  return { rows, prepared, failed, again }
}

const edit = (id: number): void => useStore.getState().editRoutine(id)

/** A routine on its row, with its switch. The question before it is deleted takes its place. */
export function RoutineLine({ routine: r, bot, again }: { routine: RoutineInfo; bot: string; again(): Promise<void> }): ReactNode {
  const { t } = useLingui()
  const { every, nextDay, trouble } = useRoutineWords()
  const [wrong, setWrong] = useState<'turn' | 'remove' | null>(null)
  const [removing, setRemoving] = useState(false)
  const turn = (): void => { setWrong(null); void api.updateRoutine(r.id, { enabled: r.enabled ? 0 : 1 }).then(again).catch(() => setWrong('turn')) }
  const remove = (): void => { setWrong(null); void api.deleteRoutine(r.id).then(() => { setRemoving(false); return again() }).catch(() => setWrong('remove')) }
  const issue = trouble(r)
  const says = issue ?? (r.waitingForBot ? t`Comincia quando ${bot} finisce` : r.paused_for_away && !r.enabled ? t`In pausa perché eri via`
    : r.enabled && r.next_run ? t`${every(r)}, la prossima ${nextDay(r.next_run)}` : every(r))
  if (wrong) return <PanelAlert tone="bad" end={<><PanelButton onClick={() => setWrong(null)}><Trans>Chiudi</Trans></PanelButton><PanelButton onClick={wrong === 'turn' ? turn : remove}><Trans>Riprova</Trans></PanelButton></>}><Trans>Non ho salvato la modifica</Trans></PanelAlert>
  if (removing) return <PanelAlert tone="care" end={<><PanelButton onClick={() => setRemoving(false)}><Trans>Annulla</Trans></PanelButton><PanelButton onClick={remove}><Trans>Elimina</Trans></PanelButton></>}><Trans>Vuoi eliminare «{r.title}»? Non si può annullare.</Trans></PanelAlert>
  return <PageRow testId="library-routine" dataId={String(r.id)} mark={<PageMark icon={RefreshCw} />} name={r.title} detail={`${bot} · ${says}`} tone={issue ? 'destructive' : 'muted'} hint={says} onClick={() => edit(r.id)}
    menu={<DropdownMenu>
      <DropdownMenuTrigger asChild><PanelIcon icon={Ellipsis} label={t`Altre azioni su ${r.title}`} /></DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => edit(r.id)}><Trans>Modifica</Trans></DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={() => setRemoving(true)}><Trans>Elimina</Trans></DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>}
    end={<Switch label={r.title} checked={!!r.enabled} onChange={turn} />} />
}

export function RoutineGroups({ rows, prepared, nameOf, again }: { rows: readonly RoutineInfo[]; prepared: readonly PreparedRoutine[]; nameOf(id: string): string; again(): Promise<void> }): ReactNode {
  const { t } = useLingui()
  const discard = (id: string): void => void api.settingsSet(`routine.draft.${id}`, null).then(again).catch(() => undefined)
  const on = rows.filter((r) => r.enabled), off = rows.filter((r) => !r.enabled)
  const line = (r: RoutineInfo): ReactNode => <RoutineLine key={r.id} routine={r} bot={nameOf(r.agent_id)} again={again} />
  return <>
    {prepared.length > 0 && <PageGroup title={t`Preparate in chat`}>{prepared.map(({ agentId, value }) => <PageRow key={agentId} testId="library-routine-prepared" mark={<PageMark icon={RefreshCw} />} name={value.title} detail={t`${nameOf(agentId)} · da controllare prima di farla partire`}
      end={<><PanelButton onClick={() => discard(agentId)}><Trans>Scarta</Trans></PanelButton><PanelButton onClick={() => useStore.getState().editRoutine({ draft: { agentId, value } })}><Trans>Controlla</Trans></PanelButton></>} />)}</PageGroup>}
    {on.length > 0 && <PageGroup title={t`Attive`}>{on.map(line)}</PageGroup>}
    {off.length > 0 && <PageGroup title={t`In pausa`}>{off.map(line)}</PageGroup>}
  </>
}

/** The week, and the routines that no day can hold. */
export function RoutineWeek({ rows }: { rows: RoutineInfo[] }): ReactNode {
  const { t } = useLingui()
  const [week, setWeek] = useState(0)
  const now = Date.now()
  const day = (n: number): string => formatDate(now + (week * 7 + n) * 86_400_000, { day: 'numeric', month: 'long' })
  const away = rows.filter((r) => r.enabled && !r.next_run)
  const [first, last] = [day(0), day(6)]
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-1">
        <Text as="span" weight="medium" className="flex-1">{t`${first} – ${last}`}</Text>
        <PanelIcon icon={ChevronLeft} label={t`Settimana precedente`} disabled={week === 0} onClick={() => setWeek(week - 1)} />
        <PanelIcon icon={ChevronRight} label={t`Settimana successiva`} onClick={() => setWeek(week + 1)} />
      </div>
      <RoutineCalendar rows={rows} now={now} week={week} onOpen={edit} />
      {away.map((r) => <Text key={r.id} size="small" tone="muted"><Trans>«{r.title}» parte quando succede qualcosa, quindi qui non c’è.</Trans></Text>)}
    </div>
  )
}

/** Nothing yet: what a routine is, and four already written. */
export function NoRoutines(): ReactNode {
  const { t, i18n } = useLingui()
  const ask = useStore((s) => s.editRoutine)
  return <>
    <PageEmpty testId="library-routines-empty" title={t`Nessuna routine`} end={<PanelButton primary onClick={() => ask('new')}><Trans>Nuova routine</Trans></PanelButton>}><Trans>Un lavoro che il bot fa da solo, agli orari che dici tu.</Trans></PageEmpty>
    <PageGroup title={t`Per cominciare`}>
      <PageIdeas>
        {ROUTINE_IDEAS.map((idea) => <PageIdea key={idea.id} testId={`routine-idea-${idea.id}`} icon={RefreshCw} name={i18n._(idea.title)} detail={i18n._(idea.detail)}
          onClick={() => ask({ idea: { title: i18n._(idea.title), prompt: i18n._(idea.prompt), trigger: idea.trigger } })} />)}
      </PageIdeas>
    </PageGroup>
  </>
}
