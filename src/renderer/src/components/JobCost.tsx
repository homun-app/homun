import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useLingui } from '@lingui/react/macro'
import { workCost, type WorkCost, type WorkCosts } from '../../../shared/work-cost'
import { fmtUsd } from '../lib/fmt'
import { workSpots } from '../lib/work-spots'
import { api, entriesOf, useStore } from '../store'
import { Text } from './ui/text'

const RUNNING_REFRESH_MS = 3000
const NONE: WorkCosts = { rows: [], running: [] }
const Costs = createContext<{ spots: ReadonlyMap<number, string>; costs: WorkCosts }>({ spots: new Map(), costs: NONE })

/** Reads the cost of the works on screen together, again whenever a bot starts or stops. */
export function JobCosts({ spots, children }: { spots: ReadonlyMap<number, string>; children: ReactNode }) {
  const [costs, setCosts] = useState(NONE)
  const [round, setRound] = useState(0)
  const working = useStore(s => s.agents.filter(a => a.status !== 'idle').map(a => a.id).join())
  const works = JSON.stringify([...spots.values()])
  useEffect(() => {
    let live = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const list = JSON.parse(works) as string[]
    if (!list.length) return
    const again = () => { timer = setTimeout(() => setRound(n => n + 1), RUNNING_REFRESH_MS) }
    api.workCosts(list).then(next => {
      if (!live) return
      setCosts(next)
      if (next.running.length) again()
    }, () => { if (live) again() })
    return () => { live = false; clearTimeout(timer) }
  }, [works, working, round])
  const value = useMemo(() => ({ spots, costs }), [spots, costs])
  return <Costs.Provider value={value}>{children}</Costs.Provider>
}

/** The cost of a finished job, under or beside the last thing it delivered. Nothing while it still runs. */
export function JobCost({ id, agentId, className }: { id: number; agentId?: string; className?: string }) {
  const { spots, costs } = useContext(Costs)
  const work = spots.get(id)
  const cost = work === undefined || costs.running.includes(work) ? null : workCost(costs.rows, work, agentId)
  return cost && <CostText cost={cost} className={className} />
}

/** What the last finished job of a bot's chat cost, read when someone asks for it. */
export function useLastCost(agentId: string): WorkCost | null {
  const work = useStore(s => [...workSpots(entriesOf(s, agentId), s.agents.some(a => a.id === agentId && a.status !== 'idle')).values()].at(-1))
  const [cost, setCost] = useState<WorkCost | null>(null)
  useEffect(() => {
    let live = true
    setCost(null)
    if (work) void api.workCosts([work]).then(c => {
      if (live && !c.running.includes(work)) setCost(workCost(c.rows, work, agentId))
    }, () => undefined)
    return () => { live = false }
  }, [work, agentId])
  return cost
}

/** What a job that is over cost, among its details. */
export function WholeJobCost({ work, agentId }: { work: string | undefined; agentId: string }) {
  const [cost, setCost] = useState<WorkCost | null>(null)
  useEffect(() => {
    let live = true
    setCost(null)
    if (work) void api.workCosts([work]).then(c => { if (live) setCost(workCost(c.rows, work, agentId)) }, () => undefined)
    return () => { live = false }
  }, [work, agentId])
  return cost && <CostText cost={cost} />
}

// A tenth of a cent is the last digit shown elsewhere: a smaller price must not read as zero.
const price = (n: number, locale: string): string => n > 0 && n < 0.001
  ? '$' + n.toLocaleString(locale, { maximumSignificantDigits: 2 }) : fmtUsd(n, locale)

export function CostText({ cost, className }: { cost: WorkCost; className?: string }) {
  const { t, i18n } = useLingui()
  const tokens = cost.tokens.toLocaleString(i18n.locale === 'en' ? 'en' : 'it')
  const usd = cost.usd === null ? t`${tokens} token` : price(cost.usd, i18n.locale)
  return (
    <Text as="span" size="small" tone="muted" shrink={false} className={className ?? 'whitespace-nowrap tabular-nums'}
      title={cost.usd === null ? t`Modello locale, o prezzo non noto` : t`${tokens} token`} testId="message-cost">
      {cost.usd === null && !cost.tokens ? t`Costo non disponibile` : cost.partial ? t`almeno ${usd}` : usd}
    </Text>
  )
}
