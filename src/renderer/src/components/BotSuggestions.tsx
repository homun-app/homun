// The suggestions of the right column of a bot (rules in lib/bot-suggestions).
import { useEffect, useMemo, useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { msg } from '@lingui/core/macro'
import { Link2, PencilLine, Repeat } from 'lucide-react'
import { loadAppCatalog } from '../../../shared/app-catalog'
import { botSuggestions, type BotSuggestion } from '../lib/bot-suggestions'
import { phraseIn } from '../lib/i18n'
import { api, useStore } from '../store'
import { Button } from './ui/button'
import { X } from './ui/glyphs'
import { Icon } from './ui/icon'
import { PanelGroup, PanelList, PanelRow } from './ui/side-panel'

/** Il setting dove vivono i suggerimenti ignorati: { [agentId]: [id…] }. */
const DISMISS_SETTING = 'suggestions.dismissed'

const SUGGESTION_ICON: Record<BotSuggestion['icon'], typeof Link2> = {
  link: Link2,
  repeat: Repeat,
  edit: PencilLine
}

/** What this bot could do next, from rules and never from the model: each one can be put away, and does not come back for this bot. */
export function SuggestionsBlock({ agentId }: { agentId: string }) {
  const { i18n } = useLingui()
  const entries = useStore((s) => s.entries)
  const agents = useStore((s) => s.agents)
  const connectors = useStore((s) => s.connectors)
  const composio = useStore((s) => s.composio)
  const composioGateway = useStore((s) => s.composioGateway)
  // PL1 (fase plugin): il suggerimento «Collega <App>» apre la pagina
  // Plugin DIRETTAMENTE sul dettaglio di quell'app
  const openPlugin = useStore((s) => s.openPlugin)
  const setComposerPrefill = useStore((s) => s.setComposerPrefill)
  const openBotSettings = useStore((s) => s.openBotSettings)
  const setRightPanel = useStore((s) => s.setRightPanel)
  // P3 (fase pagine · ritocchi): la lingua dell'UTENTE per il testo
  // precompilato della routine (può differire da quella dell'interfaccia)
  const activeLanguage = useStore((s) => s.activeLanguage)
  const [userLang, setUserLang] = useState<'it' | 'en' | null>(null)
  const [open, setOpen] = useState(true)
  const [dismissed, setDismissed] = useState<string[]>([])
  const [installed, setInstalled] = useState<Array<{ id: string; enabledFor?: string[] | null; needsAuth?: unknown; needsReauth?: boolean }> | null>(null)

  useEffect(() => {
    let alive = true
    setDismissed([])
    setInstalled(null)
    setUserLang(null)
    void api.settingsGet<Record<string, string[]>>(DISMISS_SETTING, {})
      .then((v) => { if (alive) setDismissed(v[agentId] ?? []) })
      .catch(() => undefined)
    // P3: l'ultima lingua rilevata da un messaggio umano (currentUserLanguage
    // del daemon); null → vale la lingua dell'interfaccia
    void api.settingsGet<string | null>('agent.userLanguage', null)
      .then((v) => { if (alive) setUserLang(v === 'it' || v === 'en' ? v : null) })
      .catch(() => undefined)
    void api.connectorsInstalled()
      .then((r) => { if (alive) setInstalled((r as { servers: Array<{ id: string; enabledFor?: string[] | null; needsAuth?: unknown; needsReauth?: boolean }> }).servers) })
      .catch(() => undefined)
    return () => { alive = false }
  }, [agentId])

  // le app del catalogo con il loro stato per QUESTO bot (la stessa regola
  // della finestra App: collegata diretta o dentro l'account Composio)
  const apps = useMemo(() => {
    const staticReady = new Set(connectors.filter((c) => c.clientRegistration === 'static' && c.hasStaticCredentials).map((c) => c.id))
    const catalog = loadAppCatalog({ staticClientsReady: staticReady })
    const directState = new Map(connectors.map((c) => [c.id, c.state.status]))
    const gateway = new Map((composioGateway?.connected ?? []).map((a) => [a.slug, a]))
    const key = new Map((composio?.connected ?? []).map((a) => [a.slug, a]))
    const serverById = new Map((installed ?? []).map((s) => [s.id, s]))
    return catalog.map((app) => {
      let connectedForBot = false
      const server = app.directId ? serverById.get(app.directId) : undefined
      if (server) {
        const enabled = server.enabledFor == null || server.enabledFor.includes('*') || server.enabledFor.includes(agentId)
        connectedForBot = enabled && !server.needsAuth && !server.needsReauth
      } else if (app.directId && directState.get(app.directId) === 'connected') {
        // collegata senza righe per-bot: vale per tutti i bot
        connectedForBot = true
      }
      const slug = app.composioSlug
      if (!connectedForBot && slug) {
        const g = gateway.get(slug)
        const k = key.get(slug)
        connectedForBot = g?.status === 'ACTIVE' || k?.status === 'ACTIVE'
      }
      return { id: app.id, name: app.name, connectedForBot }
    })
  }, [connectors, composio, composioGateway, installed, agentId])

  const suggestions = useMemo(() => botSuggestions({
    messages: entries
      .filter((e) => e.kind === 'message' && e.role === 'user')
      .map((e) => ({
        text: e.content,
        at: e.createdAt,
        initiator: e.meta?.initiator as string | undefined,
        fromAgentId: e.meta?.fromAgentId as string | undefined
      })),
    apps,
    agentDescription: agents.find((a) => a.id === agentId)?.description ?? '',
    turns: entries.filter((e) => e.kind === 'message' && e.role === 'user' && !e.meta?.initiator && !e.meta?.fromAgentId).length,
    dismissed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [entries, apps, agents, agentId, dismissed])

  const dismiss = (id: string): void => {
    setDismissed((d) => [...d, id])
    void api.settingsGet<Record<string, string[]>>(DISMISS_SETTING, {})
      .then((all) => api.settingsSet(DISMISS_SETTING, { ...all, [agentId]: [...new Set([...(all[agentId] ?? []), id])] }))
      .catch(() => undefined)
  }
  /**
   * P3: il testo precompilato della routine segue la lingua dell'UTENTE (o,
   * in mancanza, quella dell'interfaccia): «Fai di questo una routine: …» /
   * «Make this a routine: …». Quando la lingua coincide con quella attiva
   * basta il msg macro; quando DIFFERISCE si legge la frase dal catalogo di
   * quella lingua (i18n.t traduce sempre nella lingua attiva) — il msgid è
   * quello del macro, così i due testi non possono divergere.
   */
  const makeRoutinePrefill = async (request: string): Promise<void> => {
    const lang = userLang ?? activeLanguage
    const phrase = msg`Fai di questo una routine: ${request}`
    const text = lang === activeLanguage
      ? i18n.t(phrase)
      : await phraseIn(lang, phrase.id!, { request })
    setComposerPrefill(text)
    setRightPanel(false)
  }
  const run = (s: BotSuggestion): void => {
    if (s.action.kind === 'connect-app') openPlugin({ kind: 'app', appId: s.action.appId })
    else if (s.action.kind === 'create-routine') void makeRoutinePrefill(s.action.request)
    else openBotSettings('description')
  }
  if (suggestions.length === 0) return null
  /** P3: il testo della riga lo costruisce la UI da action.kind (+ il nome
   * dell'app del catalogo), nella lingua dell'interfaccia — il modello puro
   * non porta più etichette fisse. */
  const labelOf = (s: BotSuggestion): string => {
    if (s.action.kind === 'connect-app') {
      // il nome come ESPRESSIONE del template: il segnaposto resta {0} (il
      // msgid condiviso con la UI di oggi) invece di uno nominato che il
      // catalogo non ha
      const { appId } = s.action
      return i18n.t(msg`Collega ${apps.find((a) => a.id === appId)?.name ?? ''}`)
    }
    return s.action.kind === 'create-routine'
      ? i18n.t(msg`Crea una routine`)
      : i18n.t(msg`Descrivi cosa fa questo bot`)
  }
  return (
    <PanelGroup testId="bot-suggestions" title={<Trans>Suggerimenti</Trans>} open={open} onClick={() => setOpen(!open)}>
      <PanelList>
        {suggestions.map((s) => (
          <PanelRow key={s.id} testId="bot-suggestion" mark={<Icon icon={SUGGESTION_ICON[s.icon] ?? Link2} />} name={labelOf(s)} onClick={() => run(s)} menu={
            <Button variant="ghost" size="sm" icon aria-label={i18n.t(msg`Ignora il suggerimento`)} title={i18n.t(msg`Ignora il suggerimento`)} data-testid="bot-suggestion-dismiss" onClick={() => dismiss(s.id)}>
              <Icon icon={X} />
            </Button>} />
        ))}
      </PanelList>
    </PanelGroup>
  )
}
