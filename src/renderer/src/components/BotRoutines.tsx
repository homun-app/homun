// The routines of a bot in its right column (mockups approved on 29 December 2026): a switch on every
// row, and inside each what it does, when, and how the last times went. They are written in Settings.
import { useEffect, useState, type ReactNode } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { describeTrigger } from '../../../shared/cron-human'
import type { RoutineInfo } from '../../../shared/types'
import { activityOutcome } from '../lib/activity-rows'
import type { BotJob } from '../lib/bot-jobs'
import { formatDate, formatTime } from '../lib/i18n'
import { jobSign } from '../lib/job-signs'
import { previewLines } from '../lib/page-view'
import { capital, useWhen } from '../lib/use-when'
import { api, useStore } from '../store'
import { Button } from './ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from './ui/dropdown-menu'
import { Ellipsis, Plus } from './ui/glyphs'
import { Icon } from './ui/icon'
import { JobSign } from './ui/job-sign'
import { PanelAlert, PanelBack, PanelBody, PanelButton, PanelEmpty, PanelFacts, PanelIcon, PanelList, PanelNote, PanelRow, PanelSearch, PanelStatus, PanelTitle, PanelWaiting } from './ui/side-panel'
import { Switch } from './ui/switch'

const TIMES = 5

export function BotRoutines({ agentId, name, jobs, onJob, initial }: { agentId: string; name: string; jobs: readonly BotJob[]; onJob(key: string): void; initial?: RoutineInfo[] }): ReactNode {
  const { t, i18n } = useLingui()
  const [rows, setRows] = useState(initial ?? null)
  const [failed, setFailed] = useState(false)
  const [unsaved, setUnsaved] = useState<RoutineInfo | null>(null)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<number | null>(null)
  const [removing, setRemoving] = useState(false)
  const read = (): Promise<void> => api.listRoutines(agentId).then((all) => { setRows(all); setFailed(false) }).catch(() => setFailed(true))
  useEffect(() => { void read() }, [agentId, jobs[0]?.key])
  const lang = i18n.locale === 'en' ? 'en' : 'it'
  const write = (): void => { useStore.getState().setSettingsTab('routine'); useStore.getState().setSettingsOpen(true) }
  const turn = (r: RoutineInfo): void => {
    setUnsaved(null)
    void api.updateRoutine(r.id, { enabled: r.enabled ? 0 : 1 }).then(read).catch(() => setUnsaved(r))
  }
  const every = (r: RoutineInfo): string => capital(describeTrigger(r.trigger ?? null, r.schedule, lang))
  const times = (r: RoutineInfo): BotJob[] => jobs.filter((j) => j.from.kind === 'routine' && j.from.id === r.id)
  const wrongOf = (r: RoutineInfo): string | null => {
    if (r.priceIssues) return t`Ultima lettura con dati mancanti, discordanti o oltre il limite. Verifica il listino.`
    if (r.pollFailures) return r.trigger?.type === 'folder_watch' ? t`Controllo non riuscito. Verifica la cartella e i permessi del bot.`
      : r.pollFailures >= 5 ? t`5 chiamate fallite. Controlla il connettore prima di riattivare la routine.` : t`L’ultimo controllo non è riuscito.`
    const last = times(r).find((j) => j.group === 'done')
    return last && jobSign(last) === 'failed' ? t`L’ultima volta non è riuscita` : null
  }
  const line = (r: RoutineInfo): { text: string; failing?: boolean; waiting?: boolean } => {
    const wrong = wrongOf(r)
    if (wrong) return { text: wrong, failing: true }
    if (r.waitingForBot) return { text: t`Comincia quando ${name} finisce` }
    if (r.enabled) return { text: every(r) }
    if (r.paused_for_away) return { text: t`Ferma finché non torni` }
    if (r.provenance === 'agent' && !r.last_run) return { text: t`Proposta da ${name}. ${every(r)}`, waiting: true }
    return { text: t`${every(r)}, in pausa` }
  }
  const nextOf = (r: RoutineInfo): string | null => {
    if (!r.enabled) return r.paused_for_away ? t`Quando torni` : t`In pausa`
    if (r.waitingForBot) return t`Quando ${name} finisce`
    if (!r.next_run) return r.trigger ? t`Quando succede` : null
    const day = new Date(r.next_run).toDateString(), time = formatTime(r.next_run)
    if (day === new Date().toDateString()) return t`Oggi alle ${time}`
    if (day === new Date(Date.now() + 86_400_000).toDateString()) return t`Domani alle ${time}`
    return t`${formatDate(r.next_run, { weekday: 'long', day: 'numeric', month: 'long' })} alle ${time}`
  }
  const notSaved = unsaved && <PanelAlert tone="bad" end={<PanelButton onClick={() => turn(unsaved)}><Trans>Riprova</Trans></PanelButton>}><Trans>Non ho salvato la modifica</Trans></PanelAlert>

  const one = rows?.find((r) => r.id === open)
  if (one) return <InsideRoutine routine={one} runs={times(one).slice(0, TIMES)} every={every(one)} next={nextOf(one)} wrong={wrongOf(one)} notSaved={notSaved} onJob={onJob} onTurn={() => turn(one)} onBack={() => { setOpen(null); setRemoving(false) }}
    removing={removing} onRemoving={setRemoving} onRemove={() => void api.deleteRoutine(one.id).then(() => { setOpen(null); setRemoving(false); return read() }).catch(() => setUnsaved(one))} />

  const q = query.trim().toLowerCase()
  const found = (rows ?? []).filter((r) => !q || r.title.toLowerCase().includes(q))
  return <>
    <PanelSearch label={t`Cerca nelle routine`} value={query} onChange={setQuery}><PanelIcon icon={Plus} label={t`Nuova routine`} testId="bot-routine-new" onClick={write} /></PanelSearch>
    <PanelBody testId="bot-routines">
      {notSaved}
      {failed && rows === null ? <PanelAlert tone="bad" end={<PanelButton onClick={() => void read()}><Trans>Riprova</Trans></PanelButton>}><Trans>Non riesco a leggere le routine</Trans></PanelAlert>
        : rows === null ? <PanelWaiting label={t`Caricamento…`} />
        : rows.length === 0 ? <PanelEmpty end={<PanelButton onClick={write}><Trans>Nuova routine</Trans></PanelButton>}><Trans>Una routine fa partire un lavoro da sola: ogni mattina, ogni lunedì, quando arriva un file.</Trans></PanelEmpty>
        : found.length === 0 ? <PanelEmpty end={<PanelButton onClick={() => setQuery('')}><Trans>Cancella la ricerca</Trans></PanelButton>}><Trans>Nessuna routine con «{query.trim()}».</Trans></PanelEmpty>
        : <PanelList>{found.map((r) => {
          const { text, ...tone } = line(r)
          return <PanelRow key={r.id} testId="bot-routine" tall name={r.title} detail={text} hint={text} {...tone} onClick={() => setOpen(r.id)} end={<Switch label={r.title} checked={!!r.enabled} onChange={() => turn(r)} />} />
        })}</PanelList>}
    </PanelBody>
  </>
}

function InsideRoutine({ routine: r, runs, every, next, wrong, notSaved, removing, onRemoving, onRemove, onJob, onTurn, onBack }: {
  routine: RoutineInfo; runs: readonly BotJob[]; every: string; next: string | null; wrong: string | null; notSaved: ReactNode
  removing: boolean; onRemoving(on: boolean): void; onRemove(): void; onJob(key: string): void; onTurn(): void; onBack(): void
}): ReactNode {
  const { t, i18n } = useLingui()
  const when = useWhen()
  const at = (n: number): string => {
    const day = new Date(n).toDateString(), time = formatTime(n)
    return day === new Date().toDateString() ? t`oggi, ${time}` : day === new Date(Date.now() - 86_400_000).toDateString() ? t`ieri, ${time}` : when(n)
  }
  const edit = (): void => useStore.getState().editRoutine(r.id)
  return <>
    <PanelBack name={r.title} label={t`Torna all’elenco`} onBack={onBack}>
      <Switch label={r.title} checked={!!r.enabled} onChange={onTurn} />
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="ghost" size="sm" icon className="size-chip" aria-label={t`Altre azioni su ${r.title}`} title={t`Altre azioni`}><Icon icon={Ellipsis} /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={edit}><Trans>Modifica</Trans></DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => onRemoving(true)}><Trans>Elimina</Trans></DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </PanelBack>
    <PanelBody testId="bot-routine-inside">
      {notSaved}
      {removing && <PanelAlert tone="care" end={<><PanelButton onClick={() => onRemoving(false)}><Trans>Annulla</Trans></PanelButton><PanelButton onClick={onRemove}><Trans>Elimina</Trans></PanelButton></>}><Trans>Vuoi eliminare «{r.title}»? Non si può annullare.</Trans></PanelAlert>}
      {wrong && <PanelAlert tone="bad">{wrong}</PanelAlert>}
      <PanelFacts text={r.prompt} rows={[{ label: t`Quando`, value: every }, next !== null && { label: t`Prossima`, value: next }]} />
      <section>
        <PanelTitle><Trans>Ultime volte</Trans></PanelTitle>
        {runs.length === 0 && <PanelNote row><Trans>Non è ancora partita.</Trans></PanelNote>}
        <PanelList>{runs.map((j) => {
          const sign = jobSign(j)
          const said = j.row.summary ? previewLines(j.row.summary, '', 1)[0] : undefined
          return <PanelRow key={j.key} testId="bot-routine-run" mark={<JobSign sign={sign} />} bad={sign === 'failed'}
            name={sign === 'done' ? said ?? t`Fatto` : activityOutcome(j.row, (m) => i18n._(m)).text} when={at(j.group === 'done' ? j.row.at : j.row.startedAt)} onClick={() => onJob(j.key)} />
        })}</PanelList>
      </section>
    </PanelBody>
    <PanelStatus end={<PanelButton onClick={edit}><Trans>Modifica</Trans></PanelButton>} />
  </>
}
