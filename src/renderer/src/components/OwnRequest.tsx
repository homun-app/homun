// The requests whose yes is not «do what the tool does»: a folder to open, and a form that only the person can
// fill in. Everywhere they can be answered they say what is really given, with the same buttons as in the chat.
import { Trans, useLingui } from '@lingui/react/macro'
import type { ReactNode } from 'react'
import { markHiddenCharacters } from '../../../shared/hidden-characters'
import { folderAskDecide, folderAskLabel, folderAskOf } from '../lib/folder-ask'
import { asksForForm } from '../lib/approvals-center'
import { useAnswer } from '../lib/use-answer'
import { api, useStore } from '../store'
import { Button } from './ui/button'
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
      <Text tone="muted"><Trans>Si scrive nel modulo sicuro, nella chat del bot. Non passa dai messaggi.</Trans></Text>
    </>
  )
  const command = (meta?.input as { command?: unknown } | undefined)?.command
  return (
    <>
      <Text className="wrap-anywhere">{markHiddenCharacters(ask.shortPath)}</Text>
      <Text tone="muted">
        <Trans>Questa cartella non è collegata al bot. «Solo questa volta» vale fino alla fine del turno; «Collega a questo bot» la aggiunge in sola lettura.</Trans>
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

export function OwnRequestActions({ meta, agentId, botId, approvalId, via, onDone }: {
  meta: Meta
  agentId: string
  /** whose chat has the form: the bot, or the parent of a helper */
  botId: string
  approvalId: string
  via: 'chat' | 'center' | 'notification'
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
          <Button data-testid="folder-ask-once" disabled={busy} onClick={() => decide('once')}><Trans>Solo questa volta</Trans></Button>
          <Button variant="secondary" data-testid="folder-ask-link" disabled={busy} onClick={() => decide('link')}><Trans>Collega a questo bot</Trans></Button>
        </>
      ) : (
        <Button data-testid="approval-open-form" onClick={openForm}><Trans>Apri il modulo</Trans></Button>
      )}
      <Button variant="secondary" data-testid="approval-deny" disabled={busy} onClick={() => decide('no')}><Trans>Rifiuta</Trans></Button>
      {error !== null && <Text size="small" tone="destructive" role="alert">{error}</Text>}
    </>
  )
}
