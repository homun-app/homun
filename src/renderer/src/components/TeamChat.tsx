import { ChatFind } from './ChatFind'
import { useStore as useComposer } from 'zustand'
import { parseMentions, tooManyRecipients } from '../../../main/agent/group-turns'
import { BotFace, Portrait, PromptModel } from './BotControls'
import { TeamLook } from './TeamLook'
import { TeamMap, openPreferences } from './TeamMap'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './ui/dropdown-menu'
import { addressedDraft, newComposer, type Composer } from '../lib/team-drafts'
import { ChatFiles, type FileAction } from './ui/chat-files'
import { relayOf, teamTimeline } from '../lib/team-timeline'
import { conversationFiles, libraryFilesForChat, readable, privateRow, type FileRow } from '../lib/chat-files'
// Fase 16b (S5): la squadra è una vista di prima classe — la selezioni nella
// barra e occupa il posto della chat, col layout di S3 (pillola sospesa). I
// messaggi dei bot: mascotte 34 px e nome nel colore del bot; le @menzioni
// sono pillole colorate; il riepilogo del coordinatore (S1.2) è una bolla
// tenue tinta col suo colore. Mentre un membro lavora: la sua mascotte con
// la mezza riga d'attività.
//
// Fase design (DS4): la timeline della squadra parla come la chat — la stessa
// colonna di lettura (PageColumn reading: 720 px, l'area meno i margini se è
// più stretta), i messaggi in text-chat (15/24: fase chat-carattere), LO
// STESSO MARKDOWN di ogni
// messaggio di bot (BotMarkdown: prima qui il testo era nudo), le righe di
// sistema con Notice, il campo di scrittura alla larghezza della colonna, i
// controlli di Button. Le @menzioni restano pillole nel colore del bot
// menzionato, e si cercano DENTRO i pezzi di testo dell'albero reso
// (lib/mentions.ts): prima il testo si spezzava a mano attorno a loro.
import { createElement, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { msg } from '@lingui/core/macro'
import { ArrowRight } from 'lucide-react'
import { api } from '../store'
import { useStore } from '../store'
import { avatarOf } from '../../../shared/avatar'
import type { GroupInfo, GroupMessageInfo, Agent, LibraryItemInfo } from '../../../shared/types'
import { Bot } from '../bot/Bot'
import { useBotInfo } from '../bot/use-bot'
import { activityPhrase } from '../lib/activity'
import { i18n } from '../lib/i18n'
import { mapText, splitMentions } from '../lib/mentions'
import { cn } from '../lib/utils'
import { markHiddenCharacters } from '../../../shared/hidden-characters'
import { Code } from './ui/code'
import { groupSystemText } from './Chat'
// Q1 (fase squadra): la pillola dell'autonomia nella fascia alta (tavola 1)
import { TeamAccess } from './TeamAccess'
// Q2 (fase squadra): la barra delle azioni in attesa e la coda (tavole 1 e 2)
import { CompactApprovalRow, useDocked } from './ApprovalCard'
import { ComposerApproval } from './ComposerApproval'
// A3 (fase centro-autorizzazioni): il riquadro globale ridotto sopra la barra di Q2
import { ApprovalsBannerElsewhere } from './ApprovalsBanner'
// Q6 (fase squadra): la pagina si apre a lato anche dentro la chat di squadra
import { PageView } from './PageView'
// fase design (DS4): il campo di scrittura è una superficie a una riga come a
// dieci (niente più il raggio dinamico di M1: i raggi sono tre); resta il
// LAYOUT a più righe, con la MISURA del textarea
import { ComposerBar, ComposerField, ComposerFrame, ComposerPill, ComposerSend } from './ui/composer'
import { File as FileText, PanelRight, Settings, ShieldCheck, Users } from './ui/glyphs'
import { Icon } from './ui/icon'
import { ChatHead } from './ui/chat-head'
import { ChatCard, ReplySurface } from './ui/chat-card'
import { WorkChip } from './ui/side-panel'
import { readingDirection } from '../lib/reading-direction'
import { BotMarkdown, proseWithText } from './DocumentMarkdown'
import { MissionCard, StartMission } from './TeamMission'; import { JobCost, JobCosts } from './JobCost'; import { teamSpots } from '../lib/work-spots'
import { PromptContext, useDraftSheets } from './ui/draft-sheets'
import { Button } from './ui/button'
import { Notice } from './ui/notice'
import { PageColumn } from './ui/page-shell'
import { Text } from './ui/text'

// le due funzioni pure delle menzioni (lib/mentions.ts): da qui le importano i test
export { mapText, splitMentions }

/**
 * Un componente per `tag` che rende lo stesso tag coi figli passati da
 * mapText: è ciò che react-markdown dà a ogni elemento (`node` è il suo nodo
 * dell'albero del markdown e NON va sul tag). `fn` fa di un pezzo di testo
 * ciò che deve — la squadra: le @menzioni in pillole.
 */
export function withMentions(tag: string, fn: (text: string) => ReactNode): (props: Record<string, unknown>) => ReactNode {
  const Menzionato = ({ node: _node, ...props }: Record<string, unknown>): ReactNode =>
    createElement(tag, { ...props, children: mapText(props.children as ReactNode, fn) } as never)
  return Menzionato
}

/** La pillola di una @menzione: nel colore del bot menzionato (@tutti: il primo membro). */
function MentionPill({ text, members, agents, effectiveMain }: {
  text: string
  members: Array<{ agentId: string; name: string }>
  agents: Agent[]
  effectiveMain: string | null
}) {
  const name = text.slice(1)
  const member = members.find((m) => m.name === name) ?? (name === 'tutti' ? members[0] : undefined)
  const agent = member ? agents.find((a) => a.id === member.agentId) : undefined
  const av = agent ? avatarOf(agent, agents, effectiveMain) : null
  // la taglia è quella del testo intorno (prima 0.92 em scritto a mano)
  return (
    <span
      className="rounded-full px-2 font-medium"
      style={av ? { background: `color-mix(in oklab, var(--bot-dot-${av.color}) 14%, var(--muted))`, boxShadow: `inset 0 -2px var(--bot-dot-${av.color})` } : { background: 'var(--muted)' }}
    >
      {text}
    </span>
  )
}

function TeamBotMessage({ m, group, links }: { m: GroupMessageInfo; group: GroupInfo; links?: ReactNode }) {
  const agents = useStore((s) => s.agents)
  const mainAgentId = useStore((s) => s.mainAgentId)
  const effectiveMain = mainAgentId ?? agents[0]?.id ?? null
  const info = useBotInfo(m.authorId)
  // le @menzioni dentro il testo: pillole nel colore del bot menzionato
  const members = group.members
  const pill = useCallback((text: string): ReactNode => splitMentions(text, members.map((x) => x.name)).map((p, i) =>
    p.startsWith('@') ? <MentionPill key={i} text={p} members={members} agents={agents} effectiveMain={effectiveMain} /> : p
  ), [members, agents, effectiveMain])
  // nel markdown le menzioni si cercano nei pezzi di testo di ogni elemento (le regole restano quelle di DS1)
  const components = useMemo(() => proseWithText(pill), [pill])
  const agent = agents.find((a) => a.id === m.authorId)
  if (!agent) return null
  return <div className="flex min-w-0 flex-col gap-2" data-testid="team-reply">
    {group.coordinatorId !== m.authorId && <WorkedChip id={agent.id} name={m.authorName} />}
    <ReplySurface>{m.summary || m.privateReply
      ? <Text size="inherit" className="whitespace-pre-wrap">{m.summary ? mapText(m.text, pill) : m.text}</Text>
      : <BotMarkdown text={m.text} components={components} />}</ReplySurface>
    {links}<JobCost id={m.id} className="block tabular-nums" />
  </div>
}

/** Q4: il payload JSON delle righe di sola visualizzazione (difensivo). */
interface ArtifactPayload { kind?: string; id?: string; title?: string; path?: string }

/** Q4: la riga compatta dello scambio tra bot («Treni → Alloggio: …»). */
function RelayRow({ m }: { m: GroupMessageInfo }) {
  const p = relayOf(m)
  return (
    <Text size="small" tone="muted" shrink={false} className="flex items-center gap-row-gap" data-testid="relay-row">
      <span className="grid size-4 shrink-0 place-items-center" aria-hidden="true"><ArrowRight className="size-4" /></span>
      <span className="min-w-0 truncate">
        <Text as="span" size="inherit" weight="medium" shrink={false}>{m.authorName}</Text> → <Text as="span" size="inherit" weight="medium" shrink={false}>{p.toName ?? '…'}</Text>: <span data-chat-text="">{p.text}</span>
      </span>
    </Text>
  )
}

/** Q4: la card che si apre — documento della Libreria («apri a lato») o file della cartella condivisa («si apre qui»). */
function ArtifactCard({ m, agents }: { m: GroupMessageInfo; agents: Agent[] }) {
  let p: ArtifactPayload = {}
  try { p = JSON.parse(m.text) as ArtifactPayload } catch { p = { title: m.text } }
  const openPage = useStore((s) => s.openPage)
  const [preview, setPreview] = useState<string | null>(null)
  const isDoc = p.kind === 'document' && !!p.id
  return (
    <>
      <WorkChip testId="artifact-card" mark={<Icon icon={FileText} className="size-4" />}
        onClick={() => {
          if (isDoc) openPage(p.id!, 'library')
          else if (p.path) void api.filesRead(m.authorId ?? agents[0]?.id ?? '', p.path).then((r) => setPreview(r && r.kind === 'text' ? r.content : '(file binario)')).catch(() => setPreview(null))
        }}>
        {p.title ?? 'file'}
      </WorkChip>
      {preview !== null && <Code className="mt-2 max-h-40">{preview}</Code>}
    </>
  )
}

/** A request born in a turn of the team, where it was born. `beside` the map there is no writing field: it is decided here. */
function TimelineApprovalCard({ c, beside }: { beside?: boolean; c: { agentId: string; agentName: string; approvalId: string; phrase: string; command?: string; pending: boolean; fixed: boolean } }) {
  const resolveGroupApproval = useStore((s) => s.resolveGroupApproval)
  const docked = useDocked(c.approvalId)
  return (
    <div role="listitem" data-testid="timeline-approval">
      {c.pending && docked && !beside ? <CompactApprovalRow approvalId={c.approvalId} /> : (
        <ChatCard
          tone="waiting"
          titolo={<Trans>{c.agentName} chiede a te</Trans>}
          azioni={c.pending ? <>
            <Button onClick={() => resolveGroupApproval(c.agentId, c.approvalId, 'allow', 'once')}><Trans>Consenti una volta</Trans></Button>
            <Button variant="secondary" onClick={() => resolveGroupApproval(c.agentId, c.approvalId, 'deny', 'once')}><Trans>Rifiuta</Trans></Button>
          </> : undefined}
        >
          {c.fixed && <Text size="small" tone="waiting"><Trans>sempre a te</Trans></Text>}
          <Text>{markHiddenCharacters(c.phrase)}</Text>
          {c.command !== undefined && <Code className="max-h-40" testId="request-command">{markHiddenCharacters(c.command)}</Code>}
        </ChatCard>
      )}
    </div>
  )
}

/** Opens the work of an agent in the right column. */
function openAgent(agent: string): void {
  const s = useStore.getState()
  s.showInTeam({ tab: 'agents', agent, computer: false })
  s.setRightPanel(true)
}

/** Who worked for this answer: a click opens what was asked and what came back. */
function WorkedChip({ id, name }: { id: string; name: string }) {
  const agent = useStore((s) => s.agents.find((a) => a.id === id))
  return <WorkChip testId="worked-chip" mark={agent && <Portrait agent={agent} size={16} />} onClick={() => openAgent(id)}>{agent?.name ?? name}</WorkChip>
}

/** Who is at work for the team: a click opens it in the right column. */
function MemberActivity({ agent }: { agent: Agent }) {
  const { i18n } = useLingui()
  const activity = useStore((s) => s.activity[agent.id])
  const doing = agent.status === 'thinking' && !activity ? msg`pensa…` : activityPhrase(activity, 'present', i18n.locale === 'en' ? 'en' : 'it')
  return (
    <WorkChip busy mark={<Portrait agent={agent} size={16} />} onClick={() => openAgent(agent.id)}>
      {agent.name}{' '}{i18n.t(doing)}
    </WorkChip>
  )
}

/** The recipient that is the whole team: it is sent as «@tutti». */
const EVERYONE = '*'

export function TeamChat({ onPreview, composer }: { composer?: Composer; onPreview: (group: number | null) => void }) {
  const { t, i18n } = useLingui()
  const groups = useStore((s) => s.groups)
  const openGroupId = useStore((s) => s.openGroupId)
  const groupMessages = useStore((s) => s.groupMessages)
  const agents = useStore((s) => s.agents)
  const sendGroupMessage = useStore((s) => s.sendGroupMessage)
  // Q2 (fase squadra): le azioni in attesa e la coda
  const overview = useStore((s) => s.groupOverview)
  const groupCards = useStore((s) => s.groupCards)
  const setApprovalsQueueOpen = useStore((s) => s.setApprovalsQueueOpen)
  const membersRequested = useStore((s) => s.rightPanel)
  const setRightPanel = useStore((s) => s.setRightPanel)
  // G2 (fase 0.3.1001 grafica): pannello chiuso → il focus torna al bottone
  // PanelRight che ricompare
  const panelFocusRestore = useStore((s) => s.panelFocusRestore)
  const panelBtnRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (panelFocusRestore > 0) panelBtnRef.current?.focus()
  }, [panelFocusRestore])
  const [fallback] = useState(newComposer)
  const root = composer ?? fallback
  const [target, setTarget] = useState<string | null>(null)
  const mapOpen = useStore((s) => s.teamMap)
  const showMap = (teamMap: boolean): void => useStore.setState({ teamMap })
  const [mission, setMission] = useState(false)
  // while you search the chat, or come to one of its messages, every word is there
  const [finding, setFinding] = useState(false)
  const mapDraft = useComposer(root, s => s.mapText)
  const session = addressedDraft(root, target)
  const text = useComposer(session, state => state.text)
  const setText = (value: string) => session.setState({ text: value, error: '' })
  const [mentionIdx, setMentionIdx] = useState(0)
  const [dismissed, dismiss] = useState<string>()
  const findBarRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const readingPosition = useRef<number | null>(null)
  const taRef = useRef<HTMLTextAreaElement>(null)
  const group = groups.find((g) => g.id === openGroupId)
  const sheets = useDraftSheets(group?.id ?? null, (value) => {
    const field = taRef.current
    const start = field?.selectionStart ?? text.length
    setText(text.slice(0, start) + value + text.slice(field?.selectionEnd ?? start))
    requestAnimationFrame(() => {
      field?.focus()
      field?.setSelectionRange(start + value.length, start + value.length)
    })
  }, group?.members.find(m => m.agentId === group.coordinatorId), session)

  const [items, setItems] = useState<LibraryItemInfo[]>([])
  const [listingError, setListingError] = useState('')
  const fileButton = useRef<HTMLButtonElement>(null)
  const browser = sheets.panel ? undefined : sheets.browser
  const files = useMemo(() => conversationFiles(groupMessages, items), [groupMessages, items])
  const jump = useStore(s => s.messageJump)
  const [linkedPost, setLinkedPost] = useState<number>()
  const fileIntent = useStore((s) => s.fileIntent)
  const rightPanel = membersRequested && !sheets.panel && !browser
  const previewGroup = sheets.panel || browser ? openGroupId : null
  const showFiles = (mode: 'chat' | 'library' | undefined) => {
    if (sheets.panel) sheets.close()
    sheets.browse(mode)
    if (!mode) fileButton.current?.focus()
  }
  useEffect(() => {
    if (!browser) return
    let cancelled = false
    setItems([])
    setListingError(t`Preparazione dei file…`)
    api
      .libraryList()
      .then((result) => {
        if (cancelled) return
        setItems(result.filter(readable))
        setListingError('')
      })
      .catch(() => {
        if (!cancelled) setListingError(t`Libreria non disponibile.`)
      })
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('[role=menu],[role=dialog]'))
        showFiles(undefined)
    }
    window.addEventListener('keydown', escape)
    return () => {
      cancelled = true
      window.removeEventListener('keydown', escape)
    }
  }, [browser, openGroupId])
  function act(row: FileRow, action: FileAction) {
    if (action === 'message') {
      showFiles(undefined)
      if (row.message != null) useStore.getState().openGroup(openGroupId, row.message)
      return
    }
    const reuse = action === 'reuse'
    if (!reuse || browser === 'library') sheets.browse(undefined)
    if (reuse && sheets.panel) sheets.close()
    void sheets.load(action === 'latest' && row.latest ? row.latest : row.source, undefined, reuse)?.then(() => {
      if (reuse && useStore.getState().openGroupId === openGroupId) taRef.current?.focus({ preventScroll: true })
    })
  }
  useEffect(() => {
    if (!fileIntent) return
    if (mapOpen || target) { showMap(false); setTarget(null); return }
    const own = 'row' in fileIntent
    if ((own ? fileIntent.group : fileIntent.file.group) === openGroupId) {
      if (sheets.busy) return
      act(own ? fileIntent.row : privateRow(fileIntent.file), fileIntent.action)
    }
    useStore.setState({ fileIntent: undefined })
  }, [fileIntent, openGroupId, groupMessages, sheets.busy, mapOpen, target])
  const libraryFiles = useMemo(
    () => libraryFilesForChat(files, items, new Map(agents.map((a) => [a.id, a.name])), t`Bot`),
    [files, items, agents, t]
  )

  useLayoutEffect(() => {
    onPreview(previewGroup)
    return () => onPreview(null)
  }, [onPreview, previewGroup])
  function openMembers(): void {
    if (sheets.panel) sheets.close()
    sheets.browse(undefined)
    setRightPanel(true)
  }

  useLayoutEffect(() => {
    if (!jump || jump.group !== openGroupId) return
    setLinkedPost(undefined)
    if (mapOpen || target) { showMap(false); setTarget(null); return }
    if (jump.state !== 'ready' || browser) return
    const frame = requestAnimationFrame(() => {
      const store = useStore.getState()
      if (store.messageJump !== jump || store.openGroupId !== jump.group) return
      const beside = store.groupMessages.find(m => m.groupId === jump.group && m.id === jump.post)?.direct
      if (beside) {
        openAgent(beside)
        useStore.setState({ messageJump: undefined })
        return
      }
      const row = scrollRef.current?.querySelector<HTMLElement>('#post-' + jump.post)
      if (!row || !store.groupMessages.some(m => m.groupId === jump.group && m.id === jump.post)) {
        useStore.setState({ messageJump: { ...jump, state: 'missing' } })
        return
      }
      row.scrollIntoView({ block: 'center' })
      row.focus({ preventScroll: true })
      setLinkedPost(jump.post)
      useStore.setState({ messageJump: undefined })
    })
    return () => cancelAnimationFrame(frame)
  }, [jump, openGroupId, mapOpen, target, browser])

  useEffect(() => {
    if (!scrollRef.current || findBarRef.current || jump || linkedPost != null) return
    scrollRef.current.scrollTo({ top: readingPosition.current ?? scrollRef.current.scrollHeight })
    readingPosition.current = null
  }, [groupMessages.length, mapOpen])

  // autocompletamento @: i membri il cui nome inizia col testo dopo la @
  const memberAgent = (id: string): Agent | undefined => agents.find((a) => a.id === id)
  const mentionQuery = (() => {
    if (mapOpen || dismissed === text) return null
    const el = taRef.current
    if (!el) return null
    const upto = text.slice(0, el.selectionStart ?? text.length)
    const m = /@([^\s@]*)$/.exec(upto)
    return m ? m[1]!.toLowerCase() : null
  })()
  const mentionOptions = useMemo(() => {
    if (mentionQuery === null || !group) return []
    return group.members.filter((m) => (!sheets.count || m.coordinator) && m.name.toLowerCase().startsWith(mentionQuery))
  }, [mentionQuery, group, sheets.count])
  const pickMention = (name: string): void => {
    const el = taRef.current
    const at = el ? el.selectionStart ?? text.length : text.length
    const before = text.slice(0, at).replace(/@([^\s@]*)$/, `@${name} `)
    setText(before + text.slice(at))
    setMentionIdx(0)
    el?.focus()
  }

  // the map opens from the column: the chat keeps its place
  useLayoutEffect(() => {
    if (!mapOpen) return
    const view = scrollRef.current
    if (view && view.scrollHeight - view.clientHeight - view.scrollTop > 8) readingPosition.current = view.scrollTop
    if (browser || sheets.panel) showFiles(undefined)
  }, [mapOpen])
  if (openGroupId === null) return null
  if (!group) {
    const openGroup = useStore.getState().openGroup
    return (
      <main className="flex flex-1 items-center justify-center text-muted-foreground">
        <Button variant="ghost" onClick={() => openGroup(null)}>
          <Trans>Squadra non più disponibile — chiudi</Trans>
        </Button>
      </main>
    )
  }

  const coordinator = memberAgent(group.coordinatorId ?? '')
  const everyone = target === EVERYONE
  const recipient = everyone ? undefined : target ? memberAgent(target) : coordinator
  const write = (id: string) => {
    if (sheets.busy) return
    readingPosition.current = null
    setTarget(id === group.coordinatorId ? null : id)
    setMentionIdx(0)
    showMap(false)
    requestAnimationFrame(() => taRef.current?.focus())
  }
  const addressed = everyone ? '@tutti ' + text : target && recipient ? '@' + recipient.name.trim() + ' ' + text : text
  const mentions = parseMentions(addressed, group.members.map(m => ({ id: m.agentId, name: m.name })))
  const overLimit = tooManyRecipients(group.members.length, group.coordinatorId, mentions)
  const conflict = overLimit || (everyone ? false : target ? (!recipient || mentions.all || mentions.ids.length !== 1 || mentions.ids[0] !== target)
    : sheets.count > 0 && (mentions.all || mentions.ids.some(id => id !== group.coordinatorId)))
  const canAskAll = group.members.length > 1 && !tooManyRecipients(group.members.length, group.coordinatorId, { all: true, ids: [] })
  const explicit = (!target || everyone) && (mentions.all || mentions.ids.length > 1)
  const responding = conflict ? recipient : explicit ? undefined : mentions.ids.length ? memberAgent(mentions.ids[0]!) : recipient
  // chi lavora adesso PER QUESTA squadra (max 3, uno per mascotte): che cosa fa un membro altrove non si dice
  const here = new Set(overview.members.filter((m) => m.state === 'lavora').map((m) => m.agentId))
  const working = group.members
    .map((m) => memberAgent(m.agentId))
    .filter((a): a is Agent => !!a && (a.status === 'thinking' || a.status === 'running') && here.has(a.id))
    .slice(0, 3)
  const placeholder = coordinator
    ? i18n.t(msg`Scrivi alla squadra · risponde ${coordinator.name} (@ per un altro)`)
    : i18n.t(msg`Scrivi alla squadra (@ per un bot)`)

  const sendNow = (): void => {
    if (!text.trim() || conflict || session.getState().sending || useStore.getState().openGroupId !== group.id) return
    if (sheets.busy) return
    setLinkedPost(undefined)
    if (sheets.count) {
      void sheets.send(text.trim(), () => setText(''))
      return
    }
    session.setState({ sending: true, error: '' })
    void sendGroupMessage(addressed).then(() => setText('')).catch(() => {
      session.setState({ error: t`Operazione non riuscita. Controlla lo stato della squadra e riprova.` })
    }).finally(() => session.setState({ sending: false }))
  }

  return (
    <>
    <main className="relative flex min-w-0 flex-1 flex-col" {...(!target && !mapOpen ? sheets.events : {})}>
      {/* Q6 (fase squadra): PageView copre la timeline quando una pagina è
          aperta (dalla Libreria, dalle card della timeline e da «Prodotto
          dalla squadra») — lo stesso componente della chat uno-a-uno */}
      <PageView />
      <ChatHead mark={<TeamLook key={group.id} group={group} />} title={group.name} testId="team-title">
        {mapOpen && <Button variant="ghost" size="sm" onClick={() => showMap(false)}><Trans>Torna alla chat</Trans></Button>}
        <Button variant="ghost" size="sm" icon aria-label={t`Impostazioni della squadra`} title={t`Impostazioni della squadra`} onClick={() => openPreferences('squadra:' + group.id)}><Icon icon={Settings} /></Button>
        {!rightPanel && <Button ref={panelBtnRef} variant="ghost" size="sm" icon aria-label={t`Mostra il pannello della squadra`} title={t`Mostra il pannello della squadra`} onClick={openMembers}><Icon icon={PanelRight} /></Button>}
      </ChatHead>

      {/* A3 (fase centro-autorizzazioni): sopra resta il riquadro GLOBALE,
          ridotto («+N altrove»), solo per richieste di altre squadre o bot —
          la barra della squadra è quella di Q2, dentro la colonna */}
      <ApprovalsBannerElsewhere />
      {jump && (jump.state === 'missing' || jump.state === 'failed') && (
        <div role="alert" data-testid="message-jump-error" className="mx-4 mt-16">
          <Notice fill action={<Button size="sm" variant="ghost" onClick={() => useStore.setState({ messageJump: undefined })}><Trans>Chiudi</Trans></Button>}>
            {jump.state === 'missing' ? <Trans>Messaggio non più disponibile in questa chat.</Trans> : <Trans>Non riesco a caricare il messaggio.</Trans>}
          </Notice>
        </div>
      )}
      {!mapOpen && !browser && !sheets.panel && <ChatFind key={openGroupId} bar={findBarRef} view={scrollRef} composer={taRef} onOpen={setFinding} />}
      {mapOpen ? <TeamMap group={group} write={write} back={() => { readingPosition.current = null; showMap(false) }} draft={mapDraft}
        change={value => root.setState({ mapText: value })}
        approval={request => <TimelineApprovalCard key={request.approvalId} beside
          c={{ ...request, pending: true, fixed: request.why === 'fisso' }} />} /> : <>
      {/* Fase design (DS4): LA COLONNA DI LETTURA, come nella chat (fatta a
          mano come fa PageShell: qui la testata è sospesa sul transcript). Il
          contenitore che scorre è largo quanto l'AREA (niente respiro
          laterale: la barra sta sul bordo destro) e riserva la sua barra su
          tutti e due i lati (scrollbar-gutter: la barra di scroll-thin OCCUPA
          6 px, riservati da un lato solo il contenuto sarebbe 3 px fuori
          centro); DENTRO il contenuto è centrato alla larghezza di lettura
          (PageColumn reading: min(720, area − 12 − 2·margine)). Il contenitore
          di query è questo involucro, NON <main> (la containment di layout
          farebbe di <main> il riferimento dei position:fixed) */}
      <div className="@container flex min-h-0 flex-1 flex-col">
        <div
          ref={scrollRef}
          onScroll={e => {
            const view = e.currentTarget
            if (linkedPost != null && view.scrollHeight - view.clientHeight - view.scrollTop < 3) setLinkedPost(undefined)
          }}
          className="chat-transcript scroll-thin min-h-0 flex-1 overflow-y-auto overflow-x-hidden [scrollbar-gutter:stable_both-edges]"
        >
          {/* pt-chat-top = 68: la testata sospesa (46) + il respiro di 22.
              gap-6 (CC3, fase chat-carattere): 24 px fra le righe, come la chat uno-a-uno
              (RC2 di chat-leggera; prima 12 qui come lì) — la stessa colonna di lettura, lo stesso ritmo */}
          <PageColumn inset="chat" className="flex flex-col gap-chat-gap pb-chat-gap pt-chat-top">
            {groupMessages.length === 0 && (
              <Text className="mt-16 text-center" size="small" tone="muted"><Trans>Nessun messaggio nella squadra.</Trans></Text>
            )}
            {/* Q4 (fase squadra): la timeline fonde i messaggi e le card di
                approvazione nate nei turni della squadra, nel punto in cui sono
                nate (ordine per tempo) */}
            {(() => {
              type Row = { key: string; at: number; node: ReactNode; chip?: boolean }
              const rows: Row[] = []
              const embedded = new Set(groupMessages.flatMap(({ mission }) => {
                const id = mission?.candidate?.message ?? mission?.version
                return id ? [id] : []
              }))
              const folded = finding || linkedPost != null || jump?.group === group.id ? undefined
                : teamTimeline(groupMessages.filter((m) => !m.direct), group.coordinatorId, new Set(working.map((a) => a.id)))
              for (const m of groupMessages) {
                // what you and one agent say to each other is in its place, in the column
                if (embedded.has(m.id) || m.direct) continue
                const chip = folded?.get(m.id)
                if (chip === null) continue
                if (chip) { rows.push({ key: `m${m.id}`, at: m.createdAt, chip: true, node: <WorkedChip {...chip} /> }); continue }
                const node =
                  m.authorKind === 'system' ? (
                    // le righe di sistema con Notice (il testo tradotto: groupSystemText di Chat)
                    <Notice className="justify-center"><span className="text-center">{groupSystemText(m.text)}</span></Notice>
                  ) : m.mission ? (
                    <MissionCard memberName={id => memberAgent(id)?.name} key={`${m.id}-${m.mission.version}-${m.mission.quality?.mode}`} group={group.id} objective={m.text} info={m.mission} owner={memberAgent(m.mission.coordinator)?.name} />
                  ) : m.authorKind === 'user' ? (
                    <div className="flex flex-col items-end gap-1">
                      {/* G1 (fase 0.3.1001 grafica): bolla utente NEUTRA, gli stessi
                          token --bubble-user della chat uno-a-uno. Fase design
                          (DS4): la taglia della chat (text-chat, come i messaggi del bot), al massimo l'85% della colonna,
                          il raggio delle superfici (prima 75% e l'angolo stretto) */}
                      <div data-chat-text="" dir={readingDirection(m.text)} className="min-w-0 max-w-[84%] rounded-menu wrap-anywhere bg-[var(--bubble-user)] px-bubble-inset py-nav-inset text-chat whitespace-pre-wrap text-[var(--bubble-user-foreground)]">
                        {m.text}
                      </div>
                      {m.packet && sheets.sent(m.id, m.packet)}
                    </div>
                  ) : m.authorKind === 'relay' ? (
                    <RelayRow m={m} />
                  ) : m.authorKind === 'artifact' ? (
                    <ArtifactCard m={m} agents={agents} />
                  ) : (
                    <TeamBotMessage
                      m={m} group={group}
                      links={m.privateReply && sheets.links(groupMessages.find(post => post.id === m.replyTo))}
                    />
                  )
                rows.push({ key: `m${m.id}`, at: m.createdAt, node, chip: m.authorKind === 'artifact' })
              }
              for (const c of groupCards) {
                rows.push({ key: `c${c.id}`, at: c.when, node: <TimelineApprovalCard c={c} /> })
              }
              rows.sort((a, b) => a.at - b.at); const spots = teamSpots(groupMessages)
              // K3, difetto (f): le righe della timeline sono una LISTA (role="list" sul
              // contenitore, che non dispone nulla: contents) e la card di approvazione è
              // una sua voce (role="listitem"): per il controllo dei doppioni della
              // galleria (R2) è una riga — due approvazioni con gli stessi bottoni non
              // sono un difetto. `contents`: il ritmo resta quello della colonna (gap-6)
              const lista = rows.map((r, i) => <div key={r.key} id={r.key.startsWith('m')?'post-'+r.key.slice(1):undefined} tabIndex={-1}
                className={cn(r.key === 'm' + linkedPost && 'rounded-surface bg-primary/10', r.chip && i > 0 && '-mt-4')}
              >{r.node}</div>)
              return rows.length > 0 ? <JobCosts spots={spots}><div role="list" className="contents">{lista}</div></JobCosts> : null
            })()}
            {working.length > 0 && (
              <div className="-mt-3 flex flex-col gap-2">
                {working.map((a) => (
                  <MemberActivity key={a.id} agent={a} />
                ))}
              </div>
            )}
          </PageColumn>
        </div>
      </div>

      {/* il campo: segnaposto di S3.4, autocompletamento @ sui membri.
          correzioni 2 (Q2): @container sul footer, il campo non scende mai
          sotto 120 px e il bottone Invia resta DENTRO; il popup @ non supera
          mai il bordo (Q4). Fase design (DS4): il campo sta in una PageColumn
          reading, la STESSA del transcript; px-1.5 sull'involucro della colonna
          perché il corpo che scorre riserva 6 px di barra per lato. Il campo è
          una superficie (rounded-surface) a una riga come a dieci, i controlli
          di Button (Invia da 36, come il campo) */}
      <footer className="@container shrink-0 pb-5">
        <div className="px-1.5">
          <PageColumn inset="composer" className="flex flex-col">
            <div className="relative">
              {mentionOptions.length > 0 && (
                <div className="absolute bottom-full left-4 z-10 mb-2 w-64 max-w-[calc(100vw-1.5rem)] rounded-surface bg-card p-1 shadow-soft">
                  {mentionOptions.map((m, i) => (
                    <button
                      key={m.agentId}
                      className={cn('flex h-control-sm w-full items-center gap-2 rounded-control px-3 text-left text-body transition', i === mentionIdx ? 'bg-muted' : 'hover:bg-muted/60')}
                      onClick={() => pickMention(m.name)}
                    >
                      <Text as="span" size="inherit" tone="muted" shrink={false}>@</Text>{m.name}
                      {group.coordinatorId === m.agentId && <Text as="span" size="caption" tone="muted" shrink={false} className="ml-auto"><Trans>coordinatore</Trans></Text>}
                    </button>
                  ))}
                </div>
              )}
              {target && !everyone && <Text className="mb-1" size="caption" tone="muted"><Trans>Il messaggio resta nella chat della squadra. Anche il coordinatore riceve la menzione.</Trans></Text>}
              {conflict && <Text role="alert" size="small" tone="destructive">{overLimit ? i18n._('rpc.groupRecipients') : <Trans>Controlla il destinatario e le menzioni prima di inviare.</Trans>}</Text>}
              <ComposerFrame onSend={sendNow} top={sheets.tray} request={<ComposerApproval groupId={group.id} more={
                <Button variant="ghost" size="sm" data-testid="team-approvals-all" onClick={() => setApprovalsQueueOpen(true)}><Trans>Rivedi tutte</Trans></Button>
              } />}>
                <ComposerField dir={readingDirection(text)}
                  aria-label={t`Messaggio`}
                  disabled={sheets.busy}
                  onPaste={target ? undefined : sheets.onPaste}
                  ref={taRef}
                  placeholder={everyone ? t`Scrivi a tutti` : target && recipient ? t`Scrivi a ${recipient.name}` : sheets.count && coordinator ? t`Scrivi a ${coordinator.name}` : sheets.panel ? t`Scrivi alla squadra` : placeholder}
                  value={text}
                  onChange={(e) => { dismiss(undefined); setMentionIdx(0); setText(e.target.value) }}
                  onKeyDown={(e) => {
                    if (mentionOptions.length > 0 && ['ArrowDown', 'ArrowUp', 'Escape', 'Tab'].includes(e.key)) {
                      e.preventDefault()
                      if (e.key === 'Escape' || e.key === 'Tab') { setMentionIdx(0); dismiss(text) }
                      else setMentionIdx((i) => (e.key === 'ArrowDown' ? (i + 1) % mentionOptions.length : (i - 1 + mentionOptions.length) % mentionOptions.length))
                      return
                    }
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault()
                      if (mentionOptions.length > 0) pickMention((mentionOptions[mentionIdx] ?? mentionOptions[0]!).name)
                      else sendNow()
                    }
                  }}
                />
                <ComposerBar end={<>
                  {responding && <PromptContext agentId={responding.id} groupId={group.id} />}
                  {responding && <PromptModel key={'model-' + responding.id} agent={responding} />}
                  <ComposerSend aria-label={sheets.sendLabel} title={sheets.sendLabel} disabled={!text.trim() || !!conflict || sheets.disabled} />
                </>}>
                  {!target && sheets.picker(coordinator && !sheets.count && (
                    <DropdownMenuItem data-testid="mission-start" disabled={!text.trim()} onSelect={() => setMission(true)}>
                      <Icon icon={ShieldCheck} />{text.trim() ? <Trans>Affida una missione</Trans> : <Trans>Affida una missione: prima scrivi</Trans>}
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <ComposerPill disabled={sheets.busy} aria-label={t`A chi scrivi`} title={everyone ? t`Tutti` : responding?.name ?? group.name}>
                        {responding ? <BotFace id={responding.id} size={18} /> : <Icon icon={Users} />}
                        <span className="max-w-32 truncate @max-[410px]:hidden">{everyone ? <Trans>Tutti</Trans> : responding?.name ?? group.name}</span>
                      </ComposerPill>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent side="top" align="start" sideOffset={8} className="w-57.5" onCloseAutoFocus={e => { e.preventDefault(); taRef.current?.focus() }}>
                      {group.members.map(m => <DropdownMenuItem key={m.agentId} onSelect={() => write(m.agentId)}>
                        <BotFace id={m.agentId} size={18} /><span className="min-w-0 flex-1 truncate">{m.name}</span>
                        {m.coordinator && <Text as="span" size="small" tone="muted" shrink={false}><Trans>coordina</Trans></Text>}
                      </DropdownMenuItem>)}
                      {canAskAll && <DropdownMenuItem onSelect={() => write(EVERYONE)}><Icon icon={Users} /><Trans>Tutti</Trans></DropdownMenuItem>}
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <TeamAccess group={group} />
                </ComposerBar>
              </ComposerFrame>
              {coordinator && <StartMission key={group.id} open={mission} setOpen={setMission} hasSpecialists={group.members.length > 1} group={group.id} objective={text.trim()} done={() => setText('')} />}
            </div>
          </PageColumn>
        </div>
      </footer>
      </>}
    </main>
    {browser && (
      <ChatFiles
        key={browser}
        library={browser === 'library'}
        rows={browser === 'library' ? libraryFiles : files}
        selected={sheets.selected}
        problem={listingError || sheets.notice}
        busy={sheets.busy}
        act={act}
        close={() => showFiles(undefined)}
        browse={() => showFiles('library')}
      />
    )}
    {sheets.panel}
    </>
  )
}
