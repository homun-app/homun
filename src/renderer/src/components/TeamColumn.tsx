// The right column of a team, on the mockups approved on 29 December 2026: what it made on top, then
// who waits for you, who is at work, who is idle and who is done, as the jobs of a bot but with the
// portrait. A click enters one of them, here.
// Who is in the team and how it works are in its page in Settings.
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { parseMentions } from '../../../main/agent/group-turns'
import { markHiddenCharacters } from '../../../shared/hidden-characters'
import type { GroupInfo, GroupMessageInfo, LibraryItemInfo, MemberWork } from '../../../shared/types'
import type { LayoutResult } from '../layout'
import { activityPhrase } from '../lib/activity'
import { previewLines } from '../lib/page-view'
import { teamArtifacts, type TeamArtifact } from '../lib/team-artifacts'
import { relayOf } from '../lib/team-timeline'
import { phraseInWords } from '../lib/ui-text'
import { capital, useWhen } from '../lib/use-when'
import { api, useStore } from '../store'
import { AgentSteps, useMemberWork } from './AgentSteps'
import { Portrait } from './BotControls'
import { BotScreen } from './BotScreen'
import { ComputerPanel } from './ComputerPanel'
import { BotMarkdown } from './DocumentMarkdown'
import { useComputerState } from './BotColumn'
import { LibraryPreview } from './LibraryPanel'
import { ArtifactStrip } from './PanelArtifacts'
import { ScreenThumb } from './ScreenThumb'
import { openPreferences } from './TeamMap'
import { Button } from './ui/button'
import type { FileAction } from './ui/chat-files'
import { ComposerLine, ComposerStop } from './ui/composer'
import { PromptContext } from './ui/draft-sheets'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './ui/dropdown-menu'
import { Ellipsis, File, Monitor, Network, Users } from './ui/glyphs'
import { Icon } from './ui/icon'
import { PanelTabs, PanelTabsEnd } from './ui/panel-tabs'
import { PanelAlert, PanelAsk, PanelBack, PanelBody, PanelButton, PanelColumn, PanelEmpty, PanelFoot, PanelGroup, PanelIcon, PanelList, PanelNote, PanelRow, PanelSearch, PanelStatus, PanelStep, PanelThumb } from './ui/side-panel'
import { Text } from './ui/text'

type Member = ReturnType<typeof useStore.getState>['groupOverview']['members'][number]
type Group = 'waiting' | 'working' | 'idle' | 'done'

const groupOf = (m: Member): Group =>
  m.state === 'aspetta-te' ? 'waiting' : m.state === 'lavora' ? 'working' : m.state === 'finito' ? 'done' : 'idle'

export function TeamColumn({ layout, group, onClose, initial }: {
  layout: LayoutResult
  group: GroupInfo
  onClose(): void
  /** what the Library holds, for scenes and tests */
  initial?: LibraryItemInfo[]
}): ReactNode {
  const { t, i18n } = useLingui()
  const { tab, tabs, agent, computer } = useStore((s) => s.teamView)
  const show = useStore((s) => s.showInTeam)
  const wide = useStore((s) => s.panelWide)
  const waiting = useStore((s) => s.groupOverview.members.filter((m) => m.state === 'aspetta-te').length)
  const machine = useComputerState(group.coordinatorId ?? '')
  const first = useRef<HTMLElement>(null)
  useEffect(() => { first.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus() }, [])
  const label = { agents: t`Agenti`, artifacts: t`Artefatti`, computer: t`Computer` }
  const icon = { agents: Users, artifacts: File, computer: Monitor }
  const member = group.members.find((m) => m.agentId === agent)
  return (
    <PanelColumn ref={first} label={t`Pannello della squadra`} overlay={layout.panel === 'overlay'} width={layout.panelWidth} testId="members-panel" head={<>
      <PanelTabs label={t`Schede`} value={tab === 'agents' || tabs.includes(tab) ? tab : 'agents'} onChange={(id) => show({ tab: id, agent: null, computer: false })}
        onClose={(id) => {
          const rest = { tabs: tabs.filter((x) => x !== id) }
          show(id === tab ? { ...rest, tab: 'agents', agent: null, computer: false } : rest)
        }}
        tabs={(['agents', ...tabs] as const).map((id) => ({
          id, label: label[id], icon: icon[id], testId: `team-tab-${id}`, close: id === 'agents' ? undefined : t`Chiudi la scheda ${label[id]}`,
          ...(id === 'agents' ? { count: waiting } : {}), ...(id === 'computer' ? { dot: { tone: machine.dot, label: i18n.t(machine.label) } } : {})
        }))}
        addTestId="team-tab-add"
        add={[
          ...(['artifacts', 'computer'] as const).filter((id) => !tabs.includes(id)).map((id) => ({ id, label: label[id], icon: icon[id], onSelect: () => show({ tab: id, tabs: [...tabs, id], agent: null, computer: false }) })),
          { id: 'map', label: t`Mappa`, icon: Network, onSelect: openMap }
        ]} />
      <PanelTabsEnd wide={wide} onWide={layout.panel === 'docked' ? () => useStore.setState({ panelWide: !wide }) : undefined} onClose={onClose} />
    </>}>
      {tab === 'computer' && group.coordinatorId ? <ComputerPanel key={group.coordinatorId} agentId={group.coordinatorId} />
        : member && computer ? <>
          <PanelBack name={t`Computer di ${member.name}`} mark={<Face id={member.agentId} />} onBack={() => show({ computer: false })} />
          <ComputerPanel key={member.agentId} agentId={member.agentId} />
        </>
        : member ? <InsideAgent key={member.agentId} group={group} id={member.agentId} name={member.name} />
        : <TeamWork group={group} list={tab === 'artifacts'} initial={initial} />}
    </PanelColumn>
  )
}

const openMap = (): void => useStore.setState({ teamMap: true, panelWide: false })

function Face({ id }: { id: string }): ReactNode {
  const agent = useStore((s) => s.agents.find((a) => a.id === id))
  return agent && <Portrait agent={agent} size={20} />
}

function TeamWork({ group, list, initial = [] }: { group: GroupInfo; list: boolean; initial?: LibraryItemInfo[] }): ReactNode {
  const { t, i18n } = useLingui()
  const when = useWhen()
  const messages = useStore((s) => s.groupMessages)
  const members = useStore((s) => s.groupOverview.members)
  const pending = useStore((s) => s.groupPending)
  const activity = useStore((s) => s.activity)
  const show = useStore((s) => s.showInTeam)
  const tabs = useStore((s) => s.teamView.tabs)
  const [items, setItems] = useState(initial)
  const [failed, setFailed] = useState(false)
  const [again, setAgain] = useState(0)
  const [query, setQuery] = useState('')
  const [closed, setClosed] = useState<Partial<Record<Group, boolean>>>({})
  const made = messages.filter((m) => m.authorKind === 'artifact' || m.packet).length
  useEffect(() => {
    let live = true
    void api.libraryList().then((all) => { if (live) { setItems(all); setFailed(false) } }).catch(() => { if (live) setFailed(true) })
    return () => { live = false }
  }, [group.id, made, again])
  const artifacts = useMemo(() => teamArtifacts(messages, items), [messages, items])
  const go = ({ row, message }: Pick<TeamArtifact, 'row' | 'message'>, action: FileAction): void => {
    if (row && action !== 'message') useStore.setState({ fileIntent: { row, group: group.id, action }, panelWide: false })
    else if (message !== undefined) { useStore.setState({ panelWide: false }); useStore.getState().openGroup(group.id, message) }
  }
  const open = (a: TeamArtifact): void => go(a, 'preview')
  const q = query.trim().toLowerCase()
  const clear = <PanelButton onClick={() => setQuery('')}><Trans>Cancella la ricerca</Trans></PanelButton>

  if (list) {
    const rows = artifacts.filter((a) => !q || a.name.toLowerCase().includes(q))
    return <>
      <PanelSearch label={t`Cerca negli artefatti`} value={query} onChange={setQuery} />
      <PanelBody testId="team-artifacts">
        {failed && <PanelAlert tone="bad" end={<PanelButton onClick={() => setAgain(again + 1)}><Trans>Riprova</Trans></PanelButton>}><Trans>Non riesco a leggere gli artefatti</Trans></PanelAlert>}
        {artifacts.length === 0 ? !failed && <PanelEmpty><Trans>I documenti e i file della squadra finiscono qui.</Trans></PanelEmpty>
          : rows.length === 0 ? <PanelEmpty end={clear}><Trans>Nessun artefatto con «{query.trim()}».</Trans></PanelEmpty>
          : <PanelList>{rows.map((a) => <PanelRow key={a.key} tall mark={<PanelThumb><LibraryPreview item={a.item} /></PanelThumb>} name={a.name} detail={a.author || t`Aggiunto da te`} when={when(a.at)} onClick={() => open(a)} menu={<ArtifactMenu a={a} go={go} />} />)}</PanelList>}
      </PanelBody>
    </>
  }

  const last = new Map(messages.filter((m) => m.authorKind === 'agent' && m.authorId).map((m) => [m.authorId!, m]))
  const lang = i18n.locale === 'en' ? 'en' : 'it'
  // the coordinator speaks in the chat: here only while it is at work or waits for you
  const shown = members.filter((m) => m.agentId !== group.coordinatorId || m.state === 'lavora' || m.state === 'aspetta-te')
  const asked = (id: string): string | null => {
    const r = pending.find((x) => x.agentId === id)
    return r ? markHiddenCharacters(phraseInWords(r.phrase, { lang }, r.tool)) : null
  }
  const detail = (m: Member): string => {
    if (m.state === 'aspetta-te') return asked(m.agentId) ?? t`Aspetta te`
    if (m.state === 'lavora') return capital(i18n.t(activityPhrase(activity[m.agentId], 'present', lang))).replace(/…$/, '')
    if (m.state === 'altrove') return t`In un altro lavoro`
    const said = last.get(m.agentId)
    return m.state === 'finito' && said ? previewLines(said.text, '', 1)[0] ?? t`Ha finito` : m.state === 'finito' ? t`Ha finito` : t`Nessun lavoro`
  }
  const count = (n: number, one: string, many: string): string => n ? `${n} ${n === 1 ? one : many}` : ''
  const hint = (m: Member): string => [m.role, count(m.pagesRead, t`pagina letta`, t`pagine lette`), count(m.filesWritten, t`file scritto`, t`file scritti`), count(m.subagents, t`aiutante`, t`aiutanti`)].filter(Boolean).join(', ')
  const title = { waiting: t`Aspetta te`, working: t`In corso`, idle: t`Inattivi`, done: t`Finiti` }
  const found = shown.filter((m) => !q || m.name.toLowerCase().includes(q))
  return <>
    <PanelSearch label={t`Cerca negli agenti`} value={query} onChange={setQuery}><PanelIcon icon={Network} label={t`Mappa della squadra`} onClick={openMap} /></PanelSearch>
    <PanelBody testId="team-overview">
      {!q && artifacts.length > 0 && <ArtifactStrip testId="team-produced" onAll={() => show({ tab: 'artifacts', tabs: tabs.includes('artifacts') ? tabs : [...tabs, 'artifacts'] })}
        sheets={artifacts.map((a) => ({ key: a.key, item: a.item, name: a.name, at: a.at, fresh: a.fresh, open: () => open(a) }))} />}
      {found.length === 0 && q && <PanelEmpty end={clear}><Trans>Nessun agente con «{query.trim()}».</Trans></PanelEmpty>}
      {(['waiting', 'working', 'idle', 'done'] as const).map((id) => {
        const rows = found.filter((m) => groupOf(m) === id)
        const alive = id === 'waiting' || id === 'working'
        return rows.length > 0 && <PanelGroup key={id} testId={`team-group-${id}`} title={`${title[id]} · ${rows.length}`} open={!closed[id]} onClick={() => setClosed({ ...closed, [id]: !closed[id] })}>
          <PanelList>
            {rows.map((m) => {
              const said = last.get(m.agentId)
              const enter = (): void => show({ agent: m.agentId })
              return <PanelRow key={m.agentId} testId="team-member" state={m.state} mark={<Face id={m.agentId} />} name={m.name}
                {...(alive ? { detail: detail(m), waiting: id === 'waiting', when: t`adesso` } : { says: detail(m), when: id === 'done' && said && when(said.createdAt) })}
                hint={hint(m) || undefined} onClick={enter} below={id === 'working' && <LiveScreen id={m.agentId} inset onOpen={enter} />} />
            })}
          </PanelList>
        </PanelGroup>
      })}
    </PanelBody>
  </>
}

/** What else can be done with a file of the chat. */
function ArtifactMenu({ a, go }: { a: TeamArtifact; go(a: Pick<TeamArtifact, 'row' | 'message'>, action: FileAction): void }): ReactNode {
  const { t } = useLingui()
  const { row } = a
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Button variant="ghost" size="sm" icon aria-label={t`Altre azioni su ${a.name}`}><Icon icon={Ellipsis} /></Button></DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {row && <DropdownMenuItem onSelect={() => go(a, 'reuse')}><Trans>Riusa nella chat</Trans></DropdownMenuItem>}
        {a.message !== undefined && <DropdownMenuItem onSelect={() => go(a, 'message')}><Trans>Vai al messaggio</Trans></DropdownMenuItem>}
        {row?.latest && row.latest.currentVersion > row.version && <DropdownMenuItem onSelect={() => go(a, 'latest')}>{t`Apri v${row.latest.currentVersion}`}</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Whether a bot has a browser open on its computer. */
export function useBrowser(id: string): boolean {
  const known = useStore((s) => s.screenStatus[id]?.browser)
  const [read, setRead] = useState<string>()
  useEffect(() => {
    let live = true
    void api.screenStatus(id).then((s) => { if (live) setRead(s.browser) }).catch(() => undefined)
    return () => { live = false }
  }, [id])
  return (known ?? read) === 'running'
}

export function LiveScreen({ id, inset, onOpen }: { id: string; inset?: boolean; onOpen(): void }): ReactNode {
  const running = useBrowser(id)
  const away = useStore((s) => s.pipAgentId === id)
  return running && !away && <ScreenThumb inset={inset} agentId={id} browserRunning onOpen={onOpen} onDetach={() => void api.pipOpen(id).catch(() => undefined)} />
}

/** One bot of the team: what it was asked, what it says, its screen. */
function InsideAgent({ group, id, name }: { group: GroupInfo; id: string; name: string }): ReactNode {
  const { t, i18n } = useLingui()
  const messages = useStore((s) => s.groupMessages)
  const state = useStore((s) => s.groupOverview.members.find((m) => m.agentId === id)?.state)
  const request = useStore((s) => s.groupPending.find((r) => r.agentId === id))
  const activity = useStore((s) => s.activity[id])
  const show = useStore((s) => s.showInTeam)
  const running = useBrowser(id)
  // a screen that closes stays with its last picture until you leave
  const [screen, keepScreen] = useState(running)
  useEffect(() => { if (running) keepScreen(true) }, [running])
  const names = useMemo(() => group.members.map((m) => ({ id: m.agentId, name: m.name })), [group.members])
  const talk = messages.flatMap((m): Array<{ m: GroupMessageInfo; text: string; asked?: boolean; from?: ReactNode }> => {
    if (m.mission) return []
    if (m.authorKind === 'agent') return m.authorId === id ? [{ m, text: m.text }] : []
    if (m.authorKind === 'user') {
      if (m.direct) return m.direct === id ? [{ m, text: m.text, asked: true }] : []
      const to = parseMentions(m.text, names)
      return to.all || to.ids.includes(id) ? [{ m, text: m.text, asked: true, from: <Trans>Dalla chat della squadra</Trans> }] : []
    }
    if (m.authorKind !== 'relay') return []
    const { to, text = '' } = relayOf(m)
    if (m.authorId === id) return [{ m, text }]
    return to !== id ? [] : [{ m, text, asked: true, from: m.authorId === group.coordinatorId ? <Trans>Da {m.authorName}, che coordina</Trans> : <Trans>Da {m.authorName}</Trans> }]
  })
  const working = state === 'lavora'
  const lang = i18n.locale === 'en' ? 'en' : 'it'
  const { works } = useMemberWork(group.id, id, working, activity, messages.length, request?.approvalId)
  const going = works.find((w) => w.running)
  // a job that ended sits under what was asked; without its message, where it began
  const under = new Map<number, MemberWork[]>()
  for (const w of works) if (!w.running) {
    const asked = talk.findIndex(({ m }) => m.id === w.message)
    const at = asked >= 0 ? asked : talk.findLastIndex(({ m }) => m.createdAt <= (w.startedAt ?? 0))
    under.set(at, [...under.get(at) ?? [], w])
  }
  const past = (at: number): ReactNode => under.get(at)?.map((w) => <AgentSteps key={w.key} work={w} />)
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [talk.length, works.length > 0])
  return (
    <>
      <PanelBack name={name} mark={<Face id={id} />} onBack={() => show({ agent: null })}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="ghost" size="sm" icon className="size-chip" aria-label={t`Altre azioni su ${name}`} title={t`Altre azioni`}><Icon icon={Ellipsis} /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => void useStore.getState().select(id)}><Trans>Apri la sua chat</Trans></DropdownMenuItem>
            <DropdownMenuItem onSelect={() => show({ computer: true })}><Trans>Apri il suo computer</Trans></DropdownMenuItem>
            <DropdownMenuItem onSelect={() => openPreferences(id)}><Trans>Impostazioni di {name}</Trans></DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </PanelBack>
      <PanelBody reading testId="team-agent">
        {talk.length === 0 && works.length === 0 && <Text tone="muted"><Trans>Qui vedrai che cosa gli viene chiesto e che cosa risponde.</Trans></Text>}
        {past(-1)}
        {talk.map(({ m, text, asked, from }, i) => <Fragment key={m.id}>{asked ? <PanelAsk own={m.authorKind === 'user'}
          from={m.direct && state === 'lavora' && i === talk.length - 1 ? <Trans>Lo legge appena finisce il lavoro in corso</Trans> : from}>{text}</PanelAsk> : <div>{m.privateReply || m.summary ? <Text size="inherit" className="whitespace-pre-wrap">{text}</Text> : <BotMarkdown text={text} />}</div>}{past(i)}</Fragment>)}
        {screen && <BotScreen agentId={id} />}
        {going && going.steps.length > 0 ? <AgentSteps work={going} waiting={!!request} />
          : working && !request && <PanelStep sign="running" said={t`In corso`}>{capital(i18n.t(activityPhrase(activity, 'present', lang))).replace(/…$/, '')}</PanelStep>}
        <div ref={end} />
      </PanelBody>
      {request ? <PanelStatus waiting testId="team-agent-status" end={<PanelButton primary onClick={() => useStore.getState().setApprovalsQueueOpen(true)}><Trans>Rivedi</Trans></PanelButton>}>{markHiddenCharacters(phraseInWords(request.phrase, { lang }, request.tool))}</PanelStatus>
        : <WriteBeside group={group} id={id} name={name} working={working} />}
    </>
  )
}

/** Writes to this agent alone. Who leads the team can read it, and it is said here. */
function WriteBeside({ group, id, name, working }: { group: GroupInfo; id: string; name: string; working: boolean }): ReactNode {
  const { t } = useLingui()
  const key = `${group.id}:${id}`
  const text = useStore((s) => s.besideDrafts[key] ?? '')
  const lead = group.members.find((m) => m.agentId === group.coordinatorId)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const write = (value: string): void => useStore.setState((s) => ({ besideDrafts: { ...s.besideDrafts, [key]: value } }))
  const send = (): void => {
    const said = text.trim()
    if (!said || sending) return
    setSending(true); setError('')
    void api.groupSendUser(group.id, said, undefined, id)
      // what you wrote in the meantime stays
      .then(() => { if ((useStore.getState().besideDrafts[key] ?? '').trim() === said) write('') })
      .catch(() => setError(t`Messaggio non inviato`))
      .finally(() => setSending(false))
  }
  const stop = (): void => {
    setError('')
    void api.groupStopMember(group.id, id).catch(() => setError(t`${name} non si è fermato`))
  }
  return (
    <PanelFoot>
      {error && <PanelAlert tone="bad" end={!!text.trim() && !working && <PanelButton onClick={send}><Trans>Riprova</Trans></PanelButton>}>{error}</PanelAlert>}
      <ComposerLine aria-label={t`Scrivi a ${name}`} placeholder={t`Scrivi a ${name}`} value={text} onChange={(e) => write(e.target.value)} onSend={send}
        send={{ label: t`Invia`, disabled: sending || !text.trim() }}
        end={<><PromptContext agentId={id} groupId={group.id} direct />{working && <ComposerStop onClick={stop} />}</>} />
      {lead && lead.agentId !== id && <PanelNote testId="beside-reader"><Trans>Può leggerlo anche {lead.name}.</Trans></PanelNote>}
    </PanelFoot>
  )
}
