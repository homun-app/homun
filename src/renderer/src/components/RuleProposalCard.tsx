import { Trans } from '@lingui/react/macro'
import { msg } from '@lingui/core/macro'
import { markHiddenCharacters } from '../../../shared/hidden-characters'
import { useStore } from '../store'
import { i18n } from '../lib/i18n'
import { DecidedRow } from './DecidedRow'
import { Button } from './ui/button'
import { ChatCard } from './ui/chat-card'
import { Text } from './ui/text'
import type { TranscriptEntry, SendMessageMeta, SendMessagePayload } from '../../../shared/types'

type Rule = Extract<SendMessagePayload, { type: 'rule' }>

export function RuleProposalCard({ entry }: { entry: TranscriptEntry }) {
  const decide = useStore((s) => s.autoreviewRuleDecision)
  const meta = (entry.meta ?? {}) as Partial<SendMessageMeta>
  const rule = meta.message as Rule | undefined
  if (!rule) return null
  const decided = meta.ruleStatus
  const allow = rule.kind === 'allow'
  // a rule is a consent: characters that do not show are spelled out
  const text = markHiddenCharacters(rule.text)
  const card = (
    <ChatCard
      titolo={allow ? <Trans>Vuoi che lo faccia sempre da solo?</Trans> : <Trans>Vuoi che ti chieda sempre il permesso?</Trans>}
      azioni={decided ? undefined : (
        <>
          <Button onClick={() => decide(entry.agentId, entry.id, 'add')}>
            <Trans>Aggiungi regola</Trans>
          </Button>
          <Button variant="secondary" onClick={() => decide(entry.agentId, entry.id, 'dismiss')}>
            <Trans>Ignora</Trans>
          </Button>
        </>
      )}
    >
      <Text>
        {allow
          ? <Trans>Regola proposta: continua da solo quando {text}</Trans>
          : <Trans>Regola proposta: fermati e chiedimi sempre quando {text}</Trans>}
      </Text>
      {rule.why && <Text size="small" tone="muted">{markHiddenCharacters(rule.why)}</Text>}
    </ChatCard>
  )
  if (!decided) return card
  return (
    <DecidedRow
      ok={decided === 'added'}
      label={decided === 'added' ? i18n.t(msg`Regola aggiunta`) : i18n.t(msg`Proposta ignorata`)}
      at={entry.createdAt}
    >
      {card}
    </DecidedRow>
  )
}
