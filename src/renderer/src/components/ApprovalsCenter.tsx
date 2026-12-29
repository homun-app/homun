import type { MessageDescriptor } from '@lingui/core'
import { msg } from '@lingui/core/macro'
import { useLingui, Plural, Trans } from '@lingui/react/macro'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { defaultAvatar } from '../../../shared/avatar'
import { markHiddenCharacters } from '../../../shared/hidden-characters'
import { toolActionPhrase, toolDisplayName } from '../../../shared/tool-names'
import type { SendMessagePayload, ApprovalsCenterRow, SquadPendingApprovalInfo, ApprovalLogRow } from '../../../shared/types'
import { useBotInfo } from '../bot/use-bot'
import {
  approvalAskTitle, approvalChoicesOf, approvalChoiceId, approvalChoiceReason, type ApprovalChoice,
  groupGrantsByBot, type GrantLike
} from '../lib/approval-app'
import {
  visibleApprovalsRows, groupApprovalsRows, approvalsFilterCounts, APPROVALS_FILTERS,
  registroModel, registroWhen, registroGrant, matchesRegistroFilter, REGISTRO_FILTERS, expiredToResume,
  type ApprovalType, type ApprovalsGroup, type RegistroFilter, type RegistroRow
} from '../lib/approvals-center'
import { phraseInWords, requestText } from '../lib/ui-text'
import { useAnswer } from '../lib/use-answer'
import { useDraftActions } from '../lib/use-draft-actions'
import { api, useStore } from '../store'
import { ResumeRequest } from './ApprovalCard'
import { capital } from '../lib/use-when'
import { FileRequest, fileFacts } from './FileRequest'
import { DraftConnection } from './DraftConnection'
import { isOwnRequest, OwnRequestActions, OwnRequestBody, OwnRequestTitle } from './OwnRequest'
import { SettingsGroup } from './settings/SettingsGroup'
import { SettingsNote, SettingsRow } from './settings/SettingsRow'
import { Avatar } from './ui/avatar'
import { Button, buttonVariants } from './ui/button'
import { Card } from './ui/card'
import { CardBlock } from './ui/chat-card'
import { Code } from './ui/code'
import { DataTable, Folded, type DataTableColumn } from './ui/data-table'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './ui/dropdown-menu'
import { EmptyState } from './ui/empty-state'
import { ListGroup } from './ui/list-group'
import { ListRow } from './ui/list-row'
import { PageHeader } from './ui/page-header'
import { PageShell, type PageWidth } from './ui/page-shell'
import { Row } from './ui/row'
import { Select } from './ui/select'
import { Stack } from './ui/stack'
import { Text } from './ui/text'
import { Textarea } from './ui/textarea'
import { UnderlineTabs } from './ui/underline-tabs'

export const CENTER_WIDTH: PageWidth = 'page'

const CATEGORY_LABEL: Record<SquadPendingApprovalInfo['category'], MessageDescriptor> = {
  'dati-tuoi': msg`I tuoi dati`,
  pagamento: msg`Pagamento`,
  invio: msg`Invio verso fuori`,
  'sito-interattivo': msg`Azione su un sito`,
  mac: msg`Il tuo Mac`,
  squadra: msg`Squadra`,
  altro: msg`Altro`
}

const WHY_LABEL: Record<string, MessageDescriptor> = {
  contaminato: msg`contenuti non fidati nel turno`,
  revisore: msg`il revisore non è sicuro`,
  fisso: msg`sempre a te`
}

function timeAgo(when: number, now: number): MessageDescriptor {
  const s = Math.max(0, Math.round((now - when) / 1000))
  if (s < 60) return msg`${s} s`
  const m = Math.round(s / 60)
  if (m < 60) return msg`${m} min`
  const h = Math.round(m / 60)
  if (h < 24) return msg`${h} h`
  return msg`${Math.round(h / 24)} g`
}

type ApprovalsView = 'richieste' | 'registro'

export function CenterCard({ r, now, count, team = false }: {
  r: ApprovalsCenterRow
  now: number
  count?: string
  /** in the page of one team: nothing to put off, and the row leaves that page at once */
  team?: boolean
}) {
  const { i18n, t } = useLingui()
  const lang = i18n.locale === 'en' ? 'en' : 'it'
  const phrase = requestText(r, lang)
  const elapsed = i18n.t(timeAgo(r.when, now))
  const avatar = useBotInfo(r.botId)?.avatar ?? defaultAvatar(r.botId, false)
  const openGroup = useStore((s) => s.openGroup)
  const setApprovalsOpen = useStore((s) => s.setApprovalsOpen)
  const resolveApproval = useStore((s) => s.resolveApproval)
  const refreshSquadData = useStore((s) => s.refreshSquadData)
  const snooze = useStore((s) => s.approvalsSnooze)
  const message = r.meta?.message as SendMessagePayload | undefined
  const draft = message?.type === 'draft' ? message : undefined
  const actions = useDraftActions(r.agentId, r.entryId, draft?.body ?? '')
  const { editing, body, setBody, busy } = actions
  const input = r.meta?.input as { command?: unknown; target?: string; action?: string } | undefined
  const change = r.tool === 'update_state' ? input : undefined
  const title = draft?.channel === 'email' ? t`${r.botName} vuole inviare un’e-mail`
    : draft ? t`${r.botName} vuole inviare un messaggio`
    : r.tool === 'scrivi_file' ? t`${r.botName} vuole salvare un file sul tuo Mac`
    : r.tool === 'screen_read' ? t`${r.botName} · Schermo del bot`
    : change?.target === 'delivery_zone' ? t`${r.botName} propone un cambio del fuso di consegna`
    : change?.target === 'member_model' ? t`${r.botName} propone un cambio di modello`
    : change?.action === 'delegate' ? t`${r.botName} propone di creare e attivare una routine`
    : i18n.t(approvalAskTitle(r.tool, r.meta, r.botName, lang))
  // «on your Mac», «send an email»: the title already says what is at stake.
  const categoryInTitle = r.category === 'altro' || (!!draft && r.category === 'invio')
    || (r.category === 'mac' && (r.tool === 'scrivi_file' || r.tool === 'comando_mac'))
    || (r.category === 'sito-interattivo' && toolActionPhrase(r.tool, lang) !== null)
  const why = [categoryInTitle ? null : i18n.t(CATEGORY_LABEL[r.category]), r.why && i18n.t(WHY_LABEL[r.why]!), r.fromSubagent && t`tramite un sottoagente`].filter(Boolean).join(' · ')
  // Compared as values, never searched in the sentence: «banca.it» is also inside «banca.it.example».
  const asked = r.isDraft ? undefined : r.meta?.ui as { id?: string; values?: Record<string, unknown> } | undefined
  const saidAddress = (address: string): boolean => asked?.id === 'card.browserAsk' ? asked.values?.url === address
    : (asked?.id === 'card.fill' || asked?.id === 'card.fillAsk') && asked.values?.origin === address
  const [url, origin] = [r.preview?.url, r.preview?.origin].map((address) => address && !saidAddress(address) ? address : null)
  // Draft entries usually repeat the subject or the recipient.
  const showPhrase = phrase && phrase !== title && phrase !== r.preview?.subject && phrase !== r.preview?.to
  const choices = approvalChoicesOf(
    r.tool,
    { ...(r.meta ?? {}), ...(r.why === 'fisso' ? { squadAlwaysAsk: true } : {}) },
    { isDraft: r.isDraft, category: r.category }
  )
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
  const resolve = (decision: 'allow' | 'deny', mode: 'once' | 'turn' | 'minutes10' | 'always' | 'site' | 'mission' | 'server-reads', scope?: import('../../../shared/types').GrantScope): void => {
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
  return (
    <article>
      <Card testId="approvals-center-card" data-approval-id={r.approvalId} className="flex flex-col gap-nav-inset wrap-anywhere">
        <Row gap="tight">
          <Avatar family={avatar.family} color={avatar.color} size="sm" />
          <Text as="h2" weight="semibold" className="flex-1 text-chat" title={count}>{own ? <OwnRequestTitle meta={r.meta} bot={r.botName} /> : markHiddenCharacters(title)}</Text>
          <Text as="span" size="small" tone="muted" className="max-w-1/2 text-right">
            {team ? null : r.squad ? (
              <Button variant="link" title={t`Apri la squadra`} aria-label={t`Apri la squadra ${r.squad.name}`}
                onClick={() => { openGroup(r.squad!.id); setApprovalsOpen(false) }}>
                {r.squad.name}
              </Button>
            ) : <Text as="span" size="inherit"><Trans>La tua chat</Trans></Text>}
            <Text as="span" size="inherit">{team ? <Trans>da {elapsed}</Trans> : <Trans>, da {elapsed}</Trans>}</Text>
          </Text>
        </Row>
        {own ? <OwnRequestBody meta={r.meta} phrase={phrase} /> : fileFacts(r.meta) ? <FileRequest meta={r.meta} phrase={(r.meta?.ui as { id?: string } | undefined)?.id === 'card.fileWrite' ? undefined : phrase} /> : showPhrase && <Text>{markHiddenCharacters(phrase)}</Text>}
        {!own && typeof input?.command === 'string' && <Code className="max-h-40" testId="request-command">{markHiddenCharacters(input.command)}</Code>}
        {r.preview && (r.preview.to || r.preview.subject || url || origin) && (
          <div>
            {r.preview.to && <Text><Text as="span" tone="muted"><Trans>A</Trans></Text><Text as="span">{' '}{markHiddenCharacters(r.preview.to)}</Text></Text>}
            {r.preview.subject && <Text><Text as="span" tone="muted"><Trans>Oggetto</Trans></Text><Text as="span">{' '}{markHiddenCharacters(r.preview.subject)}</Text></Text>}
            {url && <Text>{markHiddenCharacters(url.replace(/^https?:\/\//, ''))}</Text>}
            {origin && <Text>{markHiddenCharacters(origin.replace(/^https?:\/\//, ''))}</Text>}
          </div>
        )}
        {draft && !editing && !draft.bodyLocked && (
          <CardBlock>
            <Text className="max-h-48 overflow-auto whitespace-pre-wrap">{markHiddenCharacters(draft.body ?? '')}</Text>
          </CardBlock>
        )}
        {/* sent along with the text: a yes from here must show them too, as in the chat */}
        {draft?.extraArgs?.length ? (
          <CardBlock className="flex flex-col gap-1">
            <Text size="small" tone="muted"><Trans>Altri parametri (verranno inviati così):</Trans></Text>
            {draft.extraArgs.map((p) => (
              <Text key={p.key} size="small">
                <Code inline tone="muted">{markHiddenCharacters(p.key)}:</Code> <Code inline tone="card">{markHiddenCharacters(p.value)}</Code>
              </Text>
            ))}
          </CardBlock>
        ) : null}
        {why && <Text size="small" tone={r.why && r.why !== 'fisso' ? 'waiting' : 'muted'} testId="approval-why">{capital(why)}</Text>}
        {r.meta?.readExternal === true && <Text tone="waiting" testId="approval-read-external"><Trans>Prima di chiedere, il bot ha letto contenuti esterni: controlla che sia davvero ciò che vuoi.</Trans></Text>}
        {actions.connection && <DraftConnection name={actions.connection} confirm={actions.confirm} keep={actions.keep} />}
        {error !== null && <Text role="alert" tone="destructive">{error}</Text>}
        {actions.failed && <Text role="alert" tone="destructive"><Trans>Operazione non riuscita.</Trans></Text>}
        {editing && (
          <Stack gap="tight">
            <Textarea min="md" surface="card"
              disabled={busy}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              aria-label={i18n.t(msg`Il testo della bozza`)}
            />
            <Row gap="tight">
              <Button disabled={busy || !body.trim()} onClick={actions.save}>
                <Trans>Salva</Trans>
              </Button>
              <Button variant="ghost" disabled={busy} onClick={actions.cancel}>
                <Trans>Annulla</Trans>
              </Button>
            </Row>
          </Stack>
        )}
        {!editing && (
          <Row gap="tight" wrap>
            {own ? (
              <OwnRequestActions meta={r.meta} agentId={r.agentId} botId={r.botId} approvalId={r.approvalId} via={via}
                onDone={() => { if (via === 'notification') clearNotificationFocus() }} />
            ) : r.isDraft ? (
              <>
                <Button
                  data-testid="approval-draft-send"
                  disabled={!!actions.connection || busy || !draft?.via}
                  onClick={actions.send}
                >
                  <Trans>Invia</Trans>
                </Button>
                <Button
                  variant="secondary"
                  data-testid="approval-draft-edit"
                  disabled={busy || !draft || draft.bodyLocked}
                  onClick={actions.startEdit}
                >
                  <Trans>Modifica</Trans>
                </Button>
                <Button
                  variant="secondary"
                  data-testid="approval-deny"
                  disabled={busy}
                  onClick={actions.discard}
                >
                  <Trans>Rifiuta</Trans>
                </Button>
              </>
            ) : (
              <>
                <Button
                  data-testid="approval-allow-once"
                  disabled={saving}
                  onClick={() => resolve('allow', 'once')}
                >
                  {r.tool === 'screen_read' ? <Trans id="screen.once">Usa per questo incarico</Trans>
                    : change?.target === 'delivery_zone' ? <Trans id="delivery.change">Cambia fuso</Trans>
                    : change?.target === 'member_model' ? <Trans id="team.changeModel">Cambia modello</Trans>
                    : change?.action === 'delegate' ? <Trans id="routine.activateForMember">Crea e attiva</Trans>
                    : <Trans>Consenti una volta</Trans>}
                </Button>
                {choices.length > 0 && (
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      data-testid="approval-altre-scelte"
                      disabled={saving}
                      className={buttonVariants({ variant: 'secondary' })}
                    >
                      <Trans>Altre scelte ▾</Trans>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start">
                      {choices.map((c) => (
                        <DropdownMenuItem
                          key={approvalChoiceId(c)}
                          data-testid={`approval-choice-${approvalChoiceId(c)}`}
                          disabled={c.disabled === true}
                          title={choiceTitleOf(c)}
                          onClick={() => decideChoice(c)}
                        >
                          {voceDiMenu(c, choiceLabelOf(c))}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
                <Button
                  variant="secondary"
                  data-testid="approval-deny"
                  disabled={saving}
                  onClick={() => resolve('deny', 'once')}
                >
                  <Trans>Rifiuta</Trans>
                </Button>
              </>
            )}
            {!team && <Button
              variant="ghost"
              data-testid="approval-snooze"
              title={t`Sparisce da qui per un’ora e resta in attesa nel bot`}
              onClick={() => snooze(r.approvalId)}
            >
              <Trans>Rimanda</Trans>
            </Button>}
          </Row>
        )}
      </Card>
    </article>
  )
}

function GroupSection({ g, now }: { g: ApprovalsGroup; now: number }) {
  const { i18n } = useLingui()
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const byCategory = new Map<string, ApprovalsCenterRow[]>()
  for (const r of g.rows) {
    const list = byCategory.get(r.category) ?? []
    list.push(r)
    byCategory.set(r.category, list)
  }
  const shown: ApprovalsCenterRow[] = []
  const hidden: Array<{ category: string; rows: ApprovalsCenterRow[] }> = []
  for (const [category, rows] of byCategory) {
    if (rows.length > 3 && !expanded[category]) {
      shown.push(...rows.slice(0, 3))
      hidden.push({ category, rows: rows.slice(3) })
    } else {
      shown.push(...rows)
    }
  }
  const firstWords = (r: ApprovalsCenterRow): string => {
    const text = markHiddenCharacters(requestText(r, i18n.locale === 'en' ? 'en' : 'it')).replace(/\.$/, '')
    return text.length > 60 ? `${text.slice(0, 60)}…` : text
  }
  const count = g.kind === 'squad' ? i18n.t(msg`squadra · ${g.rows.length}`) : i18n.t(msg`bot · ${g.rows.length}`)
  return (
    <Stack
      gap="none"
      className="gap-btn-inset"
      role="region"
      aria-label={g.kind === 'squad' ? g.squad!.name : g.bot!.botName}
      aria-description={count}
      testId="approvals-center-group"
    >
      {shown.map((r) => <CenterCard key={`${r.agentId}:${r.approvalId}`} r={r} now={now} count={count} />)}
      {hidden.map((h) => (
        <Row key={h.category} className="justify-between">
          <Text as="span" tone="muted" truncate className="flex-1">
            +{h.rows.length} {firstWords(h.rows[0]!)}, <Trans>di {h.rows[0]!.botName}</Trans>
          </Text>
          <Button variant="ghost" size="sm" onClick={() => setExpanded((v) => ({ ...v, [h.category]: true }))}>
            <Trans>Vedi</Trans>
          </Button>
        </Row>
      ))}
    </Stack>
  )
}

export interface RegistroInitial {
  log?: ApprovalLogRow[]
  grants?: GrantLike[]
}

export function ApprovalsCenter({ registroInitial }: { registroInitial?: RegistroInitial } = {}) {
  const { i18n, t } = useLingui()
  const approvalsAll = useStore((s) => s.approvalsAll)
  const approvalsSnoozed = useStore((s) => s.approvalsSnoozed)
  const approvalsFocusId = useStore((s) => s.approvalsFocusId)
  const setApprovalsOpen = useStore((s) => s.setApprovalsOpen)
  const approvalsView = useStore((s) => s.approvalsView)
  const setApprovalsView = useStore((s) => s.setApprovalsView)
  const unsnooze = useStore((s) => s.approvalsUnsnooze)
  const [filter, setFilter] = useState<'all' | ApprovalType>('all')
  const [registroFilter, setRegistroFilter] = useState<RegistroFilter>('all')
  const [log, setLog] = useState<ApprovalLogRow[] | null>(registroInitial?.log ?? null)
  const [grants, setGrants] = useState<GrantLike[] | null>(registroInitial?.grants ?? null)
  const revision = useRef(0)
  const [loadFailed, setLoadFailed] = useState(false)
  const reloadRegistro = (): void => {
    const current = ++revision.current
    setLoadFailed(false)
    void Promise.all([api.approvalsLog(200), api.grantsList()]).then(([history, active]) => {
      if (current !== revision.current) return
      setLog(history)
      setGrants(active)
    }).catch(() => {
      if (current === revision.current) setLoadFailed(true)
    })
  }
  useEffect(() => {
    // The expired requests of the first tab come from the same log.
    if (!registroInitial) reloadRegistro()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [approvalsView, approvalsAll])
  const now = Date.now()
  const rows = visibleApprovalsRows(approvalsAll, approvalsSnoozed, now)
  const counts = approvalsFilterCounts(rows)
  const filtered = filter === 'all' ? rows : rows.filter((r) => r.category === filter)
  const grouped = groupApprovalsRows(filtered)
  const registro = approvalsView === 'registro'
  const expired = expiredToResume(log ?? [], now)
  const putOff = approvalsAll.length - rows.length
  const empty = !registro && !approvalsAll.length && !expired.length
  const selected = registro ? registroFilter : filter
  const options = registro
    ? REGISTRO_FILTERS.map((f) => ({ ...f, count: log?.filter((r) => matchesRegistroFilter(r, f.id)).length ?? 0 }))
    : APPROVALS_FILTERS.map((f) => ({ ...f, count: counts[f.id] }))

  useEffect(() => {
    if (!approvalsFocusId) return
    const el = document.querySelector(`[data-approval-id="${CSS.escape(approvalsFocusId)}"]`)
    if (el) {
      el.scrollIntoView({ block: 'center' })
      useStore.setState({ approvalsFocusId: null })
    }
  }, [approvalsFocusId, grouped])

  return (
    <section aria-label={t`Da approvare`}>
      <PageShell
        width={CENTER_WIDTH}
        z={20}
        testId="approvals-center"
        header={
          <PageHeader
            title={t`Da approvare`}
            back={{ onClick: () => setApprovalsOpen(false), label: t`Chiudi`, testId: 'approvals-center-close' }}
          />
        }
        toolbar={empty ? undefined : (
          <>
            <UnderlineTabs<ApprovalsView>
              tabs={[['richieste', t`Richieste, ${rows.length}`], ['registro', t`Registro`]]}
              value={approvalsView}
              onChange={setApprovalsView}
              testId="approvals-center-tabs"
              tabTestId={(id) => `approvals-tab-${id}`}
              className="min-w-0 flex-1"
            />
            <Select
              data-testid="approvals-filters"
              aria-label={registro ? t`Filtra per esito` : t`Filtra per tipo`}
              className="w-auto max-w-1/2"
              value={selected}
              onChange={(e) => {
                if (registro) setRegistroFilter(e.target.value as RegistroFilter)
                else setFilter(e.target.value as typeof filter)
              }}
            >
              <option value="all">{registro ? t`Tutti gli esiti` : t`Tutti i tipi`}</option>
              {options.map(({ id, label, count }) => (count > 0 || selected === id) && (
                <option key={id} value={id}>{t`${i18n.t(label)} · ${count}`}</option>
              ))}
            </Select>
          </>
        )}
        contentClassName="flex flex-col gap-5"
      >
        {empty ? (
          <EmptyState
            titolo={<Trans>Niente da approvare</Trans>}
            frase={<Trans>Quando un bot avrà bisogno del tuo sì, lo trovi qui.</Trans>}
            azione={
              <Button variant="secondary" className="mt-label-gap" data-testid="approvals-open-registro" onClick={() => setApprovalsView('registro')}>
                <Trans>Guarda il registro</Trans>
              </Button>
            }
          />
        ) : registro ? (
          loadFailed ? (
            <Row role="alert" wrap gap="tight">
              <Trans>Impossibile caricare il registro e i consensi attivi.</Trans>
              <Button variant="secondary" size="sm" onClick={reloadRegistro}><Trans>Riprova</Trans></Button>
            </Row>
          ) : <RegistroView log={log} grants={grants} filter={registroFilter} reload={reloadRegistro} />
        ) : (
          <>
            {rows.length > 0 && (
              <Stack gap="none" className="gap-btn-inset">
                {grouped.map((g) => <GroupSection key={g.kind === 'squad' ? `s${g.squad!.id}` : `b${g.bot!.botId}`} g={g} now={now} />)}
                {!filtered.length && <Text tone="muted"><Trans>Nessuna richiesta di questo tipo.</Trans></Text>}
              </Stack>
            )}
            {putOff > 0 && (
              <Row gap="tight" wrap>
                <Text tone="muted"><Plural value={putOff} one="# richiesta rimandata è ancora in attesa." other="# richieste rimandate sono ancora in attesa." /></Text>
                <Button variant="ghost" size="sm" data-testid="approvals-unsnooze" onClick={unsnooze}><Trans>Mostra ora</Trans></Button>
              </Row>
            )}
            {expired.length > 0 && (
              <ListGroup titolo={<Trans>Scadute senza risposta</Trans>}>
                {expired.map((r) => (
                  <ListRow
                    key={r.key}
                    titolo={r.resume!.what ? t`${toolDisplayName(r.tool, i18n.locale === 'en' ? 'en' : 'it')}: ${markHiddenCharacters(r.resume!.what)}` : markHiddenCharacters(phraseInWords(r.phrase, { lang: i18n.locale === 'en' ? 'en' : 'it' }, r.tool))}
                    sottotitolo={<Trans>{r.botName} · non eseguita, scaduta da {i18n.t(timeAgo(r.at, now))}</Trans>}
                    azione={<ResumeRequest agentId={r.agentId} entryId={r.resume!.entryId} onDone={reloadRegistro} />}
                  />
                ))}
              </ListGroup>
            )}
            <Text size="small" tone="muted"><Trans>Nessuna richiesta di dati tuoi, pagamenti o invii passa senza di te.</Trans></Text>
          </>
        )}
      </PageShell>
    </section>
  )
}

function RegistroView({ log, grants, filter, reload }: {
  log: ApprovalLogRow[] | null
  grants: GrantLike[] | null
  filter: RegistroFilter
  reload(): void
}): ReactNode {
  const { i18n, t } = useLingui()
  const agents = useStore((s) => s.agents)
  const lang = i18n.locale === 'en' ? 'en' : 'it'
  const [failedGrant, setFailedGrant] = useState<number | null>(null)
  const revoke = async (id: number): Promise<void> => {
    setFailedGrant(null)
    try {
      const result = await api.grantRevoke(id)
      if (!result?.ok) setFailedGrant(id)
    } catch {
      setFailedGrant(id)
    } finally {
      // A lost reply can also follow a successful deletion.
      reload()
    }
  }
  const category = (tool: string): string => {
    switch (tool) {
      case 'command': return t`Comando`
      case 'app': return t`Applicazione`
      case 'site': return t`Sito web`
      case 'login': return t`Login`
      case 'read': return t`Sola lettura`
      default: return t`Strumento`
    }
  }
  // Consent and resolution may be on different days from the attempt.
  const draftTime = (at: number, attempt: number): string => {
    const date = new Date(at)
    const sameDay = date.toDateString() === new Date(attempt).toDateString()
    return date.toLocaleString(lang, {
      ...(sameDay ? {} : { dateStyle: 'short' as const }),
      timeStyle: 'short', hour12: false
    })
  }
  const rows = registroModel(log ?? [], filter)
  const now = Date.now()
  const decider = (r: RegistroRow): Parameters<typeof RegistroCell>[0] => {
    // A revocation can also follow a credential change. Its author isn't logged.
    if (r.legacy || r.kind === 'revocation') return { primary: t`Non registrato` }
    if (r.kind === 'draft') {
      const d = r.draft
      switch (d?.basis) {
        case 'manual': return { primary: t`Tu`, secondary: d.confirmedAt == null
          ? t`Consenso manuale`
          : t`Consenso manuale · ${draftTime(d.confirmedAt, r.at)}` }
        case 'rule': return { primary: t`Automatica da regola` }
        case 'request': return { primary: t`Automatica da richiesta` }
        default: return { primary: t`Origine del consenso ignota` }
      }
    }
    if (r.kind === 'auto') {
      const source = r.allowedBy?.startsWith('rule ') ? t`Regola`
        : r.allowedBy?.startsWith('grant ') ? t`Consenso` : t`Automatica`
      return { primary: source, title: r.allowedBy ?? undefined }
    }
    const via = r.viaLabel ? i18n.t(r.viaLabel) : undefined
    if (r.decision === 'expired') return { primary: t`Nessuno`, title: via }
    return { primary: via ? t`Tu` : t`Non registrato`, title: via }
  }

  const who = (r: RegistroRow): string => r.kind === 'revocation' && !r.agentId ? t`Tutti i bot` : r.botName
  const what = (r: RegistroRow): ReactNode => {
    if (r.kind === 'revocation') return <RegistroCell primary={category(r.tool)} />
    if (r.kind !== 'draft') return <RegistroCell primary={markHiddenCharacters(phraseInWords(r.phrase || r.tool, { lang }, r.tool))} title={markHiddenCharacters(r.phrase || r.tool)} />
    const d = r.draft
    if (!d) return <RegistroCell primary={t`Bozza`} />
    return <RegistroCell primary={d.requestRoot == null ? t`Bozza #${d.entryId}` : t`Bozza #${d.entryId} · Richiesta #${d.requestRoot}`} />
  }

  const columns: ReadonlyArray<DataTableColumn<RegistroRow>> = [
    {
      id: 'quando', width: 88, header: <Trans>Quando</Trans>,
      cell: (r) => {
        const when = registroWhen(r, now, lang)
        const label = typeof when === 'string' ? when : i18n.t(when)
        const attempt = label === r.time ? t`Tentativo` : t`Tentativo · ${r.time}`
        return <RegistroCell primary={label} secondary={r.kind === 'draft' ? attempt : undefined}
          title={new Date(r.at).toLocaleString(lang)} />
      }
    },
    {
      id: 'bot', width: 96, folds: true, header: <Trans>Bot</Trans>,
      cell: (r) => <RegistroCell primary={who(r)} />
    },
    {
      id: 'cosa', header: <Trans>Cosa</Trans>, grow: true,
      cell: (r) => <>{what(r)}<Folded>{[who(r), decider(r).primary, decider(r).secondary].filter(Boolean).join(' · ')}</Folded></>
    },
    { id: 'chi', width: 104, folds: true, header: <Trans>Chi ha deciso</Trans>, cell: (r) => <RegistroCell {...decider(r)} /> },
    {
      id: 'esito', header: <Trans>Esito</Trans>, width: 148,
      cell: (r) => {
        if (r.kind === 'draft') {
          const d = r.draft
          if (!d || d.outcome === 'uncertain') return <RegistroCell primary={t`Esito incerto`} />
          return <RegistroCell
            primary={d.outcome === 'confirmed' ? t`Confermato dal servizio` : t`Rifiutato dal servizio`}
            secondary={d.settledAt == null ? undefined : draftTime(d.settledAt, r.at)}
          />
        }
        return <RegistroCell
          primary={r.legacy ? t`decisione precedente al registro` : r.choice ? i18n.t(r.choice) : t`Esito incerto`}
          muted={r.decision === 'deny' || r.decision === 'expired'}
        />
      }
    }
  ]

  return (
    <Stack gap="none" className="gap-5" testId="approvals-registro">
      {log === null ? (
        <Text size="small" tone="muted"><Trans>caricamento…</Trans></Text>
      ) : (
        <DataTable columns={columns} rows={rows} rowKey={(r) => r.key} rowTestId={() => 'approvals-registro-row'}
          empty={<Text size="small" tone="muted"><Trans>Nessuna decisione registrata.</Trans></Text>}
        />
      )}
      <div className="@container" data-testid="approvals-registro-grants">
        <SettingsGroup label={<Trans>Consentiti sempre</Trans>}
          footer={<Trans>Se revochi, la volta dopo il bot torna a chiedere.</Trans>}>
          {grants?.length === 0 && <SettingsNote><Trans>Nessun consenso sempre attivo.</Trans></SettingsNote>}
          {groupGrantsByBot(grants ?? []).flatMap((group) => {
            const who = group.agentId === null ? null : agents.find((a) => a.id === group.agentId)?.name ?? group.agentId
            return group.grants.map((g) => {
              const since = new Date(g.createdAt)
              const day = since.toLocaleDateString(lang, {
                day: 'numeric', month: 'long', ...(since.getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' })
              })
              const { title, target } = registroGrant(g, who, lang)
              return (
                <SettingsRow
                  key={g.id}
                  title={<>{i18n.t(title)}{target && <> <Code inline>{markHiddenCharacters(target)}</Code></>}</>}
                  description={<>
                    {/^(8|11) /.test(day) ? t`Dall’${day}` : t`Dal ${day}`}
                    {g.expiresAt != null && t` · scade alle ${new Date(g.expiresAt).toLocaleTimeString(lang)}`}
                    {failedGrant === g.id && (
                      <Text as="span" className="block" role="alert" size="small" tone="destructive"><Trans>Revoca non confermata. Riprova.</Trans></Text>
                    )}
                  </>}
                  control={
                    <Button variant="secondary" data-testid="grant-revoke" onClick={() => { void revoke(g.id) }}>
                      <Trans>Revoca</Trans>
                    </Button>
                  }
                />
              )
            })
          })}
        </SettingsGroup>
      </div>
    </Stack>
  )
}

// Disabled menu items cannot rely on a hover tooltip.
function voceDiMenu(c: ApprovalChoice, nome: string): ReactNode {
  const motivo = c.disabled === true ? approvalChoiceReason(c) : null
  if (!motivo) return nome
  return (
    <span className="flex flex-col">
      <span>{nome}</span>
      <Text as="span" size="caption" tone="muted" shrink={false}>{motivo}</Text>
    </span>
  )
}

function RegistroCell({ primary, secondary, title, muted }: {
  primary: string
  secondary?: string
  title?: string
  muted?: boolean
}) {
  return (
    <Text as="span" className="block wrap-anywhere" tone={muted ? 'muted' : 'normal'} title={title ?? primary}>
      {primary}
      {secondary !== undefined && <Text as="span" size="small" tone="muted" className="block">{secondary}</Text>}
    </Text>
  )
}
