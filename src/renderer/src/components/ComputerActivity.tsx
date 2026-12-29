// What a bot did on its computer, one line for each command with the sign of how it went. The exact
// words and what came back open under their own line (mockups approved on 29 December 2026).
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { api, useStore } from '../store'
import { useComputerSize } from '../lib/use-computer-size'
import { formatTime } from '../lib/i18n'
import { ipcErrorMessage } from '../lib/ipc-error'
import { activityDayGroups, activityRowModel, activityTitleText, isActivityError, type ActivityRowState } from '../lib/activity-row'
import { elapsedWords } from '../lib/activity-rows'
import { Code } from './ui/code'
import { JobSign, type JobState } from './ui/job-sign'
import { PanelAlert, PanelBody, PanelButton, PanelEmpty, PanelList, PanelRow, PanelTitle, PanelToggle, PanelWaiting } from './ui/side-panel'
import type { ActivityItem } from '../../../shared/types'
import { Text } from './ui/text'

const SIGN: Record<ActivityRowState, JobState> = { running: 'running', ok: 'done', error: 'failed', killed: 'cancelled', lost: 'unsure', expired: 'cancelled' }
const LIVE_REFRESH_MS = 1_500

export type ActivityFilter = 'all' | 'errors'

export function ComputerActivity({ agentId, active, filter, notice, onFilter, initial }: {
  agentId: string
  active: boolean
  /** what is wrong with the computer, above the list */
  notice?: ReactNode
  initial?: ActivityItem[]
  filter: ActivityFilter
  onFilter(filter: ActivityFilter): void
}) {
  const { t, i18n } = useLingui()
  const formatSize = useComputerSize()
  const [items, setItems] = useState<ActivityItem[] | null>(initial ?? null)
  const [failed, setFailed] = useState(false)
  const name = useStore((s) => s.agents.find((a) => a.id === agentId)?.name) ?? t`Bot`
  const [expanded, setExpanded] = useState<string | null>(null)
  const [output, setOutput] = useState<Record<string, string>>({})
  const ownerRef = useRef<string | null>(null)
  const expandedRef = useRef<string | null>(null)
  expandedRef.current = expanded
  const itemsRef = useRef<ActivityItem[]>([])
  itemsRef.current = items ?? []

  const load = useCallback(async () => {
    try {
      const r = await api.activityList(agentId)
      setFailed(false)
      setItems(r.items)
      if (r.owner) ownerRef.current = r.owner
    } catch {
      setFailed(true)
    }
  }, [agentId])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    const off = api.onEvent((e) => {
      if (e.type === 'computer-activity' && ownerRef.current !== null && e.ownerId === ownerRef.current) void load()
    })
    return off
  }, [load])

  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => {
      const id = expandedRef.current
      if (!id) return
      const item = itemsRef.current.find((x) => x.id === id)
      if (item?.source !== 'shell' || item.status !== 'running') return
      void api
        .activityOutput(agentId, id)
        .then((r) => setOutput((o) => ({ ...o, [id]: r.text })))
        .catch(() => undefined)
      void load()
    }, LIVE_REFRESH_MS)
    return () => clearInterval(timer)
  }, [active, agentId, load])

  const toggle = async (item: ActivityItem) => {
    if (expanded === item.id) {
      setExpanded(null)
      return
    }
    setExpanded(item.id)
    try {
      const r = await api.activityOutput(agentId, item.id)
      setOutput((o) => ({ ...o, [item.id]: r.text }))
    } catch (e) {
      setOutput((o) => ({ ...o, [item.id]: ipcErrorMessage(e) }))
    }
  }

  const errorCount = useMemo(() => (items ?? []).filter(isActivityError).length, [items])
  const only = filter === 'errors' && errorCount > 0
  const groups = useMemo(() => activityDayGroups(only ? (items ?? []).filter(isActivityError) : items ?? []), [items, only])
  const now = Date.now()

  const row = (item: ActivityItem): ReactNode => {
    const { title, by, state } = activityRowModel(item, agentId)
    const time = state === 'running' ? elapsedWords(now - item.startedAt, (m) => i18n._(m)) : formatTime(item.startedAt)
    const read = Object.prototype.hasOwnProperty.call(output, item.id)
    const words = activityTitleText(title, (m) => i18n.t(m))
    return <PanelRow key={item.id} testId="activity-row" state={state} mark={<JobSign sign={SIGN[state]} />} name={words} hint={words} onClick={() => void toggle(item)}
      when={<span className="tabular-nums">{by && <span data-testid="activity-author">{by}, </span>}{time}</span>}
      below={expanded === item.id && (
        <Code aCapo className="mb-2 ml-row-side mr-2 mt-hair max-h-56 border-0 bg-muted px-nav-inset py-2">
          {item.text}{'\n'}
          {item.source !== 'shell' && item.bytes !== null && item.bytes > 0 && <Text as="span" size="inherit" tone="muted" shrink={false}>{formatSize(item.bytes)}{'\n'}</Text>}
          {read ? (output[item.id] || item.source === 'shell') && <Text as="span" size="inherit" tone={state === 'error' ? 'destructive' : 'muted'} shrink={false}>{output[item.id] || t`Nessun testo in risposta`}{'\n'}</Text>
            : (item.source === 'shell' || item.status === 'error') && <Text as="span" size="inherit" tone="muted" shrink={false}><Trans>Caricamento…</Trans></Text>}
          {item.exitCode !== null && item.exitCode !== 0 && <Text as="span" size="inherit" tone="muted" shrink={false}><Trans>Codice di uscita {item.exitCode}</Trans></Text>}
        </Code>
      )} />
  }

  return (
    <PanelBody testId="computer-activity">
      {notice}
      {failed && <PanelAlert tone="bad" end={<PanelButton onClick={() => void load()}><Trans>Riprova</Trans></PanelButton>}><Trans>Non riesco a leggere i comandi</Trans></PanelAlert>}
      {!failed && items === null && <PanelWaiting label={t`Caricamento…`} />}
      {items?.length === 0 && <PanelEmpty><Trans>{name} non ha ancora usato il suo computer.</Trans></PanelEmpty>}
      {groups.map((g, i) => (
        <section key={g.key}>
          <PanelTitle end={i === 0 && errorCount > 0 && <PanelToggle pressed={only} testId="computer-activity-errors" onClick={() => onFilter(only ? 'all' : 'errors')}><Trans>Solo errori</Trans> · {errorCount}</PanelToggle>}>
            {typeof g.label === 'string' ? g.label : i18n.t(g.label)}
          </PanelTitle>
          <PanelList>{g.items.map(row)}</PanelList>
        </section>
      ))}
    </PanelBody>
  )
}
