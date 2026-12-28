// Under the screen of a bot: the last things it really did there, with their time (mockups of 27 December 2026).
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useLingui } from '@lingui/react/macro'
import type { TranscriptEntry } from '../../../shared/types'
import { isComputerTool } from '../lib/activity'
import { jobWork } from '../lib/bot-jobs'
import { api, entriesOf, useStore } from '../store'
import { signsOf, useStepPhrase } from './AgentSteps'
import { useWhen } from './TeamColumn'
import { PanelTimes } from './ui/side-panel'

const LATEST = 5

export function ScreenSteps({ agentId, active }: { agentId: string; active: boolean }): ReactNode {
  const { t } = useLingui()
  const when = useWhen()
  const phrase = useStepPhrase()
  const known = useStore((s) => entriesOf(s, agentId))
  const working = useStore((s) => (s.agents.find((a) => a.id === agentId)?.status ?? 'idle') !== 'idle')
  const [read, setRead] = useState<TranscriptEntry[]>([])
  const elsewhere = known.length === 0
  // the chat of another bot is not in the window: read here, and again while it works
  useEffect(() => {
    if (!elsewhere || !active) return
    let live = true
    const load = (): void => void api.getEntries(agentId).then((all) => { if (live) setRead(all) }).catch(() => undefined)
    load()
    const again = working ? setInterval(load, 3000) : undefined
    return () => { live = false; clearInterval(again) }
  }, [agentId, elsewhere, active, working])
  const entries = elsewhere ? read : known
  const rows = useMemo(() => signsOf(jobWork('', entries, working), false).filter((r) => isComputerTool(r.step.tool)).slice(-LATEST), [entries, working])
  if (rows.length === 0) return null
  return <PanelTimes label={t`Ultime azioni`} rows={rows.map((r) => ({
    text: r.sign === 'failed' ? t`${phrase(r)}, non riuscito` : phrase(r),
    when: r.sign === 'running' ? t`adesso` : when(r.step.doneAt ?? r.step.at)
  }))} />
}
