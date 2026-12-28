// The right column of a team, on the mockups approved on 27 December 2026: what it made on top, then
// who waits for you, who is at work, who is idle and who is done. A click enters one of them, here.
// Who is in the team and how it works are in its page in Settings.
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { parseMentions } from '../../../main/agent/group-turns'
import { markHiddenCharacters } from '../../../shared/hidden-characters'
import type { GroupInfo, GroupMessageInfo, LibraryItemInfo, MemberWork } from '../../../shared/types'
import type { LayoutResult } from '../layout'
import { activityPhrase } from '../lib/activity'
import { formatDate, formatTime } from '../lib/i18n'
import { previewLines } from '../lib/page-view'
import { teamArtifacts, type TeamArtifact } from '../lib/team-artifacts'
import { relayOf } from '../lib/team-timeline'
import { phraseInWords } from '../lib/ui-text'
import { api, useStore } from '../store'
import { AgentSteps, useElapsed, useMemberWork } from './AgentSteps'
import { Portrait } from './BotControls'
import { BotScreen } from './BotScreen'
import { ComputerPanel } from './ComputerPanel'
import { BotMarkdown } from './DocumentMarkdown'
import { LibraryPreview } from './LibraryPanel'
import { ScreenThumb } from './ScreenThumb'
import { openPreferences } from './TeamMap'
import { Button } from './ui/button'
import type { FileAction } from './ui/chat-files'
import { ComposerLine, ComposerStop } from './ui/composer'
import { PromptContext } from './ui/draft-sheets'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './ui/dropdown-menu'
import { Ellipsis, File, Maximize2, Monitor, Network, PanelRight, Plus } from './ui/glyphs'
import { Icon } from './ui/icon'
import { PanelAsk, PanelBack, PanelBleed, PanelBody, PanelColumn, PanelEnd, PanelFoot, PanelGroup, PanelLink, PanelList, PanelNote, PanelNow, PanelRow, PanelSheet, PanelStrip, PanelThumb } from './ui/side-panel'
import { Text } from './ui/text'
import { UnderlineTabs } from './ui/underline-tabs'

type Member = ReturnType<typeof useStore.getState>['groupOverview']['members'][number]
type Group = 'waiting' | 'working' | 'idle' | 'done'

const groupOf = (m: Member): Group =>
  m.state === 'aspetta-te' ? 'waiting' : m.state === 'lavora' ? 'working' : m.state === 'finito' ? 'done' : 'idle'

export const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

/** «adesso», the time today, «ieri», then the day. */
export function useWhen(): (at: number) => string {
  const { t } = useLingui()
  return (at) => {
    const day = (n: number): string => new Date(n).toDateString()
    const now = Date.now()
    if (now - at < 60_000) return t`adesso`
    if (day(at) === day(now)) return formatTime(at)
    return day(at) === day(now - 86_400_000) ? t`ieri` : formatDate(at, { day: 'numeric', month: 'short' })
  }
}

export function TeamColumn({ layout, group, onClose, initial }: {
  layout: LayoutResult
  group: GroupInfo
  onClose(): void
  /** what the Library holds, for scenes and tests */
  initial?: LibraryItemInfo[]
}): ReactNode {
  const { t } = useLingui()
  const { tab, tabs, agent, computer } = useStore((s) => s.teamView)
  const show = useStore((s) => s.showInTeam)
  const wide = useStore((s) => s.panelWide)
  const first = useRef<HTMLElement>(null)
  useEffect(() => { first.current?.querySelector<HTMLElement>('button')?.focus() }, [])
  const label = { agents: t`Agenti`, artifacts: t`Artefatti`, computer: t`Computer` }
  const more = (['artifacts', 'computer'] as const).filter((id) => !tabs.includes(id))
  const member = group.members.find((m) => m.agentId === agent)
  const resize = wide ? t`Riduci il pannello` : t`Ingrandisci il pannello`
  return (
    <PanelColumn ref={first} label={t`Pannello della squadra`} overlay={layout.panel === 'overlay'} width={layout.panelWidth} testId="members-panel" head={<>
      <UnderlineTabs variant="quiet" label={t`Schede`} value={tab === 'agents' || tabs.includes(tab) ? tab : 'agents'} onChange={(id) => show({ tab: id, agent: null, computer: false })}
        onClose={(id) => {
          const rest = { tabs: tabs.filter((x) => x !== id) }
          show(id === tab ? { ...rest, tab: 'agents', agent: null, computer: false } : rest)
        }}
        tabs={(['agents', ...tabs] as const).map((id) => ({ id, label: label[id], close: id === 'agents' ? undefined : t`Chiudi la scheda ${label[id]}` }))} />
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="ghost" size="sm" icon className="no-drag" aria-label={t`Aggiungi una scheda`}><Icon icon={Plus} /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {more.map((id) => <DropdownMenuItem key={id} onSelect={() => show({ tab: id, tabs: [...tabs, id], agent: null, computer: false })}>
            <Icon icon={id === 'computer' ? Monitor : File} />{label[id]}
          </DropdownMenuItem>)}
          <DropdownMenuItem onSelect={() => useStore.setState({ teamMap: true, panelWide: false })}><Icon icon={Network} /><Trans>Mappa</Trans></DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <PanelEnd>
        {layout.panel === 'docked' && <Button variant="ghost" size="sm" icon className="no-drag" aria-label={resize} title={resize} aria-pressed={wide}
          onClick={() => useStore.setState({ panelWide: !wide })}><Icon icon={Maximize2} /></Button>}
        <Button variant="ghost" size="sm" icon className="no-drag" data-testid="bot-panel-close" aria-label={t`Chiudi il pannello`} title={t`Chiudi il pannello`} onClick={onClose}><Icon icon={PanelRight} /></Button>
      </PanelEnd>
    </>}>
      {tab === 'computer' && group.coordinatorId ? <ComputerPanel key={group.coordinatorId} agentId={group.coordinatorId} embedded onClose={() => show({ tab: 'agents' })} />
        : member && computer ? <>
          <PanelBack name={t`Computer di ${member.name}`} onBack={() => show({ computer: false })} />
          <ComputerPanel key={member.agentId} agentId={member.agentId} embedded onClose={() => show({ computer: false })} />
        </>
        : member ? <InsideAgent key={member.agentId} group={group} id={member.agentId} name={member.name} />
        : <TeamWork group={group} list={tab === 'artifacts'} back={!tabs.includes('artifacts')} initial={initial} />}
    </PanelColumn>
  )
}

function TeamWork({ group, list, back, initial = [] }: { group: GroupInfo; list: boolean; back: boolean; initial?: LibraryItemInfo[] }): ReactNode {
  const { t, i18n } = useLingui()
  const when = useWhen()
  const agents = useStore((s) => s.agents)
  const messages = useStore((s) => s.groupMessages)
  const members = useStore((s) => s.groupOverview.members)
  const pending = useStore((s) => s.groupPending)
  const activity = useStore((s) => s.activity)
  const show = useStore((s) => s.showInTeam)
  const [items, setItems] = useState(initial)
  const [closed, setClosed] = useState<Partial<Record<Group, boolean>>>({ done: true })
  const made = messages.filter((m) => m.authorKind === 'artifact' || m.packet).length
  useEffect(() => {
    let live = true
    void api.libraryList().then((all) => { if (live) setItems(all) }).catch(() => undefined)
    return () => { live = false }
  }, [group.id, made])
  const artifacts = useMemo(() => teamArtifacts(messages, items), [messages, items])
  const go = ({ row, message }: Pick<TeamArtifact, 'row' | 'message'>, action: FileAction): void => {
    if (row && action !== 'message') useStore.setState({ fileIntent: { row, group: group.id, action }, panelWide: false })
    else if (message !== undefined) { useStore.setState({ panelWide: false }); useStore.getState().openGroup(group.id, message) }
  }
  const open = (a: TeamArtifact): void => go(a, 'preview')

  if (list) return (
    <>
      {back && <PanelBack name={t`Artefatti`} onBack={() => show({ tab: 'agents' })} />}
      <PanelBody testId="team-artifacts">
        {artifacts.length === 0 ? <PanelList><Text tone="muted"><Trans>I documenti e i file della squadra finiscono qui.</Trans></Text></PanelList>
          : <PanelList start={<Trans>Nome</Trans>} end={<Trans>Ultima modifica</Trans>}>
            {artifacts.map((a) => <PanelRow key={a.key} mark={<PanelThumb><LibraryPreview item={a.item} /></PanelThumb>} name={a.name} detail={a.author || t`Aggiunto da te`} when={when(a.at)} onClick={() => open(a)} menu={<ArtifactMenu a={a} go={go} />} />)}
          </PanelList>}
      </PanelBody>
    </>
  )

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
    if (m.state === 'lavora') return capital(i18n.t(activityPhrase(activity[m.agentId], 'present', lang)))
    if (m.state === 'altrove') return t`Occupato in un altro lavoro`
    const said = last.get(m.agentId)
    return m.state === 'finito' && said ? previewLines(said.text, '', 1)[0] ?? t`Ha finito` : m.state === 'finito' ? t`Ha finito` : t`Nessun lavoro in corso`
  }
  const count = (n: number, one: string, many: string): string => n ? `${n} ${n === 1 ? one : many}` : ''
  const hint = (m: Member): string => [m.role, count(m.pagesRead, t`pagina letta`, t`pagine lette`), count(m.filesWritten, t`file scritto`, t`file scritti`), count(m.subagents, t`aiutante`, t`aiutanti`)].filter(Boolean).join(' · ')
  const title = { waiting: t`Aspetta te`, working: t`In corso`, idle: t`Inattivi`, done: t`Finiti` }
  return (
    <PanelBody testId="team-overview">
      {artifacts.length > 0 && <PanelGroup testId="team-produced" title={<Trans>Artefatti</Trans>} onClick={() => show({ tab: 'artifacts' })}>
        <PanelStrip count={artifacts.length}>
          {artifacts.slice(0, 12).map((a) => <PanelSheet key={a.key} preview={<LibraryPreview item={a.item} />} name={a.name} when={when(a.at)} fresh={a.fresh && <Trans>Nuovo</Trans>} onClick={() => open(a)} />)}
        </PanelStrip>
      </PanelGroup>}
      {(['waiting', 'working', 'idle', 'done'] as const).map((id) => {
        const rows = shown.filter((m) => groupOf(m) === id)
        return rows.length > 0 && <PanelGroup key={id} testId={`team-group-${id}`} title={`${title[id]} · ${rows.length}`} open={!closed[id]} onClick={() => setClosed({ ...closed, [id]: !closed[id] })}>
          <PanelList>
            {rows.map((m) => {
              const agent = agents.find((a) => a.id === m.agentId)
              const said = last.get(m.agentId)
              return <PanelRow key={m.agentId} testId="team-member" state={m.state} mark={agent && <Portrait agent={agent} size={24} />} name={m.name}
                detail={detail(m)} waiting={id === 'waiting'} hint={hint(m)} when={id === 'waiting' || id === 'working' ? t`adesso` : said && when(said.createdAt)}
                onClick={() => show({ agent: m.agentId })} below={id === 'working' && <LiveScreen id={m.agentId} onOpen={() => show({ agent: m.agentId })} />} />
            })}
          </PanelList>
        </PanelGroup>
      })}
    </PanelBody>
  )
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

export function LiveScreen({ id, onOpen }: { id: string; onOpen(): void }): ReactNode {
  const running = useBrowser(id)
  const away = useStore((s) => s.pipAgentId === id)
  return running && !away && <ScreenThumb mini agentId={id} browserRunning onOpen={onOpen} onDetach={() => void api.pipOpen(id).catch(() => undefined)} />
}

/** One bot of the team: what it was asked, what it says, its screen. */
function InsideAgent({ group, id, name }: { group: GroupInfo; id: string; name: string }): ReactNode {
  const { t, i18n } = useLingui()
  const agent = useStore((s) => s.agents.find((a) => a.id === id))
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
    return to !== id ? [] : [{ m, text, asked: true, from: m.authorId === group.coordinatorId ? <Trans>Da {m.authorName}, il coordinatore</Trans> : <Trans>Da {m.authorName}</Trans> }]
  })
  const working = state === 'lavora'
  const { works, now } = useMemberWork(group.id, id, working, activity, messages.length, request?.approvalId)
  const elapsed = useElapsed()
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
      <PanelBack name={name} mark={agent && <Portrait agent={agent} size={20} />} onBack={() => show({ agent: null })}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="ghost" size="sm" icon aria-label={t`Altre azioni su ${name}`}><Icon icon={Ellipsis} /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => void useStore.getState().select(id)}><Trans>Apri la sua chat</Trans></DropdownMenuItem>
            <DropdownMenuItem onSelect={() => openPreferences(id)}><Trans>Impostazioni di {name}</Trans></DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </PanelBack>
      <PanelBody reading testId="team-agent">
        {talk.length === 0 && works.length === 0 && <Text size="chat" tone="muted"><Trans>Qui vedrai che cosa gli viene chiesto e che cosa risponde.</Trans></Text>}
        {past(-1)}
        {talk.map(({ m, text, asked, from }, i) => <Fragment key={m.id}>{asked ? <PanelAsk own={m.authorKind === 'user'}
          from={m.direct && state === 'lavora' && i === talk.length - 1 ? <Trans>Lo legge appena finisce il lavoro in corso.</Trans> : from}>{text}</PanelAsk> : <div>{m.privateReply || m.summary ? <Text size="inherit" className="whitespace-pre-wrap">{text}</Text> : <BotMarkdown text={text} />}</div>}{past(i)}</Fragment>)}
        {screen && <PanelBleed><BotScreen agentId={id} inPanel /></PanelBleed>}
        <PanelLink onClick={() => show({ computer: true })}><Trans>File, comandi e terminale</Trans></PanelLink>
        {going && <AgentSteps work={going} waiting={!!request} />}
        {request && <PanelNow waiting end={<Button variant="secondary" size="sm" onClick={() => useStore.getState().setApprovalsQueueOpen(true)}><Trans>Rivedi</Trans></Button>}>{markHiddenCharacters(phraseInWords(request.phrase, { lang: i18n.locale === 'en' ? 'en' : 'it' }, request.tool))}</PanelNow>}
        {!request && working && <PanelNow working end={<Text as="span" size="small" tone="muted" shrink={false}>{elapsed(going?.startedAt, now)}</Text>}>{capital(i18n.t(activityPhrase(activity, 'present', i18n.locale === 'en' ? 'en' : 'it')))}</PanelNow>}
        <div ref={end} />
      </PanelBody>
      <WriteBeside group={group} id={id} name={name} working={working} />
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
      .catch(() => setError(t`Messaggio non inviato. Riprova.`))
      .finally(() => setSending(false))
  }
  const stop = (): void => {
    setError('')
    void api.groupStopMember(group.id, id).catch(() => setError(t`${name} non si è fermato. Riprova.`))
  }
  return (
    <PanelFoot>
      {error && <PanelNote error>{error}</PanelNote>}
      <ComposerLine aria-label={t`Scrivi a ${name}`} placeholder={t`Rispondi a ${name}`} value={text} onChange={(e) => write(e.target.value)} onSend={send}
        send={{ label: t`Invia`, disabled: sending || !text.trim() }}
        end={<><PromptContext agentId={id} groupId={group.id} direct />{working && <ComposerStop onClick={stop} />}</>} />
      {lead && lead.agentId !== id && <PanelNote testId="beside-reader"><Trans>Può leggerlo anche {lead.name}, che coordina la squadra.</Trans></PanelNote>}
    </PanelFoot>
  )
}
