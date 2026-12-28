import { Trans } from '@lingui/react/macro'
import { msg } from '@lingui/core/macro'
import { Monitor } from 'lucide-react'
import { cardBotId, useStore } from '../store'
import { ChatCard } from './ui/chat-card'
import { i18n } from '../lib/i18n'
import type { TranscriptEntry, SendMessageMeta } from '../../../shared/types'
import { DecidedRow } from './DecidedRow'
import { Button } from './ui/button'
import { Text } from './ui/text'

export function TakeoverCard({ entry }: { entry: TranscriptEntry }) {
  const botId = useStore((s) => cardBotId(s, entry.agentId))
  const agents = useStore((s) => s.agents)
  const setComputerPanel = useStore((s) => s.setComputerPanel)
  const meta = (entry.meta ?? {}) as Partial<SendMessageMeta>
  const message = meta.message as Extract<SendMessageMeta['message'], { type?: string }> | undefined
  const reason = (message as { reason?: string } | undefined)?.reason ?? ''
  const status = meta.takeover ?? 'pending'
  const agent = agents.find((a) => a.id === botId)

  // The computer panel shows the bot of the open chat: go to the bot that asked
  // first, or the person would take over (and sign in on) another one's screen.
  const openScreen = async (): Promise<void> => {
    if (botId && botId !== useStore.getState().activeId) await useStore.getState().select(botId)
    if (useStore.getState().activeId === botId) setComputerPanel(true, 'screen', 'control')
  }

  const card = (
    <ChatCard
      icona={Monitor}
      titolo={agent ? <Trans>{agent.name} ha bisogno di te sullo schermo</Trans> : <Trans>Il bot ha bisogno di te sullo schermo</Trans>}
      azioni={status === 'pending' ? (
        <Button disabled={!botId} onClick={() => void openScreen()}>
          <Trans>Apri lo schermo</Trans>
        </Button>
      ) : undefined}
    >
      {reason && <Text className="whitespace-pre-wrap">{reason}</Text>}
      <Text size="small" tone="muted">
        <Trans>Accedi tu sul suo schermo, poi premi «Ho finito». La password non passa dal bot.</Trans>
      </Text>
    </ChatCard>
  )
  if (status === 'pending') return card
  const done = status === 'done'
  return (
    <DecidedRow ok={done} label={done ? i18n.t(msg`Hai finito · il bot riprende`) : i18n.t(msg`Scaduta: il bot non aspetta più`)} at={entry.createdAt}>
      {card}
    </DecidedRow>
  )
}
