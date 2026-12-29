// «Already decided», the second tab of «To approve» (mockups approved on 29 December 2026): what was asked, who
// answered and how it went, one row each. A click opens it in the column on the right, with its exact text.
import { useEffect, useState, type ReactNode } from 'react'
import { plural } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import { markHiddenCharacters } from '../../../shared/hidden-characters'
import type { ApprovalCardInfo, ApprovalLogRow } from '../../../shared/types'
import { connectorSentence, toolDisplayName } from '../../../shared/tool-names'
import { Bot } from '../bot/Bot'
import { useBotInfo } from '../bot/use-bot'
import { activityDayGroups } from '../lib/activity-row'
import { grantDisplayName, type GrantLike } from '../lib/approval-app'
import { CATEGORY_LABEL, decisionFrom, decisionName, decisionSign, decisionWho, unconfirmed, type Decision } from '../lib/decisions'
import { formatTime } from '../lib/i18n'
import { requestText } from '../lib/ui-text'
import { api, useStore } from '../store'
import { DetailColumn } from './ui/detail-column'
import { JobSign } from './ui/job-sign'
import { RequestCode } from './ui/request-card'
import { Info } from './ui/glyphs'
import { PanelAlert, PanelButton, PanelFacts, PanelStatus, PanelToggle } from './ui/side-panel'
import { Text } from './ui/text'
import { PageGroup, PageRow } from './ui/wide-page'

export type Cards = Record<number, ApprovalCardInfo>

/** What each row is about, in words. */
export function useDecisionName(cards: Cards): (r: ApprovalLogRow) => string {
  const { i18n } = useLingui()
  const lang = i18n.locale === 'en' ? 'en' : 'it'
  return (r) => {
    const card = r.entryId === undefined ? undefined : cards[r.entryId]
    const name = decisionName(r, card, lang)
    return markHiddenCharacters(name === null ? requestText({ phrase: r.phrase, tool: r.tool, meta: card?.about }, lang) : typeof name === 'string' ? name : i18n._(name))
  }
}

export function useDecisionLine(): (r: ApprovalLogRow) => string {
  const { t, i18n } = useLingui()
  return (r) => `${r.kind === 'revocation' && !r.agentId ? t`Tutti i bot` : r.botName} · ${i18n._(decisionWho(r))}`
}

export function DecisionList({ rows, name, open, onOpen }: { rows: Decision[]; name(r: ApprovalLogRow): string; open: string | null; onOpen(key: string | null): void }): ReactNode {
  const { t, i18n } = useLingui()
  const line = useDecisionLine()
  return activityDayGroups(rows).map((day) => (
    <PageGroup key={day.key} title={typeof day.label === 'string' ? day.label : i18n._(day.label)}>
      {day.items.map((r) => {
        const said = name(r), many = r.times.length
        return <PageRow key={r.key} testId="approvals-registro-row" dataId={r.key} mark={<JobSign sign={decisionSign(r)} label={i18n._(decisionWho(r))} />} name={many > 1 ? t`${said}, ${many} volte` : said} hint={said}
          detail={line(r)} tone={unconfirmed(r) ? 'waiting' : 'muted'} when={formatTime(r.at)} on={open === r.key} onClick={() => onOpen(open === r.key ? null : r.key)} />
      })}
    </PageGroup>
  ))
}

/** What the bots of a team did without asking, in one line. */
export function TeamAlone({ team }: { team: number }): ReactNode {
  const { t, i18n } = useLingui()
  const [counts, setCounts] = useState<Array<{ id: 'files' | 'commands' | 'pages' | 'bot-messages'; count: number }>>([])
  useEffect(() => {
    let live = true
    setCounts([])
    void api.groupPendingApprovals(team).then((r) => { if (live) setCounts(r.activity) }).catch(() => undefined)
    return () => { live = false }
  }, [team])
  const words = counts.filter((c) => c.count > 0).map(({ id, count }) => id === 'files' ? t`${plural(count, { one: '# file scritto nel computer', other: '# file scritti nel computer' })}`
    : id === 'commands' ? t`${plural(count, { one: '# comando', other: '# comandi' })}`
    : id === 'pages' ? t`${plural(count, { one: '# pagina letta', other: '# pagine lette' })}`
    : t`${plural(count, { one: '# messaggio tra i bot', other: '# messaggi tra i bot' })}`)
  const all = words.length ? new Intl.ListFormat(i18n.locale, { type: 'conjunction' }).format(words) : null
  return all && <PanelAlert icon={Info} testId="approvals-team-alone"><Trans>Fatto da soli, senza chiederti: {all}.</Trans></PanelAlert>
}

export function DecisionColumn({ decision: r, name, card, grants, onRevoke, onClose }: {
  decision: Decision
  name: string
  card: ApprovalCardInfo | undefined
  grants: readonly GrantLike[]
  /** resolves to false when it is not sure that the permission is gone */
  onRevoke(id: number): Promise<boolean>
  onClose(): void
}): ReactNode {
  const { t, i18n } = useLingui()
  const lang = i18n.locale === 'en' ? 'en' : 'it'
  const info = useBotInfo(r.agentId)
  const parent = useStore((s) => s.agents.find((a) => a.id === r.agentId)?.parentId ?? null)
  const known = useStore((s) => s.agents.some((a) => a.id === r.agentId))
  const [exact, setExact] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [failed, setFailed] = useState(false)
  const allowed = /^grant (\d+)$/.exec(r.allowedBy ?? '')?.[1]
  const grant = allowed === undefined ? undefined : grants.find((g) => g.id === Number(allowed))
  const since = useSince()
  const from = decisionFrom(r)
  const who = i18n._(decisionWho(r))
  const bot = r.botName
  const permission = grant && markHiddenCharacters(connectorSentence(grant.tool, lang) ?? grantDisplayName(grant, lang))
  const host = grant?.tool === 'use-app' && grant.target.startsWith('url:') ? grant.target.slice(4) : null
  const rule = r.kind === 'auto' && r.allowedBy?.startsWith('rule ') ? toolDisplayName(r.allowedBy.slice(5), lang) : null
  const says = host ? /^a/i.test(bot) ? t`È passata da sola, perché hai consentito ad ${bot} di aprire ${host}.` : t`È passata da sola, perché hai consentito a ${bot} di aprire ${host}.`
    : permission ? t`È passata da sola, con il permesso «${permission}».`
    : rule ? t`È passata da sola, per la tua regola su «${rule}».`
    : r.kind === 'auto' && /^(review|rules|mode)$/.test(r.allowedBy ?? '') ? `${who}.`
    : r.kind === 'auto' ? t`È passata da sola, con un permesso che non c’è più.`
    : unconfirmed(r) ? t`${who}. Controlla nell’app prima di ripetere.` : `${who}.`
  const day = new Date(r.at).toDateString()
  const times = r.times.slice(0, 8).map((at) => formatTime(at)).reverse().join(', ') + (r.times.length > 8 ? '…' : '')
  const when = day === new Date().toDateString() ? t`oggi: ${times}` : day === new Date(Date.now() - 86_400_000).toDateString() ? t`ieri: ${times}` : `${new Date(r.at).toLocaleDateString(i18n.locale, { day: 'numeric', month: 'long' })}: ${times}`
  const chat = (): void => void useStore.getState().select(parent ?? r.agentId, parent ? undefined : r.entryId).then(() => { if (parent) useStore.getState().openSubagent(r.agentId) }).catch(() => undefined)
  const revoke = async (): Promise<void> => {
    setRemoving(true)
    setFailed(!await onRevoke(grant!.id))
    setRemoving(false)
  }
  return (
    <DetailColumn testId="approvals-decision" titolo={r.times.length > 1 ? t`${name}, ${r.times.length} volte` : name} chiudi={t`Chiudi la colonna`} onClose={onClose}
      foot={known || grant ? <PanelStatus end={<>
        {known && r.kind !== 'revocation' && <PanelButton data-testid="approvals-decision-chat" onClick={chat}><Trans>Apri la chat</Trans></PanelButton>}
        {grant && <PanelButton data-testid="grant-revoke" disabled={removing} onClick={() => { void revoke() }}><Trans>Togli il permesso</Trans></PanelButton>}
      </>} /> : undefined}>
      <div className="flex items-center gap-2">
        {info && <Bot family={info.avatar.family} color={info.avatar.color} primary={info.avatar.primary} state="idle" size={20} still />}
        <Text as="span" truncate className="flex-1">{bot || t`Tutti i bot`}</Text>
        <JobSign sign={decisionSign(r)} label={who} />
      </div>
      {failed && <PanelAlert tone="bad"><Trans>Il permesso potrebbe essere ancora attivo. Riprova.</Trans></PanelAlert>}
      {unconfirmed(r) ? <PanelAlert tone="care">{says}</PanelAlert> : <Text shrink={false} className="wrap-anywhere">{says}</Text>}
      <PanelFacts flat rows={[
        { label: t`Quando`, value: when },
        card && { label: t`Che cosa`, value: i18n._(CATEGORY_LABEL[card.category]) },
        grant && { label: t`Permesso`, value: since(grant.createdAt) },
        from && { label: t`Risposta da`, value: i18n._(from) }
      ]} />
      {card?.exact && <div className="flex flex-col items-start gap-1">
        <span className="-ml-row-inset flex"><PanelToggle caret aria-expanded={exact} testId="approvals-decision-exact" onClick={() => setExact(!exact)}><Trans>Il testo esatto</Trans></PanelToggle></span>
        {exact && <div className="w-full"><RequestCode>{markHiddenCharacters(card.exact)}</RequestCode></div>}
      </div>}
    </DetailColumn>
  )
}

/** «dal 26 dicembre», «da ieri», «da oggi». */
export function useSince(): (at: number) => string {
  const { t, i18n } = useLingui()
  return (at) => {
    const then = new Date(at)
    if (then.toDateString() === new Date().toDateString()) return t`da oggi`
    if (then.toDateString() === new Date(Date.now() - 86_400_000).toDateString()) return t`da ieri`
    const day = then.toLocaleDateString(i18n.locale, { day: 'numeric', month: 'long', ...(then.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) })
    return /^(8|11) /.test(day) ? t`dall’${day}` : t`dal ${day}`
  }
}
