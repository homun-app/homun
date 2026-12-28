import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { Loader2, XCircle } from 'lucide-react'
import { api } from '../store'
import { useComputerSize } from '../lib/use-computer-size'
import { ipcErrorMessage } from '../lib/ipc-error'
import { dayKeyOf, activityDayGroups, activityRowModel, activityStateWord, activityTitleText, isActivityError, type ActivityRowState } from '../lib/activity-row'
import { Button } from './ui/button'
import { FilterChipsInterruttore } from './ui/filter-chips'
import { Notice } from './ui/notice'
import { PageColumn } from './ui/page-shell'
import { Code } from './ui/code'
import { TechDetails } from './ui/tech-details'
import { FlatList, FlatRow } from './ui/flat-list'
import type { ActivityItem } from '../../../shared/types'
import { Text } from './ui/text'

const LIVE_REFRESH_MS = 1_500

export type ActivityFilter = 'all' | 'errors'

export function ComputerActivity({ agentId, active, filter, footer, onFilter }: {
  agentId: string
  active: boolean
  footer?: React.ReactNode
  filter: ActivityFilter
  onFilter(filter: ActivityFilter): void
}) {
  const { t, i18n } = useLingui()
  const formatSize = useComputerSize()
  const [items, setItems] = useState<ActivityItem[]>([])
  const [error, setError] = useState('')
  const [expanded, setExpanded] = useState<string | null>(null)
  const [output, setOutput] = useState<Record<string, string>>({})
  const ownerRef = useRef<string | null>(null)
  const expandedRef = useRef<string | null>(null)
  expandedRef.current = expanded
  const itemsRef = useRef<ActivityItem[]>([])
  itemsRef.current = items

  const load = useCallback(async () => {
    try {
      const r = await api.activityList(agentId)
      setError('')
      setItems(r.items)
      if (r.owner) ownerRef.current = r.owner
    } catch (e) {
      setError(ipcErrorMessage(e))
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

  const errorCount = useMemo(() => items.filter(isActivityError).length, [items])
  const groups = useMemo(
    () => activityDayGroups(filter === 'errors' && errorCount > 0 ? items.filter(isActivityError) : items),
    [items, filter, errorCount]
  )

  const commands = groups.flatMap((group) => group.items.filter((item) => item.source === 'shell').map((item) => item.text))

  const stateLabel = (state: ActivityRowState) => {
    if (state === 'ok') return t`Riuscito`
    if (state === 'error') return <Text as="span" size="small" tone="destructive"><Trans>Non riuscito</Trans></Text>
    if (state === 'running') return (
      <span className="inline-flex items-center gap-1 align-top">
        <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden="true" /><Trans>In corso</Trans>
      </span>
    )
    const word = activityStateWord(state)
    return word && i18n.t(word.label)
  }

  return (
    <div className="flex h-full flex-col">
      {error && (
        <PageColumn inset="panel">
          <Notice tone="destructive" icon={<XCircle className="size-4" aria-hidden="true" />}
            action={<Button variant="secondary" onClick={() => void load()}><Trans>Riprova</Trans></Button>}>
            {error}
          </Notice>
        </PageColumn>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto scroll-thin [scrollbar-gutter:stable]">
        <PageColumn inset="panel-scroll" className="flex flex-col gap-3 pb-5">
          {items.length === 0 && !error && (
            <Text size="small" tone="muted" className="py-8 text-center">
              <Trans>Il bot non ha ancora usato il suo computer.</Trans>
            </Text>
          )}
          {errorCount > 0 && (
            <FilterChipsInterruttore variant="quiet" className="-mb-2 self-end" active={filter === 'errors'} count={errorCount} testId="computer-activity-errors"
              onToggle={() => onFilter(filter === 'errors' ? 'all' : 'errors')}>
              <Trans>Errori</Trans>
            </FilterChipsInterruttore>
          )}
          {groups.map((g) => (
            <div key={g.key} className="flex flex-col gap-section-head">
              {(groups.length > 1 || Number(g.key) !== dayKeyOf(Date.now())) && (
                <Text size="caption" tone="muted" weight="medium" shrink={false}>{typeof g.label === 'string' ? g.label : i18n.t(g.label)}</Text>
              )}
              <FlatList bleed>
                {g.items.map((item) => {
                  const row = activityRowModel(item, agentId)
                  const outputRead = Object.prototype.hasOwnProperty.call(output, item.id)
                  return (
                    <div key={item.id}>
                      <FlatRow
                        testId="activity-row"
                        inset
                        className="gap-5"
                        onClick={() => void toggle(item)}
                        title={<Text as="span" size="chat" className="block truncate font-normal">{activityTitleText(row.title, (m) => i18n.t(m))}</Text>}
                        subtitle={(
                          <Text as="span" size="small" className="flex h-5 flex-col justify-end">
                            <Text as="span" size="small" truncate>
                              {stateLabel(row.state)}
                              {row.by && <Text as="span" size="small" data-testid="activity-author"><Trans> · {row.by}</Trans></Text>}
                            </Text>
                          </Text>
                        )}
                        trailing={(
                          <Text as="span" size="small" tone="muted" className="whitespace-nowrap tabular-nums">
                            {new Date(item.startedAt).toLocaleTimeString(i18n.locale, { hour: '2-digit', minute: '2-digit' })}
                          </Text>
                        )}
                        detail={expanded === item.id ? (
                          <div className="flex flex-col gap-1">
                            <Code aCapo className="border-0 bg-transparent p-0">{item.text}</Code>
                            {item.source !== 'shell' && item.bytes !== null && item.bytes > 0 && (
                              <Text size="small" tone="muted">{formatSize(item.bytes)}</Text>
                            )}
                            {item.exitCode !== null && item.exitCode !== 0 && (
                              <Text size="small" tone="destructive"><Trans>Codice di uscita {item.exitCode}</Trans></Text>
                            )}
                            {outputRead ? (
                              output[item.id] ? <Code aCapo>{output[item.id]}</Code> : null
                            ) : item.source === 'shell' || item.status === 'error' ? (
                              <Text size="small" tone="muted"><Trans>Caricamento…</Trans></Text>
                            ) : null}
                          </div>
                        ) : undefined}
                      />
                    </div>
                  )
                })}
              </FlatList>
            </div>
          ))}
          {commands.length > 0 && (
            <TechDetails etichetta={<Trans>Mostra i comandi esatti</Trans>} testo={commands.join('\n')} />
          )}
          {footer}
        </PageColumn>
      </div>
    </div>
  )
}
