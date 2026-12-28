import { ReplySurface } from './ui/chat-card'
import { Text } from './ui/text'
import { FaceFrame } from './ui/team-board'
import { useEffect, useState } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import type { Agent, ThinkingSetting } from '../../../shared/types'
import { api, useStore, useResolvedModel } from '../store'
import { appearance, useBotInfo } from '../bot/use-bot'
import { Bot } from '../bot/Bot'
import { ComposerPill, PillText } from './ui/composer'
import { THINKING_LABELS } from './ui/ModelPicker'
import { providerGroupLabel } from './ui/ModelSelect'
import { ProviderMark } from './settings/AddProviderSheet'
import { BotModelSelect, shortModelName } from './RightPanel'
import { SettingsRow, FIELD_ROW_CLS } from './settings/SettingsRow'
import { Select } from './ui/select'

/** Static identity for the transcript and navigation, independent of live activity. */
export function Portrait({ agent, size }: { agent: Agent; size: number }) {
  const agents = useStore(s => s.agents)
  const main = useStore(s => s.mainAgentId)
  const avatar = appearance(agent, agents, main ?? agents[0]?.id ?? null)
  return <Bot {...avatar} size={size} still state="idle" />
}

export function Reply({ id, name, role, children }: {
  id: string; name?: string; role?: React.ReactNode; children: React.ReactNode
}) {
  const agent = useStore(s => s.agents.find(a => a.id === id))
  return <ReplySurface name={name || agent?.name} role={role} portrait={agent && <Portrait agent={agent} size={30} />}>
    {children}
  </ReplySurface>
}

export function BotFace({ id, size = 22 }: { id: string; size?: number }) {
  const info = useBotInfo(id)
  return info && <FaceFrame>
    <Bot {...info.avatar} state={info.state} size={size} track={false} />
  </FaceFrame>
}

/** How much a bot reasons, as a row of its page in Settings. */
export function ReasoningControl({ agent }: { agent: Agent }) {
  const { t, i18n } = useLingui()
  const resolved = useResolvedModel(agent.id)
  const [levels, setLevels] = useState<ThinkingSetting[]>()
  const [error, failed] = useState(false)
  const provider = resolved?.providerId
  const model = resolved?.model
  useEffect(() => {
    let current = true
    setLevels(undefined)
    failed(false)
    if (provider && model) void api.listModels(provider).then(rows => {
      if (current) setLevels(rows.find(m => m.id === model)?.thinkingLevels)
    }).catch(() => { if (current) failed(true) })
    return () => { current = false }
  }, [provider, model])
  const choices = [...new Set<ThinkingSetting>(['default', ...levels ?? []])]
  const active = agent.thinking ?? 'default'
  // saved with another model: the engine uses the closest one this model has, or none
  const unknown = active !== 'default' && !!levels && !levels.includes(active)
  const apply = (thinking: ThinkingSetting) => {
    failed(false)
    void api.updateAgent(agent.id, { thinking }).catch(() => failed(true))
  }
  if (!resolved) return null
  const caption = t`Ragionamento`
  return <SettingsRow title={caption}
    description={error ? <Text as="span" size="small" tone="destructive" role="alert"><Trans>Ragionamento non disponibile</Trans></Text>
      : unknown ? <Trans>Questo modello non ha il livello scelto: Homun lo adatta.</Trans> : undefined}
    control={<Select className={FIELD_ROW_CLS} aria-label={caption} value={active} data-testid="bot-reasoning" onChange={e => apply(e.target.value as ThinkingSetting)}>
      {[...new Set([...choices, active])].map(l => <option key={l} value={l} disabled={unknown && l === active}>{THINKING_LABELS[l] ? i18n._(THINKING_LABELS[l]) : l}</option>)}
    </Select>} />
}

/** The model of a bot in the row under the text: one panel, the same as everywhere, reasoning included. */
export function PromptModel({ agent, foot }: { agent: Agent; foot?: React.ReactNode }) {
  const { t, i18n } = useLingui()
  const resolved = useResolvedModel(agent.id)
  const provider = useStore(s => s.providers.find(p => p.id === resolved?.providerId))
  const level = agent.thinking && agent.thinking !== 'default' && THINKING_LABELS[agent.thinking]
  const model = resolved?.model ? shortModelName(resolved.model) : ''
  // the panel is placed on the whole field, not on this button
  return <BotModelSelect agentId={agent.id} className="static" popoverClassName="composer-panel" foot={foot}
    trigger={({ open, ...props }) => <ComposerPill {...props} data-testid="prompt-model" title={provider && `${resolved!.model}, ${providerGroupLabel(provider)}`}
      aria-label={[t`Modello e ragionamento`, model || t`Nessun modello`, level && i18n._(level)].filter(Boolean).join(', ')}>
      {model ? <>
        {provider && <span aria-hidden="true"><ProviderMark kind={provider.kind} name={providerGroupLabel(provider)} size="xs" tile /></span>}
        <PillText first>{model}</PillText>
        {level && <PillText>{i18n._(level)}</PillText>}
      </> : <PillText waiting>{t`Scegli un modello`}</PillText>}
    </ComposerPill>} />
}
