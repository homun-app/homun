import { Trans, useLingui } from '@lingui/react/macro'
import type { ReactNode } from 'react'
import { markHiddenCharacters } from '../../../shared/hidden-characters'
import { folderAskDecide, folderAskLabel, folderAskOf } from '../lib/folder-ask'
import { asksForForm } from '../lib/approvals-center'
import { useAnswer } from '../lib/use-answer'
import { api, useStore } from '../store'
import { Notice } from './ui/notice'
import { Button } from './ui/button'
import { RequestButton } from './ui/request-card'
import { Code } from './ui/code'
import { Text } from './ui/text'

type Meta = Record<string, unknown> | null | undefined

export const isOwnRequest = (meta: Meta): boolean => folderAskOf(meta) !== null || asksForForm(meta)

export function OwnRequestTitle({ meta, bot }: { meta: Meta; bot: string }): ReactNode {
  const { t } = useLingui()
  const ask = folderAskOf(meta)
  if (!ask) return <Trans>{bot} ti chiede un dato riservato</Trans>
  const folder = markHiddenCharacters(folderAskLabel(ask, (d) => t(d)))
  return ask.purpose === 'leggi' ? <Trans>{bot} vuole leggere i file in {folder}</Trans> : <Trans>{bot} vuole cercare in {folder}</Trans>
}

export function OwnRequestBody({ meta, phrase }: { meta: Meta; phrase: string }): ReactNode {
  const ask = folderAskOf(meta)
  if (!ask) return (
    <>
      <Text>{markHiddenCharacters(phrase)}</Text>
      <Text size="small" tone="muted"><Trans>Si scrive nel modulo sicuro, nella chat del bot. Non passa dai messaggi.</Trans></Text>
    </>
  )
  const command = (meta?.input as { command?: unknown } | undefined)?.command
  return (
    <>
      <Text className="wrap-anywhere">{markHiddenCharacters(ask.shortPath)}</Text>
      <Text size="small" tone="muted">
        <Trans>Questa cartella non è collegata al bot. Se la colleghi, potrà solo leggerla. «Solo questa volta» vale fino alla fine del turno.</Trans>
      </Text>
      {typeof command === 'string' && (
        <>
          <Text size="small" tone="muted"><Trans>Il comando che l’ha trovata, già eseguito:</Trans></Text>
          <Code className="max-h-40" testId="request-command">{markHiddenCharacters(command)}</Code>
        </>
      )}
    </>
  )
}

/** The same answers, with the measures of the place they are in. */
function Answer({ small, first, ...rest }: { small?: boolean; first?: boolean } & Omit<React.ComponentProps<typeof RequestButton>, 'primary' | 'danger'>): ReactNode {
  return small ? <RequestButton primary={first} {...rest} /> : <Button variant={first ? 'primary' : 'secondary'} {...rest} />
}

export function OwnRequestActions({ meta, agentId, botId, approvalId, via, small, onDone }: {
  meta: Meta
  agentId: string
  /** whose chat has the form: the bot, or the parent of a helper */
  botId: string
  approvalId: string
  via: 'chat' | 'center' | 'notification'
  /** in «To approve» */
  small?: boolean
  onDone?: () => void
}): ReactNode {
  const { busy, error, answer } = useAnswer()
  const select = useStore((s) => s.select)
  const openSubagent = useStore((s) => s.openSubagent)
  const refresh = useStore((s) => s.refreshSquadData)
  const ask = folderAskOf(meta)
  const decide = (choice: 'once' | 'link' | 'no'): void => void answer(async () => {
    await folderAskDecide(choice, { agentId, approvalId, path: ask?.path ?? '', via }, api)
    onDone?.()
    refresh({ forceBadges: true })
  })
  // the form of a helper is in its own panel, beside the chat of the bot that started it
  const openForm = (): void => void select(botId).then(() => { if (agentId !== botId) openSubagent(agentId) }).catch(() => undefined)
  return (
    <>
      {ask ? (
        <>
          <Answer small={small} first data-testid="folder-ask-once" disabled={busy} onClick={() => decide('once')}><Trans>Solo questa volta</Trans></Answer>
          <Answer small={small} data-testid="folder-ask-link" disabled={busy} onClick={() => decide('link')}><Trans>Collega a questo bot</Trans></Answer>
        </>
      ) : (
        <Answer small={small} first data-testid="approval-open-form" onClick={openForm}><Trans>Apri il modulo</Trans></Answer>
      )}
      <Answer small={small} data-testid="approval-deny" disabled={busy} onClick={() => decide('no')}><Trans>Rifiuta</Trans></Answer>
      {error !== null && <Notice fill tone="destructive">{error}</Notice>}
    </>
  )
}
