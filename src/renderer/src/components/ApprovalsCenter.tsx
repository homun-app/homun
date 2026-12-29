// «To approve» (mockups approved on 29 December 2026): first what waits for you, then what was already decided,
// then what the bots may do without asking. Nothing here approves many things at once.
import { Trans, Plural, useLingui } from '@lingui/react/macro'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { defaultAvatar } from '../../../shared/avatar'
import { markHiddenCharacters } from '../../../shared/hidden-characters'
import type { ApprovalLogRow, ApprovalsCenterRow } from '../../../shared/types'
import { useBotInfo } from '../bot/use-bot'
import { byUrgency, expiredToResume, openRequest, visibleApprovalsRows, approvalsFilterCounts, APPROVALS_FILTERS, REGISTRO_FILTERS, type ApprovalType, type ApprovalsTab, type RegistroFilter } from '../lib/approvals-center'
import { decisionRows } from '../lib/decisions'
import { checkGrants } from '../lib/grant-check'
import { useAgo } from '../lib/use-ago'
import { api, useStore } from '../store'
import { ResumeRequest } from './ApprovalCard'
import { CenterCard, RequestTitle } from './CenterCard'
import { DecisionColumn, DecisionList, TeamAlone, useDecisionLine, useDecisionName, type Cards } from './Decisions'
import { PermissionList, type Permission } from './Permissions'
import { Avatar } from './ui/avatar'
import { Code } from './ui/code'
import { ShieldCheck } from './ui/glyphs'
import { PanelAlert, PanelButton, PanelWaiting } from './ui/side-panel'
import { Text } from './ui/text'
import { PageEmpty, PageFilter, PageGroup, PageRest, PageRow, PageSearch, WidePage } from './ui/wide-page'

export interface RegistroInitial {
  log?: ApprovalLogRow[]
  grants?: Permission[]
  cards?: Cards
}

/** From how many requests on it helps to choose a kind. */
const MANY = 4
/** For these, what would be asked again is the command itself. */
const COMMANDS = ['run-command', 'comando_mac']
/** How many decisions a long list shows before you reach its end. */
const PAGE = 60

export function ApprovalsCenter({ registroInitial }: { registroInitial?: RegistroInitial } = {}): ReactNode {
  const { i18n, t } = useLingui()
  const ago = useAgo()
  const agents = useStore((s) => s.agents)
  const teams = useStore((s) => s.groups)
  const approvalsAll = useStore((s) => s.approvalsAll)
  const approvalsSnoozed = useStore((s) => s.approvalsSnoozed)
  const chosen = useStore((s) => s.approvalsFocusId)
  const tab = useStore((s) => s.approvalsView)
  const setTab = useStore((s) => s.setApprovalsView)
  const unsnooze = useStore((s) => s.approvalsUnsnooze)
  const [kind, setKind] = useState<'all' | ApprovalType>('all')
  const [outcome, setOutcome] = useState<RegistroFilter>('all')
  const [who, setWho] = useState('')
  const [q, setQ] = useState('')
  const [many, setMany] = useState(PAGE)
  const [open, setOpen] = useState<string | null>(null)
  const [log, setLog] = useState<ApprovalLogRow[] | null>(registroInitial?.log ?? null)
  const [cards, setCards] = useState<Cards>(registroInitial?.cards ?? {})
  const [logFailed, setLogFailed] = useState(false)
  const [grants, setGrants] = useState<Permission[] | null>(registroInitial?.grants ?? null)
  const [grantsFailed, setGrantsFailed] = useState(false)

  const reading = useRef(0)
  const readLog = (): void => {
    const current = ++reading.current
    void api.approvalsLog(200).then(async (rows) => {
      if (current !== reading.current) return
      setLogFailed(false)
      setLog(rows)
      // without them each row still has the words of its tool
      const said = await api.approvalsCards(rows.flatMap((r) => r.entryId === undefined ? [] : [r.entryId])).catch(() => null)
      if (said && current === reading.current) setCards(said)
    }).catch(() => { if (current === reading.current) setLogFailed(true) })
  }
  const checking = useRef(0)
  /** False when it is not sure that the permission is gone. */
  const readGrants = async (revoke?: number): Promise<boolean> => {
    const current = ++checking.current
    const { rows, error } = await checkGrants(api, revoke)
    if (current === checking.current) {
      setGrantsFailed(rows === null)
      if (rows) setGrants(rows)
    }
    return error === null
  }
  useEffect(() => {
    if (registroInitial) return
    // The expired requests of the first tab come from the same log.
    readLog()
    void readGrants()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, approvalsAll])

  const seen = useRef(tab)
  useEffect(() => {
    if (seen.current === tab) return
    seen.current = tab
    setQ(''); setWho(''); setOutcome('all'); setKind('all'); setOpen(null); setMany(PAGE)
  }, [tab])

  const word = q.trim().toLowerCase()
  const name = useDecisionName(cards)
  const line = useDecisionLine()
  const parentOf = useMemo(() => new Map(agents.map((a) => [a.id, a.parentId ?? a.id])), [agents])
  const team = teams.find((g) => who === `team:${g.id}`)
  const mine = (agentId: string): boolean => {
    const bot = parentOf.get(agentId) ?? agentId
    return !who || (team ? team.members.some((m) => m.agentId === bot) : bot === who)
  }
  const decisions = decisionRows((log ?? []).filter((r) => mine(r.agentId) && (!word || `${name(r)} ${line(r)}`.toLowerCase().includes(word))), outcome, name)
  const decision = decisions.find((r) => r.key === open)
  useEffect(() => {
    if (!decision) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return
      if (e.target instanceof Element && e.target.closest('[role="menu"], [role="dialog"], [data-radix-popper-content-wrapper]')) return
      e.preventDefault()
      setOpen(null)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [decision])

  const now = Date.now()
  const rows = visibleApprovalsRows(approvalsAll, approvalsSnoozed, now)
  const waitingRows = byUrgency(kind === 'all' ? rows : rows.filter((r) => r.category === kind))
  const held = useRef<string | null>(null)
  const first = openRequest(waitingRows, chosen, held.current)
  useLayoutEffect(() => {
    // the one you picked went away, perhaps put off: when it comes back it waits its turn like the others
    if (chosen !== null && held.current === chosen && first?.approvalId !== chosen) useStore.setState({ approvalsFocusId: null })
    held.current = first?.approvalId ?? null
  })
  const expired = expiredToResume(log ?? [], now)
  const putOff = approvalsAll.length - rows.length

  const note = <Text size="small" tone="muted" shrink={false}><Trans>Nessuna richiesta di dati tuoi, pagamenti o invii passa senza di te.</Trans></Text>
  const waiting = (): ReactNode => {
    if (!approvalsAll.length && !expired.length) return (
      <PageEmpty testId="approvals-empty" title={<Trans>Niente da approvare</Trans>} end={<PanelButton data-testid="approvals-open-registro" onClick={() => setTab('registro')}><Trans>Guarda le già decise</Trans></PanelButton>}>
        <Trans>Quando un bot avrà bisogno del tuo sì, lo trovi qui.</Trans>
      </PageEmpty>
    )
    const others = waitingRows.filter((r) => r !== first)
    return <>
      {!rows.length && !expired.length && <PageEmpty title={<Trans>Niente da approvare adesso</Trans>} />}
      {first && <CenterCard key={`${first.agentId}:${first.approvalId}`} r={first} now={now} />}
      {rows.length > 0 && !first && <PageEmpty title={<Trans>Nessuna richiesta di questo tipo</Trans>} end={<PanelButton onClick={() => setKind('all')}><Trans>Mostra tutte</Trans></PanelButton>} />}
      {others.length > 0 && <PageGroup title={<Trans>Poi</Trans>} testId="approvals-next">
        {others.map((r) => <WaitingRow key={`${r.agentId}:${r.approvalId}`} r={r} when={ago(r.when, now)} />)}
      </PageGroup>}
      {putOff > 0 && <PanelAlert icon={ShieldCheck} end={<PanelButton data-testid="approvals-unsnooze" onClick={unsnooze}><Trans>Mostra ora</Trans></PanelButton>}>
        <Plural value={putOff} one="# richiesta rimandata è ancora in attesa." other="# richieste rimandate sono ancora in attesa." />
      </PanelAlert>}
      {expired.length > 0 && <PageGroup title={<Trans>Scadute senza risposta</Trans>} testId="approvals-expired">
        {expired.map((r) => <PageRow key={r.key} mark={<BotMark id={r.agentId} />} name={name(r)} hint={markHiddenCharacters(r.resume!.what || name(r))}
          detail={<Trans>{r.botName} · non eseguita, scaduta da {ago(r.at, now)}</Trans>} note={COMMANDS.includes(r.tool) && r.resume!.what && <Code inline tone="muted">{markHiddenCharacters(r.resume!.what)}</Code>} end={<ResumeRequest agentId={r.agentId} entryId={r.resume!.entryId} onDone={readLog} />} />)}
      </PageGroup>}
      {note}
    </>
  }

  const nothing = <PageEmpty testId="approvals-nothing" title={<Trans>Non trovo niente</Trans>} end={<PanelButton onClick={() => { setQ(''); setWho(''); setOutcome('all') }}><Trans>Togli ricerca e filtri</Trans></PanelButton>}><Trans>Prova con altre parole, o togli i filtri.</Trans></PageEmpty>
  const loading = <PanelWaiting label={t`Caricamento…`} />
  const decided = (): ReactNode => {
    if (logFailed && log === null) return <PanelAlert tone="bad" testId="approvals-failed" end={<PanelButton onClick={readLog}><Trans>Riprova</Trans></PanelButton>}><Trans>Non riesco a leggere le decisioni</Trans></PanelAlert>
    if (log === null) return loading
    if (!log.length) return <PageEmpty testId="approvals-no-log" title={<Trans>Ancora nessuna decisione</Trans>}><Trans>Quello che consenti o rifiuti resta scritto qui.</Trans></PageEmpty>
    return <>
      {team && <TeamAlone team={team.id} />}
      {decisions.length ? <DecisionList rows={decisions.slice(0, many)} name={name} open={open} onOpen={setOpen} /> : nothing}
      {decisions.length > many && <PageRest onMore={() => setMany((n) => n + PAGE)} />}
    </>
  }
  const permissions = (): ReactNode => {
    if (grantsFailed && grants === null) return <PanelAlert tone="bad" end={<PanelButton onClick={() => void readGrants()}><Trans>Riprova</Trans></PanelButton>}><Trans>Non riesco a leggere i permessi</Trans></PanelAlert>
    if (grants === null) return loading
    return <PermissionList grants={grants} onRevoke={readGrants}
      onRoutines={async (id, on) => {
        const saved = await api.grantRoutines(id, on).then(() => true, () => false)
        // what is shown is what is in force
        await readGrants()
        return saved
      }} />
  }

  const counts = approvalsFilterCounts(rows)
  const bots = [...new Set((log ?? []).filter((r) => r.agentId).map((r) => parentOf.get(r.agentId) ?? r.agentId))]
  const nameOf = (id: string): string => agents.find((a) => a.id === id)?.name ?? log?.find((r) => r.agentId === id)?.botName ?? id
  const filters = tab === 'richieste'
    ? (rows.length >= MANY || kind !== 'all') && <PageFilter<'all' | ApprovalType> testId="approvals-filters" label={t`Filtra per tipo`} value={kind} onChange={setKind}
      options={[{ value: 'all', label: t`Ogni tipo` }, ...APPROVALS_FILTERS.filter((f) => counts[f.id] > 0 || kind === f.id).map((f) => ({ value: f.id, label: i18n._(f.label), count: counts[f.id] }))]} />
    : tab === 'registro' && !!log?.length && <>
      <PageFilter testId="approvals-bots" label={t`Filtra per bot`} value={who} onChange={setWho}
        options={[{ value: '', label: t`Tutti i bot` }, ...bots.map((id) => ({ value: id, label: nameOf(id) })), ...teams.map((g) => ({ value: `team:${g.id}`, label: g.name }))]} />
      <PageFilter<RegistroFilter> testId="approvals-filters" label={t`Filtra per esito`} value={outcome} onChange={setOutcome}
        options={[{ value: 'all', label: t`Ogni esito` }, ...REGISTRO_FILTERS.map((f) => ({ value: f.id, label: i18n._(f.label) }))]} />
    </>
  return (
    <section aria-label={t`Da approvare`}>
      <WidePage<ApprovalsTab> title={t`Da approvare`} testId="approvals-center" tabTestId={(id) => `approvals-tab-${id}`} value={tab} onChange={setTab} end={filters}
        search={tab === 'registro' && <PageSearch testId="approvals-search" label={t`Cerca tra le decisioni`} value={q} onChange={setQ} />}
        tabs={[
          { id: 'richieste', label: t`Aspettano te`, count: rows.length, countLabel: t`${rows.length} da approvare` },
          { id: 'registro', label: t`Già decise` },
          { id: 'permessi', label: t`Permessi` }
        ]}
        detail={tab === 'registro' && decision && <DecisionColumn key={decision.key} decision={decision} name={name(decision)} card={decision.entryId === undefined ? undefined : cards[decision.entryId]} grants={grants ?? []} onRevoke={readGrants} onClose={() => setOpen(null)} />}>
        {tab === 'richieste' ? waiting() : tab === 'registro' ? decided() : permissions()}
      </WidePage>
    </section>
  )
}

function BotMark({ id }: { id: string }): ReactNode {
  const avatar = useBotInfo(id)?.avatar ?? defaultAvatar(id, false)
  return <Avatar family={avatar.family} color={avatar.color} size="sm" />
}

/** A request that waits its turn: a click opens it in place of the first. */
function WaitingRow({ r, when }: { r: ApprovalsCenterRow; when: string }): ReactNode {
  const { t } = useLingui()
  return <PageRow testId="approvals-next-row" dataId={r.approvalId} mark={<BotMark id={r.botId} />} name={<RequestTitle r={r} />} detail={r.squad?.name ?? t`La tua chat`} when={when}
    onClick={() => useStore.setState({ approvalsFocusId: r.approvalId })} />
}
