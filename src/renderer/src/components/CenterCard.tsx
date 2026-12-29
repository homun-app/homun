// One request that waits for your yes, with the same choices as in the chat (mockups approved on 29 December
// 2026). It stands in «To approve» and in the page of one team. Deciding always goes through the same way.
import { useLingui, Trans } from '@lingui/react/macro'
import { Fragment, useLayoutEffect, type ReactNode } from 'react'
import { defaultAvatar } from '../../../shared/avatar'
import { markHiddenCharacters } from '../../../shared/hidden-characters'
import type { ApprovalsCenterRow, GrantScope, SendMessagePayload } from '../../../shared/types'
import { useBotInfo } from '../bot/use-bot'
import { siteOf } from '../lib/activity'
import { approvalAskTitle, approvalChoiceId, approvalChoiceReason, approvalChoicesOf, type ApprovalChoice } from '../lib/approval-app'
import { requestsMoved } from '../lib/request-clicks'
import { requestText } from '../lib/ui-text'
import { useAgo } from '../lib/use-ago'
import { useAnswer } from '../lib/use-answer'
import { useDraftActions } from '../lib/use-draft-actions'
import { capital } from '../lib/use-when'
import { api, useStore } from '../store'
import { DraftConnection } from './DraftConnection'
import { FileRequest, fileFacts } from './FileRequest'
import { isOwnRequest, OwnRequestActions, OwnRequestBody, OwnRequestTitle } from './OwnRequest'
import { Avatar } from './ui/avatar'
import { Code } from './ui/code'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from './ui/dropdown-menu'
import { ChevronDown } from './ui/glyphs'
import { Icon } from './ui/icon'
import { RequestButton, RequestCard, RequestCode, RequestLater, RequestPaper, RequestPlace } from './ui/request-card'
import { PanelAlert } from './ui/side-panel'
import { Text } from './ui/text'
import { Textarea } from './ui/textarea'

const draftOf = (r: ApprovalsCenterRow) => {
  const message = r.meta?.message as SendMessagePayload | undefined
  return message?.type === 'draft' ? message : undefined
}

/** A button that may send, buy or commit: its name and its site say it better than the name of the tool. */
function commitOf(r: ApprovalsCenterRow): { button: string; host: string } | null {
  const asks = r.meta?.browserAsk as { kind?: string; name?: string } | undefined
  const host = siteOf(r.preview?.url ?? '')
  return r.tool === 'browser_click' && asks?.kind === 'commit' && asks.name && host ? { button: asks.name, host } : null
}

const changeOf = (r: ApprovalsCenterRow): { target?: string; action?: string } | undefined =>
  r.tool === 'update_state' ? r.meta?.input as { target?: string; action?: string } | undefined : undefined

/** What a request asks, in one line: the title of its card, and its row while another one is open. */
export function RequestTitle({ r }: { r: ApprovalsCenterRow }): ReactNode {
  const { i18n, t } = useLingui()
  if (isOwnRequest(r.meta)) return <OwnRequestTitle meta={r.meta} bot={r.botName} />
  const draft = draftOf(r), change = changeOf(r), commit = commitOf(r)
  return markHiddenCharacters(draft?.channel === 'email' ? t`${r.botName} vuole inviare un’e-mail`
    : draft ? t`${r.botName} vuole inviare un messaggio`
    : commit ? t`${r.botName} vuole premere «${commit.button}» su ${commit.host}`
    : r.tool === 'scrivi_file' ? t`${r.botName} vuole salvare un file sul tuo Mac`
    : r.tool === 'screen_read' ? t`${r.botName} · Schermo del bot`
    : change?.target === 'delivery_zone' ? t`${r.botName} propone un cambio del fuso di consegna`
    : change?.target === 'member_model' ? t`${r.botName} propone un cambio di modello`
    : change?.action === 'delegate' ? t`${r.botName} propone di creare e attivare una routine`
    : i18n.t(approvalAskTitle(r.tool, r.meta, r.botName, i18n.locale === 'en' ? 'en' : 'it')))
}

export function CenterCard({ r, now, team = false }: {
  r: ApprovalsCenterRow
  now: number
  /** in the page of one team: nothing to put off, and the row leaves that page at once */
  team?: boolean
}): ReactNode {
  const { i18n, t } = useLingui()
  const phrase = requestText(r, i18n.locale === 'en' ? 'en' : 'it')
  const elapsed = useAgo()(r.when, now)
  const avatar = useBotInfo(r.botId)?.avatar ?? defaultAvatar(r.botId, false)
  const openGroup = useStore((s) => s.openGroup)
  const setApprovalsOpen = useStore((s) => s.setApprovalsOpen)
  const resolveApproval = useStore((s) => s.resolveApproval)
  const refreshSquadData = useStore((s) => s.refreshSquadData)
  const snooze = useStore((s) => s.approvalsSnooze)
  const draft = draftOf(r)
  const actions = useDraftActions(r.agentId, r.entryId, draft?.body ?? '')
  const { editing, body, setBody, busy } = actions
  // «Send» comes back where «Save» was
  useLayoutEffect(requestsMoved, [editing])
  const change = changeOf(r)
  const commit = commitOf(r)
  const command = (r.meta?.input as { command?: unknown } | undefined)?.command
  const readExternal = r.meta?.readExternal === true
  const why = [r.why === 'revisore' && t`il revisore non è sicuro`, r.why === 'contaminato' && !readExternal && t`contenuti non fidati nel turno`, r.fromSubagent && t`tramite un sottoagente`].filter(Boolean).join(' · ')
  // Compared as values, never searched in the sentence: «banca.it» is also inside «banca.it.example».
  const asked = r.isDraft || commit ? undefined : r.meta?.ui as { id?: string; values?: Record<string, unknown> } | undefined
  const saidAddress = (address: string): boolean => asked?.id === 'card.browserAsk' ? asked.values?.url === address
    : (asked?.id === 'card.fill' || asked?.id === 'card.fillAsk') && asked.values?.origin === address
  const [url, origin] = [r.preview?.url, r.preview?.origin].map((address) => address && !saidAddress(address) ? address : null)
  // Draft entries usually repeat the subject or the recipient.
  const showPhrase = !commit && phrase && phrase !== command && phrase !== r.preview?.subject && phrase !== r.preview?.to
  const choices = approvalChoicesOf(
    r.tool,
    { ...(r.meta ?? {}), ...(r.why === 'fisso' ? { squadAlwaysAsk: true } : {}) },
    { isDraft: r.isDraft, category: r.category }
  ).sort((a, b) => Number(a.disabled === true) - Number(b.disabled === true))
  const choiceLabelOf = (c: ApprovalChoice): string => {
    switch (c.kind) {
      case 'turn': return t`Per questo turno`
      case 'minutes10': return t`Consenti per 10 minuti a ${c.app ?? ''}`
      case 'always': return c.scope === 'all-routines' ? t`Consenti sempre a tutti i bot, anche nelle routine` : c.scope === 'bot-routines' ? t`Consenti sempre a ${r.botName}, anche nelle routine` : c.scope === 'all' ? t`Consenti sempre a tutti i bot` : r.tool === 'fill_credential' ? t`Consenti sempre su questo sito a ${r.botName}` : t`Consenti sempre a ${r.botName}`
      case 'server-reads': return t`Consenti sempre le letture di ${c.name ?? c.slug ?? ''}`
      case 'site': return t`Consenti sempre su ${c.domain ?? ''}`
      case 'mission': return t`Consenti per questa missione`
    }
  }
  const choiceTitleOf = (c: ApprovalChoice): string | undefined => {
    switch (c.kind) {
      case 'turn': return c.disabled ? t`Questa azione chiede sempre l'approvazione` : t`Vale per lo stesso tool fino alla fine di questo turno`
      case 'minutes10': return t`Le azioni su ${c.app ?? ''} non chiederanno per 10 minuti`
      case 'always': return approvalChoiceReason(c) ?? (c.disabled ? t`Questa azione chiede sempre l'approvazione` : undefined)
      case 'server-reads': return t`Le letture di questo server non chiederanno più (solo i tool dichiarati in sola lettura)`
      case 'site':
        return t`Navigare, aprire link e cliccare controlli non di conferma su ${c.domain ?? ''} non chiederanno più; le conferme, i pagamenti e i dati tuoi sì. Revocabile in Impostazioni › Approvazioni.`
      case 'mission': return t`Un consenso di 8 ore per tutta la squadra, solo per questo`
    }
  }
  const notificationFocus = useStore((s) => s.approvalsNotificationFocus)
  const clearNotificationFocus = useStore((s) => s.clearApprovalsNotificationFocus)
  const via = notificationFocus === r.approvalId ? 'notification' : 'center'
  const resolve = (decision: 'allow' | 'deny', mode: 'once' | 'turn' | 'minutes10' | 'always' | 'site' | 'mission' | 'server-reads', scope?: GrantScope): void => {
    if (notificationFocus === r.approvalId) clearNotificationFocus()
    resolveApproval(r.agentId, r.approvalId, decision, mode, via, scope)
    if (team) useStore.setState((s) => ({ groupPending: s.groupPending.filter((x) => x.approvalId !== r.approvalId) }))
    refreshSquadData({ forceBadges: true })
  }
  const { busy: saving, error, answer } = useAnswer()
  const own = isOwnRequest(r.meta)
  const decideChoice = (c: ApprovalChoice): void => {
    if (c.kind === 'server-reads') {
      // the consent first: the request goes on only when it is really saved
      void answer(async () => {
        await api.grantServerReads(c.slug!)
        resolve('allow', 'server-reads')
      })
      return
    }
    resolve('allow', c.kind, c.scope)
  }
  const pairs = [
    !!r.preview?.to && { label: t`A`, value: markHiddenCharacters(r.preview.to) },
    !!r.preview?.subject && { label: t`Oggetto`, value: markHiddenCharacters(r.preview.subject) }
  ]
  const alert = <>
    {why && <Text size="small" tone={r.why && r.why !== 'fisso' ? 'waiting' : 'muted'} testId="approval-why">{capital(why)}</Text>}
    {readExternal && <PanelAlert tone="care" testId="approval-read-external"><Trans>Prima di chiedere, {r.botName} ha letto una pagina esterna. Controlla che sia davvero ciò che vuoi.</Trans></PanelAlert>}
    {actions.connection && <DraftConnection name={actions.connection} confirm={actions.confirm} keep={actions.keep} />}
    {error !== null && <PanelAlert tone="bad">{error}</PanelAlert>}
    {actions.failed && <PanelAlert tone="bad"><Trans>Operazione non riuscita.</Trans></PanelAlert>}
  </>
  const answers = editing ? <>
    <RequestButton primary data-testid="approval-draft-save" disabled={busy || !body.trim()} onClick={actions.save}><Trans>Salva</Trans></RequestButton>
    <RequestButton disabled={busy} onClick={actions.cancel}><Trans>Annulla</Trans></RequestButton>
  </> : <>
    {own ? (
      <OwnRequestActions small meta={r.meta} agentId={r.agentId} botId={r.botId} approvalId={r.approvalId} via={via}
        onDone={() => { if (via === 'notification') clearNotificationFocus() }} />
    ) : r.isDraft ? <>
      <RequestButton primary data-testid="approval-draft-send" disabled={!!actions.connection || busy || !draft?.via} onClick={actions.send}><Trans>Invia</Trans></RequestButton>
      <RequestButton data-testid="approval-draft-edit" disabled={busy || !draft || draft.bodyLocked} onClick={actions.startEdit}><Trans>Modifica</Trans></RequestButton>
      <RequestButton data-testid="approval-deny" disabled={busy} onClick={actions.discard}><Trans>Rifiuta</Trans></RequestButton>
    </> : <>
      <RequestButton primary data-testid="approval-allow-once" disabled={saving} onClick={() => resolve('allow', 'once')}>
        {r.tool === 'screen_read' ? <Trans id="screen.once">Usa per questo incarico</Trans>
          : change?.target === 'delivery_zone' ? <Trans id="delivery.change">Cambia fuso</Trans>
          : change?.target === 'member_model' ? <Trans id="team.changeModel">Cambia modello</Trans>
          : change?.action === 'delegate' ? <Trans id="routine.activateForMember">Crea e attiva</Trans>
          : <Trans>Consenti una volta</Trans>}
      </RequestButton>
      {choices.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <RequestButton data-testid="approval-altre-scelte" disabled={saving}><Trans>Altre scelte</Trans><Icon icon={ChevronDown} /></RequestButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {choices.map((c, i) => (
              <Fragment key={approvalChoiceId(c)}>
                {c.disabled === true && i > 0 && !choices[i - 1]!.disabled && <DropdownMenuSeparator />}
                <DropdownMenuItem data-testid={`approval-choice-${approvalChoiceId(c)}`} disabled={c.disabled === true} title={choiceTitleOf(c)} onClick={() => decideChoice(c)}>
                  <ChoiceName choice={c} name={choiceLabelOf(c)} />
                </DropdownMenuItem>
              </Fragment>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <RequestButton data-testid="approval-deny" disabled={saving} onClick={() => resolve('deny', 'once')}><Trans>Rifiuta</Trans></RequestButton>
    </>}
    {!team && <RequestLater testId="approval-snooze" title={t`Sparisce da qui per un’ora e resta in attesa`} onClick={() => snooze(r.approvalId)}><Trans>Rimanda di un’ora</Trans></RequestLater>}
  </>
  return (
    <RequestCard testId="approvals-center-card" id={r.approvalId} mark={<Avatar family={avatar.family} color={avatar.color} size="sm" />} title={<RequestTitle r={r} />} alert={alert} actions={answers}
      place={team ? <Trans>da {elapsed}</Trans> : <>
        {r.squad ? <RequestPlace title={t`Apri la squadra`} aria-label={t`Apri la squadra ${r.squad.name}`} onClick={() => { openGroup(r.squad!.id); setApprovalsOpen(false) }}>{r.squad.name}</RequestPlace> : <Trans>La tua chat</Trans>}
        <Trans>, da {elapsed}</Trans>
      </>}>
      {commit && <Text shrink={false}><Trans>Il pulsante può inviare, comprare o prendere un impegno.</Trans></Text>}
      {own ? <OwnRequestBody meta={r.meta} phrase={phrase} /> : fileFacts(r.meta) ? <FileRequest paper meta={r.meta} phrase={(r.meta?.ui as { id?: string } | undefined)?.id === 'card.fileWrite' ? undefined : phrase} /> : showPhrase && <Text shrink={false}>{markHiddenCharacters(phrase)}</Text>}
      {!own && typeof command === 'string' && <RequestCode testId="request-command">{markHiddenCharacters(command)}</RequestCode>}
      {(pairs.some(Boolean) || draft) && (
        <RequestPaper pairs={pairs}>
          {draft && !editing && !draft.bodyLocked && <Text shrink={false} className="max-h-60 overflow-auto whitespace-pre-wrap">{markHiddenCharacters(draft.body ?? '')}</Text>}
          {/* sent along with the text: a yes from here must show them too, as in the chat */}
          {!!draft?.extraArgs?.length && <div>
            <Text size="small" tone="muted"><Trans>Altri parametri (verranno inviati così):</Trans></Text>
            {draft.extraArgs.map((p) => <Text key={p.key} size="small"><Code inline tone="muted">{markHiddenCharacters(p.key)}:</Code> <Code inline tone="card">{markHiddenCharacters(p.value)}</Code></Text>)}
          </div>}
        </RequestPaper>
      )}
      {[url, origin].map((address) => address && <Text key={address} size="small" tone="muted" shrink={false}>{markHiddenCharacters(address.replace(/^https?:\/\//, ''))}</Text>)}
      {editing && <Textarea min="md" surface="card" disabled={busy} value={body} onChange={(e) => setBody(e.target.value)} aria-label={t`Il testo della bozza`} />}
    </RequestCard>
  )
}

// Disabled menu items cannot rely on a hover tooltip.
function ChoiceName({ choice, name }: { choice: ApprovalChoice; name: string }): ReactNode {
  const reason = choice.disabled === true ? approvalChoiceReason(choice) : null
  if (!reason) return name
  return (
    <span className="flex flex-col">
      <span>{name}</span>
      <Text as="span" size="caption" tone="muted" shrink={false}>{reason}</Text>
    </span>
  )
}
