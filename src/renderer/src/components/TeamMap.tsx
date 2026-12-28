import { type ReactNode } from 'react'
import { useLingui } from '@lingui/react/macro'
import type { GroupInfo, SquadPendingApprovalInfo } from '../../../shared/types'
import { markHiddenCharacters } from '../../../shared/hidden-characters'
import { phraseInWords } from '../lib/ui-text'
import { useStore } from '../store'
import { BotFace } from './BotControls'
import { activityPhrase } from '../lib/activity'
import { TeamBoard } from './ui/team-board'

/** Opens Settings on a bot, on a team (`squadra:<id>`) or at the start. */
export function openPreferences(id?: string) {
  const store = useStore.getState()
  store.setSettingsTab(!id ? 'generale' : id.startsWith('squadra:') ? id : 'bot:' + id)
  store.setSettingsOpen(true)
}

type Member = GroupInfo['members'][number]
export function TeamMap({ group, write, back, draft, change, approval }: {
  approval: (request: SquadPendingApprovalInfo) => ReactNode
  group: GroupInfo
  write: (id: string) => void
  back: () => void
  draft: string
  change: (text: string) => void
}) {
  const { t, i18n } = useLingui()
  const overview = useStore(s => s.groupOverview)
  const pending = useStore(s => s.groupPending)
  const messages = useStore(s => s.groupMessages)
  const activity = useStore(s => s.activity)
  const queue = useStore(s => s.setApprovalsQueueOpen)
  const send = useStore(s => s.sendGroupMessage)
  const missions = messages.filter(m => m.mission)
  const mission = missions.at(-1)
  const lead = group.members.find(m => m.agentId === group.coordinatorId)
  function details(m: Member) {
    const row = overview.members.find(r => r.agentId === m.agentId)
    const requests = pending.filter(r => r.agentId === m.agentId)
    const waiting = requests.length > 0 || row?.state === 'aspetta-te'
    const status = waiting ? t`Aspetta te` : !row ? t`Stato non disponibile`
      : row.state === 'lavora' ? t`In corso` : row.state === 'finito' ? t`Completato`
      : row.state === 'coordina' ? t`Coordina` : row.state === 'altrove' ? t`Occupato` : t`Fermo`
    const role = m === lead ? t`Coordinatore` : t`Specialista`
    const live = activity[m.agentId]
    const asked = requests[0] && markHiddenCharacters(phraseInWords(requests[0].phrase, { lang: i18n.locale === 'en' ? 'en' : 'it' }, requests[0].tool))
    const task = asked || (live && row?.state === 'lavora' && i18n._(activityPhrase(live, 'present', i18n.locale === 'en' ? 'en' : 'it')))
      || (m === lead ? group.description : '') || (row?.role && t`Istruzioni` + ' · ' + row.role) || status
    return { ...m, status, role, task, requests: requests.map(approval), waiting, instructions: row?.role,
      completed: row?.state === 'finito', face: <BotFace id={m.agentId} size={34} /> }
  }
  return <TeamBoard members={group.members.map(details)} coordinatorId={group.coordinatorId}
    pending={pending.length} total={missions.length} mission={mission?.text} write={write}
    openPreferences={openPreferences} queue={() => queue(true)} draft={draft} change={change}
    send={async () => {
      if (useStore.getState().openGroupId !== group.id) return
      await send(draft)
      change('')
      back()
    }} />
}
