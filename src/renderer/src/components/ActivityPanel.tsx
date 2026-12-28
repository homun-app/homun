// «Attività» (approved mockup of 27 December 2026): the list page (ListPage,
// `page` wide) — the search, the segmented filter on the right, the groups
// «Aspetta te» · «In corso» · by day, and the rows as ListRow: the face (24),
// the title, the outcome sentence, the time on the right. A click opens the
// column on the right (who, the summary, the facts, «Apri la chat»); its
// button opens the bot's chat on the job, as the click did before.
// The ‹ at the left is the discreet way back to the chat (the sidebar closes
// the page too). `activityInitial` is for the tests without effects.
import { useEffect, useState } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { msg } from '@lingui/core/macro'
import type { MessageDescriptor } from '@lingui/core'
import { TriangleAlert } from 'lucide-react'
import { api, useStore } from '../store'
import { useBotInfo } from '../bot/use-bot'
import {
  activityRows, activityGroups, activityOutcome, activitySide, activityFacts,
  type ActivityFilter, type ActivityRow
} from '../lib/activity-rows'
import type { GlobalActivityData } from '../../../shared/types'
import { Avatar } from './ui/avatar'
import { Button } from './ui/button'
import { DetailColumn } from './ui/detail-column'
import { EmptyState } from './ui/empty-state'
import { Icon } from './ui/icon'
import { ListGroup } from './ui/list-group'
import { ListPage } from './ui/list-page'
import { ListRow } from './ui/list-row'
import { Notice } from './ui/notice'
import { ReviewDetails } from './ui/review'
import { Row } from './ui/row'
import { SearchField } from './ui/search-field'
import { Segmented } from './ui/segmented'
import { Text } from './ui/text'

const FILTER_LABELS: Record<ActivityFilter, MessageDescriptor> = {
  all: msg`Tutti`,
  mine: msg`Da te`,
  routines: msg`Routine`,
  failed: msg`Non riusciti`
}

/** Who does the job: its bot and a face that is alive while it works (the same in the row and in the column). */
function useBotFace(row: ActivityRow) {
  const agents = useStore((s) => s.agents)
  const agent = agents.find((a) => a.id === row.agentId)
  const info = useBotInfo(row.agentId)
  const alive = row.status === 'running' || row.status === 'waiting'
  const live = info?.state === 'thinking' || info?.state === 'speaking' || info?.state === 'listening' ? info.state : 'thinking'
  if (!agent || !info) return null
  const face = (): React.ReactNode => (
    <Avatar family={info.avatar.family} color={info.avatar.color} state={alive ? live : 'idle'} label={agent.name} title={agent.name} track={false} dimmed={info.dimmed} />
  )
  return { agent, face }
}

/** Una riga dell'Attività: il volto, il titolo, l'esito e l'ora. The name of the bot is the accessible name of the face, its text at the pointer, and the title when the job has none. */
function ActivityListRow({ row, onOpen }: { row: ActivityRow; onOpen(row: ActivityRow): void }) {
  const { i18n } = useLingui()
  const who = useBotFace(row)
  if (!who) return null
  const outcome = activityOutcome(row, (m) => i18n._(m))
  return (
    <ListRow
      segno={who.face()}
      titolo={row.title !== '' ? row.title : who.agent.name}
      sottotitolo={<Text as="span" size="inherit" tone={outcome.tone}>{outcome.text}</Text>}
      metadato={activitySide(row, (m) => i18n._(m))}
      below={row.reason === 'unverified' ? (
        <Text as="span" size="small" tone="waiting"><Trans>L’azione potrebbe essere già avvenuta. Verifica prima di ripeterla.</Trans></Text>
      ) : undefined}
      onClick={() => onOpen(row)}
    />
  )
}

/** The right column: who, the summary, the facts and «Apri la chat». The steps and the cost of the mockup are not here: the engine does not send them. */
export function ActivityColumn({ row, onClose, onOpenChat }: { row: ActivityRow; onClose(): void; onOpenChat(row: ActivityRow): void }) {
  const { t, i18n } = useLingui()
  const who = useBotFace(row)
  if (!who) return null
  const outcome = activityOutcome(row, (m) => i18n._(m))
  const facts = activityFacts(row, (m) => i18n._(m))
  return (
    <DetailColumn titolo={row.title !== '' ? row.title : who.agent.name} chiudi={t`Chiudi la colonna`} onClose={onClose} testId="activity-detail">
      <Row gap="tight">
        {who.face()}
        <Text size="body" shrink={false}>{who.agent.name}</Text>
      </Row>
      {row.summary && <Text size="chat" className="wrap-anywhere">{row.summary}</Text>}
      {(row.status !== 'done' || !row.summary) && <Text size="chat" tone={outcome.tone}>{outcome.text}</Text>}
      {row.reason === 'unverified' && (
        <Notice tone="warning"><Trans>L’azione potrebbe essere già avvenuta. Verifica prima di ripeterla.</Trans></Notice>
      )}
      {facts.length > 0 && <ReviewDetails lines rows={facts} />}
      <Row gap="tight">
        <Button variant="secondary" size="sm" onClick={() => onOpenChat(row)}><Trans>Apri la chat</Trans></Button>
      </Row>
    </DetailColumn>
  )
}

export function ActivityPanel({ activityInitial }: { activityInitial?: GlobalActivityData } = {}) {
  const { t, i18n } = useLingui()
  const activityOpen = useStore((s) => s.activityOpen)
  const setActivityOpen = useStore((s) => s.setActivityOpen)
  const select = useStore((s) => s.select)
  const openTask = useStore((s) => s.openTask)
  const [filter, setFilter] = useState<ActivityFilter>('all')
  const [query, setQuery] = useState('')
  const [data, setData] = useState<GlobalActivityData | null>(activityInitial ?? null)
  // an RPC that fails is not «no job»: the error says so, with Retry — never the empty state in silence
  const [failed, setFailed] = useState(false)
  // the open row, by key: it survives the reload (every 15 s) and follows its job
  const [openKey, setOpenKey] = useState<string | null>(null)
  const load = (): void => {
    void api.activityGlobal(300).then((d) => { setData(d); setFailed(false) }).catch(() => setFailed(true))
  }
  useEffect(() => {
    if (!activityOpen) return
    load()
    const timer = setInterval(load, 15_000)
    return () => clearInterval(timer)
  }, [activityOpen])

  const agents = useStore(s => s.agents)
  if (!activityOpen) return null
  const visibleAgents = new Set(agents.map(agent => agent.id))
  const rows = data ? activityRows(data, filter, query).filter(row => visibleAgents.has(row.agentId)) : []
  const groups = activityGroups(rows)
  const selected = openKey === null ? null : rows.find(r => r.key === openKey) ?? null
  const search = query.trim()
  const filtra = filter !== 'all' || search !== ''

  // no job at all: nothing to search or to filter
  const bare = !failed && data !== null && rows.length === 0 && !filtra

  // «Apri la chat»: the bot's chat on its job, and the page closes (what the click did before the column)
  const openChat = (row: ActivityRow): void => {
    void select(row.agentId)
    if (row.taskId !== null) openTask(row.taskId)
    setActivityOpen(false)
  }

  return (
    <ListPage
      testId="activity-panel"
      titolo={t`Attività`}
      indietro={{ onClick: () => setActivityOpen(false), label: t`Torna alla chat` }}
      ricerca={bare ? undefined : <SearchField value={query} onChange={setQuery} placeholder={t`Cerca nei lavori`} ariaLabel={t`Cerca nei lavori`} testId="activity-search" className="min-w-0 flex-1" />}
      vista={bare ? undefined :
        <Segmented<ActivityFilter>
          label={t`Filtro`}
          value={filter}
          onChange={setFilter}
          testId="activity-filter"
          options={(Object.keys(FILTER_LABELS) as ActivityFilter[]).map((f) => ({ value: f, label: i18n.t(FILTER_LABELS[f]), testId: `activity-filter-${f}` }))}
        />
      }
      panel={selected ? <ActivityColumn row={selected} onClose={() => setOpenKey(null)} onOpenChat={openChat} /> : undefined}
      contentClassName="flex flex-col gap-5"
    >
      {failed && (
        <Notice
          icon={<Icon icon={TriangleAlert} />}
          tone="destructive"
          testId="activity-error"
          action={<Button variant="secondary" size="sm" onClick={load}><Trans>Riprova</Trans></Button>}
        >
          <Trans>Non riesco a leggere le attività</Trans>
        </Notice>
      )}
      {!failed && data === null ? (
        <Text size="small" tone="muted" shrink={false}><Trans>caricamento…</Trans></Text>
      ) : data !== null && rows.length === 0 ? (
        filtra
          ? (search !== ''
              ? <EmptyState titolo={t(msg`Nessun lavoro contiene «${search}»`)} frase={t`Prova con altre parole.`} testId="activity-empty" />
              : <EmptyState titolo={t`Nessun lavoro con questo filtro`} frase={t`Scegli «Tutti» per vedere gli altri lavori.`} testId="activity-empty" />)
          : <EmptyState titolo={t`Ancora nessun lavoro`} frase={t`I compiti dei bot e le loro routine finiscono qui.`} testId="activity-empty" />
      ) : data !== null ? (
        groups.map(({ key, label, items }) => (
          <ListGroup key={key} inset titolo={typeof label === 'string' ? label : i18n._(label)}>
            {items.map(row => <ActivityListRow key={row.key} row={row} onOpen={(r) => setOpenKey(r.key)} />)}
          </ListGroup>
        ))
      ) : null}
    </ListPage>
  )
}
