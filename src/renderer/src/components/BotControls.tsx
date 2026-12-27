import { ReplySurface } from './ui/chat-card'
import { Text } from './ui/text'
import { FaceFrame } from './ui/team-board'
import { useEffect, useState } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import type { Agent, ThinkingSetting } from '../../../shared/types'
import { api, useStore, useResolvedModel } from '../store'
import { appearance, useBotInfo } from '../bot/use-bot'
import { Bot } from '../bot/Bot'
import { Button } from './ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from './ui/dropdown-menu'
import { THINKING_LABELS, PromptLevels } from './ui/ModelPicker'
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

export function ReasoningControl({ agent, expanded = false }: { agent: Agent; expanded?: boolean }) {
  const { t, i18n } = useLingui()
  const resolved = useResolvedModel(agent.id)
  const [levels, setLevels] = useState<ThinkingSetting[]>()
  const [error, failed] = useState(false)
  const [choosing, choose] = useState(false)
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
  if (!resolved && expanded) return null
  const caption = t`Ragionamento`
  const label = THINKING_LABELS[active] ? i18n._(THINKING_LABELS[active]) : active
  const name = agent.name
  const modelLabel = model ? shortModelName(model) : t`Nessun modello`
  const content = <><span className="truncate">{modelLabel}</span>
    {active !== 'default' && <span className="shrink-0 @max-pill:hidden">{label}</span>}</>
  if (expanded) return <SettingsRow title={caption}
    description={error ? <Text as="span" size="small" tone="destructive" role="alert"><Trans>Ragionamento non disponibile</Trans></Text>
      : unknown ? <Trans>Questo modello non ha il livello scelto: Homun lo adatta.</Trans> : undefined}
    control={<Select className={FIELD_ROW_CLS} aria-label={caption} value={active} data-testid="bot-reasoning" onChange={e => apply(e.target.value as ThinkingSetting)}>
      {[...new Set([...choices, active])].map(l => <option key={l} value={l} disabled={unknown && l === active}>{THINKING_LABELS[l] ? i18n._(THINKING_LABELS[l]) : l}</option>)}
    </Select>} />
  if (choosing) return <PromptPicker agent={agent} close={() => choose(false)}>{content}</PromptPicker>
  return <>
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="ghost" className="prompt-model" data-prompt-hint={t`Seleziona modello`} aria-label={t`Modello di ${name}` + ' · ' + modelLabel + ' · ' + label}>
          {content}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="end" sideOffset={8}>
        <PromptLevels model={modelLabel} selectModel={() => choose(true)} options={choices} value={active} apply={apply} />
      </DropdownMenuContent>
    </DropdownMenu>
    {error && <Text as="span" size="caption" tone="destructive" role="alert"><Trans>Ragionamento non disponibile</Trans></Text>}
  </>
}

export function PromptPicker({ agent, close, children }: {
  agent: Agent
  close: () => void
  children: React.ReactNode
}) {
  const { t } = useLingui()
  return <BotModelSelect agentId={agent.id} defaultOpen separateThinking
    onOpenChange={open => { if (!open) close() }}
    popoverClassName="top-auto right-0 bottom-full left-auto mb-2 w-[min(22rem,72cqw)] max-h-[min(20rem,50vh)] translate-x-8"
    trigger={({ open, ...props }) => <Button variant="ghost" size="sm" className="prompt-model"
      aria-label={t`Seleziona modello`} {...props}>{children}</Button>} />
}
