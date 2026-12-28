// La finestra «Cerca», com'è nei mockup approvati il 27 dicembre 2026: il campo in alto, poi i bot e
// le squadre col nome cercato, poi i messaggi. La barra dietro non cambia mentre si cerca.
//
// I messaggi si leggono dalle stesse chat che apri tu, una alla volta, quando smetti di scrivere:
// niente indice e niente parole cercate salvate (lib/message-search).
import { useEffect, useMemo, useRef, useState } from 'react'
import { Plural, Trans, useLingui } from '@lingui/react/macro'
import { api, useStore } from '../store'
import { buildSidebarModel, searchPlaces, uniqueSidebarMatch } from '../sidebar-utils'
import { searchMessages, searchSoon, sources, type Hit } from '../lib/message-search'
import { formatDate, formatTime } from '../lib/i18n'
import { Portrait } from './BotControls'
import { ListRow } from './ui/list-row'
import { SearchGroup, SearchNote, SearchWindow } from './ui/search-window'
import { TeamMark } from './ui/team-look'

/** Una lettera sola combacia con quasi tutto: i messaggi si cercano da due. */
export const MESSAGE_SEARCH_FROM = 2

/** Oggi l'ora; prima il giorno; prima ancora anche l'anno. */
export function hitTime(at: number, now = Date.now()): string {
  const d = new Date(at)
  const today = new Date(now)
  if (d.toDateString() === today.toDateString()) return formatTime(at)
  return formatDate(at, { day: 'numeric', month: 'short', ...(d.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' }) })
}

type Found = Awaited<ReturnType<typeof searchMessages>>

/** I messaggi trovati, con quello che manca detto a parole. `busy`: sono quelli di prima, i nuovi stanno arrivando. */
export function MessageResults({ found, busy = !found, onOpen }: { found: Found | undefined; busy?: boolean; onOpen(hit: Hit): void }) {
  const { t } = useLingui()
  const agents = useStore((s) => s.agents)
  const groups = useStore((s) => s.groups)
  const count = found?.hits.length ?? 0
  return (
    <SearchGroup live title={busy || !found || !count ? <Trans>Messaggi</Trans> : found.more ? <Trans>Messaggi, i {count} più recenti</Trans> : <Trans>Messaggi, {count}</Trans>}>
      {busy && !count && <SearchNote><Trans>Ricerca in corso…</Trans></SearchNote>}
      {found && !busy && !count && !found.incomplete && <SearchNote><Trans>Nessun messaggio trovato</Trans></SearchNote>}
      {found?.hits.map((hit) => {
        const agent = agents.find((a) => a.id === hit.id)
        const team = groups.find((g) => g.id === hit.id)
        return (
          <ListRow naturalSign key={`${typeof hit.id}${hit.id}:${hit.post}`} testId="message-hit" onClick={() => onOpen(hit)}
            segno={agent ? <Portrait agent={agent} size={22} /> : <TeamMark icon={team?.icon} color={team?.color} />}
            titolo={hit.name} sottotitolo={<span dir="auto">{hit.preview}</span>} metadato={hitTime(hit.time)} />
        )
      })}
      {found?.incomplete && !busy && <SearchNote>{t`Alcune chat non sono disponibili. Riprova.`}</SearchNote>}
    </SearchGroup>
  )
}

export function SearchDialog({ onClose, initialQuery = '' }: { onClose(): void; initialQuery?: string }) {
  const { t } = useLingui()
  const agents = useStore((s) => s.agents)
  const groups = useStore((s) => s.groups)
  const mainAgentId = useStore((s) => s.mainAgentId)
  const pins = useStore((s) => s.sidebarPins)
  const [query, setQuery] = useState(initialQuery)
  const [found, setFound] = useState<{ key: string; result: Found }>()
  const opened = useRef(false)
  const term = query.trim()
  const model = useMemo(() => buildSidebarModel(agents, groups, mainAgentId, query, undefined, { pins }), [agents, groups, mainAgentId, query, pins])
  const places = searchPlaces(model, query)
  // una chat nuova, archiviata o eliminata mentre si cerca rifà la ricerca
  const scope = JSON.stringify(sources(agents, groups).map((s) => s.id))
  const key = `${term} ${scope}`

  useEffect(() => {
    if (term.length < MESSAGE_SEARCH_FROM) return setFound(undefined)
    return searchSoon((stale) => {
      const s = useStore.getState()
      return searchMessages(api, sources(s.agents, s.groups), term, stale)
    }, (result) => setFound({ key, result }))
  }, [key])

  const open = (id: string | number, post?: number): void => {
    opened.current = true
    onClose()
    const store = useStore.getState()
    if (typeof id === 'number') store.openGroup(id, post)
    else {
      if (post === undefined) store.openGroup(null)
      void store.select(id, post)
    }
  }
  const openHit = (hit: Hit): void => {
    const s = useStore.getState()
    if (sources(s.agents, s.groups).some((x) => x.id === hit.id)) open(hit.id, hit.post)
  }
  const enter = (): void => {
    const match = uniqueSidebarMatch(model, query)
    if (match) open('team' in match ? match.team : match.agent)
  }

  return (
    // aperta una chat, il fuoco è suo
    <SearchWindow title={t`Cerca`} placeholder={t`Cerca bot, squadre e messaggi`} testId="search-dialog"
      value={query} onChange={setQuery} onEnter={enter} onClose={onClose} keepFocus={() => opened.current}>
      <SearchGroup title={<Trans>Bot e squadre</Trans>}>
        {places.length === 0 && <SearchNote><Trans>Nessun bot o squadra con questo nome</Trans></SearchNote>}
        {places.map((p) => 'team' in p
          ? <ListRow naturalSign key={`g${p.team.group.id}`} testId="search-place" onClick={() => open(p.team.group.id)} segno={<TeamMark icon={p.team.group.icon} color={p.team.group.color} />} titolo={p.team.group.name}
              sottotitolo={<Plural value={p.team.members.length + (p.team.coordinator ? 1 : 0)} one="Squadra, # agente" other="Squadra, # agenti" />} />
          : <ListRow naturalSign key={p.agent.id} testId="search-place" onClick={() => open(p.agent.id)} segno={<Portrait agent={p.agent} size={22} />} titolo={p.agent.name}
              sottotitolo={p.agent.id === model.main?.id ? <Trans>la tua chat</Trans> : p.agent.description || <Trans>Bot</Trans>} />)}
      </SearchGroup>
      {term.length >= MESSAGE_SEARCH_FROM && <MessageResults found={found?.result} busy={found?.key !== key} onOpen={openHit} />}
    </SearchWindow>
  )
}
