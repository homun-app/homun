import { ReplySurface } from './ui/chat-card'
import { Text } from './ui/text'
import { InstructionEditor } from './InstructionEditor'
import { SegmentBar, FaceFrame } from './ui/team-board'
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
import { SavedBotAutonomy } from './BotAutonomy'
import { BotTeamModels } from './BotTeamModels'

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
      if (current) setLevels(rows.find(m => m.id === model)?.thinkingLevels ?? [])
    }).catch(() => { if (current) failed(true) })
    return () => { current = false }
  }, [provider, model])
  const choices = [...new Set<ThinkingSetting>(['default', ...levels ?? []])]
  const active = agent.thinking ?? 'default'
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
  if (!expanded && choosing) return <PromptPicker agent={agent} close={() => choose(false)}>{content}</PromptPicker>
  return <>
    {expanded ? <div className="flex flex-wrap items-center justify-between gap-2">
      {caption}
      <SegmentBar>
        {choices.map(l => <Button key={l} size="sm" variant={active === l ? 'primary' : 'ghost'}
          aria-pressed={active === l} onClick={() => apply(l)}>{i18n._(THINKING_LABELS[l])}</Button>)}
      </SegmentBar>
    </div> : <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="ghost" className="prompt-model" data-prompt-hint={t`Seleziona modello`} aria-label={t`Modello di ${name}` + ' · ' + modelLabel + ' · ' + label}>
          {content}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="end" sideOffset={8}>
        <PromptLevels model={modelLabel} selectModel={() => choose(true)} options={choices} value={active} apply={apply} />
      </DropdownMenuContent>
    </DropdownMenu>}
    {error && <Text as="span" size="caption" tone="destructive" role="alert"><Trans>Ragionamento non disponibile</Trans></Text>}
  </>
}

export function BotPreferences({ agent, team, dirty }: {
  agent: Agent
  team?: string
  dirty: (pending: boolean) => void
}) {
  return <div className="flex flex-col gap-6">
    {team && <Text tone="muted"><Trans>Squadra</Trans> · {team}</Text>}
    <section className="space-y-2">
      <Text as="label" htmlFor="permanent-instructions" weight="medium"><Trans>Istruzioni permanenti</Trans></Text>
      <Text size="small" tone="muted"><Trans>Valgono per ogni conversazione con questo bot. Scrivi le richieste di oggi nella chat.</Trans></Text>
      <InstructionEditor key={agent.id} agent={agent} dirty={dirty} />
    </section>
    <section className="space-y-4">
      <strong><Trans>Modello e ragionamento</Trans></strong>
      {/* how much it reasons is right below: not in the menu too */}
      <BotModelSelect agentId={agent.id} separateThinking popoverClassName="bottom-full top-auto mb-2 max-h-64 max-w-full" />
      <ReasoningControl agent={agent} expanded />
    </section>
    <section className="space-y-3">
      <strong><Trans>Modelli nei lavori di squadra</Trans></strong>
      <BotTeamModels key={agent.id} agent={agent} />
    </section>
    <section className="space-y-3">
      <strong><Trans>Permessi</Trans></strong>
      <SavedBotAutonomy agent={agent} />
    </section>
  </div>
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
