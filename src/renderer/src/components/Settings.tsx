// Settings fill the window (mockups approved on 27 December 2026): on the left the way back to Homun, the
// search and the sections; on the right the head of the section, and under it the only part that
// scrolls, 664 px wide. Under 1000 px the left column hides behind a button. It is still a dialog:
// Esc closes, the keyboard stays inside, and the first focus goes to the sections.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { msg, plural } from '@lingui/core/macro'
import type { MessageDescriptor } from '@lingui/core'
import { Portrait } from './BotControls'
import { BotPage } from './settings/BotPage'
import { TeamPage } from './settings/TeamPage'
import { TeamMark } from './ui/team-look'
import { MemoryPanel } from './MemoryPanel'
import { SearchField } from './ui/search-field'
import { ColumnHead } from './ui/column-head'
import { ChevronLeft, ChevronRight, Cpu, Ellipsis, Gauge, Key, Monitor, PanelLeft, RefreshCw, Settings as SettingsIcon, ShieldCheck, X } from './ui/glyphs'
import { Icon } from './ui/icon'
import type { LucideIcon } from 'lucide-react'
import { changeSetting, MUTED, muteBot } from '../lib/change-setting'
import { sendForm, useGone } from '../lib/send-form'
import { api, useStore } from '../store'
import { formatDate, formatTime } from '../lib/i18n'
import { SUPPORTED_UI_LANGUAGES, type UiLanguageSetting } from '../../../shared/ui-language'
import { agenda, dayStart, isCheck } from '../lib/routine-agenda'
import { withMailSearch } from '../lib/mail-search'
import { describeTrigger } from '../../../shared/cron-human'
// fase 17c (C5/C6): lingua attiva per le descrizioni; fiducia e template dai codici
import { i18n } from '../lib/i18n'
import { cn } from '../lib/utils'
import { VaultTab } from './VaultSettings'
import { GITHUB_CI_FIELD } from '../../../shared/github-ci'
import { GITHUB_REVIEW_FIELD } from '../../../shared/github-review'
import { GITHUB_PR_FIELD } from '../../../shared/github-pr'
import { GITHUB_PUSH_FIELD } from '../../../shared/github-push'
import { choosePollTool, chooseQueryArgName } from '../../../shared/triggers'
import type { AgentFolderInfo, RoutineInfo, RoutineSuggestion, ConnectorInfo, McpServerInfo, RoutineTrigger, ThinkingSetting, WebSearchStatusRpc, WebSearchProviderStatusRpc, ModelUsageRow, ModelPrice, ModelPriceMap, UsageWorkCount } from '../../../shared/types'
// fase 18b (K2): la selezione delle righe dell'editor dei prezzi (funzione pura)
import { isLocalProvider } from '../../../shared/network-host'
import { priceEditorRows, readPrice, withPrice } from '../lib/price-editor'
// fase 16c (C3.4): i base URL noti e la prova «vale solo l'ultima»
import { isLocalModel } from '../../../main/agent/live-models'
import { fmtAmount, fmtCost, fmtPrice } from '../lib/fmt'
import { Dialog, DialogContent, DialogTitle } from './ui/dialog'
import { Button, buttonVariants } from './ui/button'
import { Segmented } from './ui/segmented'
import { Switch } from './ui/switch'
import { Input } from './ui/input'
import { Select } from './ui/select'
import { PageColumn } from './ui/page-shell'
import { DataTable, Cell, type DataTableColumn } from './ui/data-table'
// fase 16c (C4): la vista condivisa con la finestra «Collega app»
// fase impostazioni (I2/I4/I5): le pagine nuove e i pezzi comuni
import { ModelsPage } from './settings/ModelsPage'
import { RoutineConsents } from './settings/RoutineConsents'
import { ApprovalsPage } from './settings/ApprovalsPage'
import { SettingsPage } from './settings/SettingsPage'
import { SettingsAdvanced } from './settings/SettingsAdvanced'
import { Card } from './ui/card'
import { Checkbox } from './ui/checkbox'
import { Field } from './ui/field'
import { Textarea } from './ui/textarea'
import { ModelSelect } from './ui/ModelSelect'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './ui/dropdown-menu'
import { SettingsGroup } from './settings/SettingsGroup'
import { SettingsNote, SettingsRow, FIELD_ROW_CLS, FOCUS_RING } from './settings/SettingsRow'
import { OfficeCopy } from './settings/OfficeCopy'
import { PersonalTransfer } from './settings/PersonalTransfer'
import { DiskSpaceSection } from './settings/DiskSpaceSection'
import { EngineSection } from './settings/EngineSection'
import { Text } from './ui/text'
import { DEFAULT_DELIVERY_WINDOW, deliveryWindowOf, type DeliveryWindowConfig } from '../../../shared/delivery-window'

/** Le sezioni con i nomi e le icone per la UI (I5.4). */
const SECTIONS: Record<string, { label: MessageDescriptor; icon: LucideIcon }> = {
  generale: { label: msg`Generali`, icon: SettingsIcon },
  dati: { label: msg`Dati e computer`, icon: Monitor },
  modelli: { label: msg`Modelli`, icon: Cpu },
  approvazioni: { label: msg`Approvazioni`, icon: ShieldCheck },
  vault: { label: msg`Cassaforte`, icon: Key },
  routine: { label: msg`Routine`, icon: RefreshCw },
  uso: { label: msg`Uso e costi`, icon: Gauge }
}

/** The page of a section, of a team, of a bot or of its memory. */
const isTab = (tab: string): boolean => tab in SECTIONS || /^(bot|memoria|squadra):/.test(tab)

/** L'ora della riga «Quando consegnare»: il campo da 32 delle righe, largo quanto basta per «23:59» senza tagliare e senza restringersi in flex (R2). */
const ORA_CLS = cn(FIELD_ROW_CLS, 'w-20 shrink-0 px-2 text-center tabular-nums')

/** La lingua attiva come UiLanguage (fase 17c, C6). */
function uiLang(): 'it' | 'en' {
  return i18n.locale === 'en' ? 'en' : 'it'
}

/** I dati iniziali della scheda «Uso e costi» (per i test senza effect; nel prodotto si caricano dall'api) — la cucitura sta sul padre, come registroInitial in ApprovalsCenter: UsageTab non è esportato, il test passa da qui. */
export function Settings({ usageInitial, routinesInitial }: { usageInitial?: UsageInitial; routinesInitial?: RoutinesTabInitial } = {}) {
  const { i18n } = useLingui()
  const setSettingsOpen = useStore((s) => s.setSettingsOpen)
  // OA3 (fase onboarding-a): la guida aspetta il modello — chi arriva qui dal
  // suo passo model torna alla guida chiudendo le Impostazioni
  const guideWaitingModel = useStore((s) => s.onboarding?.needed === true && s.onboarding.state?.step === 'model')
  const setSettingsTab = useStore((s) => s.setSettingsTab)
  const pendingTab = useStore((s) => s.settingsTab)
  // RV2 (fase beta.2): la scheda richiesta è già il valore INIZIALE (niente
  // primo fotogramma su «Generali» che poi salta); l'effetto sotto resta per
  // i cambi a finestra aperta e consuma il setting
  const agents = useStore(s => s.agents)
  const groups = useStore(s => s.groups)
  const teams = groups.filter(g => !g.archivedAt && !g.deletedAt)
  const bots = agents.filter(a => !a.parentId && !a.archivedAt && !a.deletedAt)
  const owners = bots.map(a => {
    const peers = bots.filter(b => b.name === a.name)
    const suffix = peers.length > 1 ? ' (' + (peers.indexOf(a) + 1) + ')' : ''
    return { id: a.id, name: a.name + suffix }
  })
  const [query, search] = useState('')
  const [dirty, setDirty] = useState(false)
  const [blocked, setBlocked] = useState(false)
  /** False when it stays, because instructions are waiting to be saved. */
  function navigate(next?: string): boolean {
    if (dirty) {
      setBlocked(true)
      document.getElementById('permanent-instructions')?.focus()
      return false
    }
    setBlocked(false)
    setMenu(false)
    if (next) setTab(next)
    else setSettingsOpen(false)
    return true
  }
  const term = query.trim().toLocaleLowerCase()
  const matches = (text: string) => text.toLocaleLowerCase().includes(term)
  const keywords: Record<string, MessageDescriptor> = {
    generale: msg`Tema lingua avvio aggiornamenti aspetto notifiche orario ricerca web`,
    dati: msg`Copia salva esporta importa computer motore spazio disco passaggi pausa`,
    modelli: msg`Provider modello collegamenti`,
    approvazioni: msg`Permessi autonomia sicurezza`,
    vault: msg`Password segreti`, routine: msg`Automazioni`, uso: msg`Consumi prezzi`
  }
  const visible = Object.keys(SECTIONS).filter(k => matches(i18n._(SECTIONS[k]!.label) + ' ' + i18n._(keywords[k]!)))
  const results = owners.filter(a => matches(a.name + ' ' + i18n._(msg`Istruzioni permanenti modello ragionamento autonomia`)))
  const found = teams.filter(g => matches(g.name + ' ' + i18n._(msg`Squadra coordinatore membri autonomia`)))
  const first = visible[0] ?? (found[0] ? 'squadra:' + found[0].id : results[0] && 'bot:' + results[0].id)
  const initialTab = pendingTab ? (isTab(pendingTab) ? pendingTab : 'modelli') : 'generale'
  const [tab, setTab] = useState<string>(initialTab)


  // fase 7: un widget può chiedere di aprire una sezione precisa (es. il
  // provider durante l'onboarding): lo si applica UNA volta e si consuma.
  // RV2 (fase beta.2): la scheda richiesta è già il valore INIZIALE (niente
  // primo fotogramma su «Generali» che poi salta); l'effetto resta per i
  // cambi a finestra aperta e consuma il setting
  useEffect(() => {
    if (pendingTab) {
      search('')
      setTab(isTab(pendingTab) ? pendingTab : 'modelli')
      setSettingsTab(null)
    }
  }, [pendingTab, setSettingsTab])

  // under 1000 px the left column opens over the page
  const [menu, setMenu] = useState(false)
  // il titolo della sezione è la voce della navigazione (stesso msgid): una sola verità
  const selected = bots.find(a => tab === 'bot:' + a.id)
  // its memory is a page of the bot: the bot stays selected in the list
  const remembering = bots.find(a => tab === 'memoria:' + a.id)
  const team = teams.find(g => tab === 'squadra:' + g.id)
  const whose = remembering?.name
  const title = whose !== undefined ? i18n._(msg`Memoria di ${whose}`) : selected?.name ?? team?.name ?? (SECTIONS[tab] ? i18n.t(SECTIONS[tab]!.label) : (tab.startsWith('squadra:') ? i18n._(msg`Squadra non disponibile`) : i18n._(msg`Bot non disponibile`)))

  const row = 'flex h-row-side w-full shrink-0 items-center gap-nav-inset rounded-control px-nav-inset text-left text-body transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring'
  const heading = (words: ReactNode) => <Text size="small" tone="muted" shrink={false} className="min-h-9.5 px-nav-inset pt-4">{words}</Text>
  function navItem(key: string, label: string, icon: ReactNode, accessibleName?: string) {
    const here = tab === key || (remembering !== undefined && key === 'bot:' + remembering.id)
    return <button key={key} type="button" aria-label={accessibleName} onClick={() => navigate(key)} aria-current={here ? 'page' : undefined}
      className={cn(row, here ? 'bg-sidebar-accent' : 'hover:bg-sidebar-hover')}>
      {icon}
      <span className="truncate">{label}</span>
    </button>
  }

  return (
    <Dialog open onOpenChange={(o) => !o && navigate()}>
      <DialogContent
        full
        showCloseButton={false}
        onOpenAutoFocus={(e) => {
          // the sections, so the next Tab is the first of them; the title when they are hidden
          e.preventDefault()
          const nav = document.getElementById('sandbot-settings-nav')
          ;(nav?.offsetParent ? nav : document.getElementById('sandbot-settings-title'))?.focus()
        }}
        onEscapeKeyDown={(e) => { if (menu) { e.preventDefault(); setMenu(false) } }}
      >
        <DialogTitle className="sr-only"><Trans>Impostazioni</Trans></DialogTitle>
        <div className={cn('flex w-60 shrink-0 flex-col border-r border-sidebar-border bg-sidebar', menu ? 'max-[999px]:absolute max-[999px]:inset-y-0 max-[999px]:left-0 max-[999px]:z-10 max-[999px]:shadow-dialog' : 'max-[999px]:hidden')}>
          <ColumnHead name="barra" />
          <div className="flex shrink-0 flex-col px-2">
            <button type="button" data-testid="settings-back" className={cn(row, 'hover:bg-sidebar-hover')} onClick={() => navigate()}>
              <Icon icon={ChevronLeft} />
              <span className="truncate"><Trans>Torna a Homun</Trans></span>
            </button>
            <SearchField compact className="mt-3 mb-4" value={query} onChange={search} placeholder={i18n._(msg`Cerca impostazioni`)}
              ariaLabel={i18n._(msg`Cerca impostazioni`)} onEnter={() => {
                if (first) navigate(first)
              }} />
          </div>
          <nav id="sandbot-settings-nav" tabIndex={-1} aria-label={i18n._(msg`Impostazioni`)} className="outline-none side-scroll scroll-thin flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto pb-3 pl-2">
            {!first && <Text role="status" size="small" tone="muted" className="px-nav-inset"><Trans>Nessun risultato</Trans></Text>}
            {visible.map(key => navItem(key, i18n._(SECTIONS[key]!.label), <Icon icon={SECTIONS[key]!.icon} />))}
            {!!found.length && heading(<Trans>Squadre</Trans>)}
            {found.map(g => navItem('squadra:' + g.id, g.name, <TeamMark icon={g.icon} color={g.color} />, i18n._(msg`Impostazioni della squadra`) + ' · ' + g.name))}
            {!!results.length && heading(<Trans>Bot</Trans>)}
            {results.map(a => {
              const label = i18n._(msg`Impostazioni del bot`) + ' · ' + a.name
              return navItem('bot:' + a.id, a.name, <Portrait agent={bots.find(b => b.id === a.id)!} size={18} />, label)
            })}
          </nav>
        </div>
        <div className="@container flex min-w-0 flex-1 flex-col">
          <ColumnHead name="impostazioni" className="gap-2 border-b pr-3 pl-5">
            {/* past the window buttons, which sit here when the left column is hidden */}
            <Button variant="ghost" icon size="sm" className="no-drag ml-16 min-[1000px]:hidden" aria-label={i18n._(msg`Apri il menu`)} aria-expanded={menu} onClick={() => setMenu(!menu)}>
              <Icon icon={PanelLeft} />
            </Button>
            <h2 id="sandbot-settings-title" tabIndex={-1} className="min-w-0 flex-1 truncate text-chat font-medium outline-none" title={title}>{title}</h2>
            {/* the guide waits for a model: back to its step */}
            {guideWaitingModel && (
              <Button variant="secondary" size="sm" className="no-drag" data-testid="settings-back-to-guide" onClick={() => navigate()}>
                <Trans>Torna alla guida</Trans>
              </Button>
            )}
            <Button variant="ghost" icon size="sm" className="no-drag" aria-label={i18n._(msg`Chiudi`)} onClick={() => navigate()}>
              <Icon icon={X} />
            </Button>
          </ColumnHead>
          <div key={tab} onPointerDown={() => setMenu(false)} className="scroll-thin min-h-0 flex-1 overflow-y-auto overflow-x-hidden [scrollbar-gutter:stable_both-edges]">
            <PageColumn width={tab === 'uso' ? 'usage' : 'settings'} className="pt-6 pb-12">
              {blocked && dirty && <Text tone="destructive" role="alert"><Trans>Salva o scarta le istruzioni prima di uscire.</Trans></Text>}
              {selected && <BotPage key={selected.id} agent={selected} dirty={setDirty} go={navigate} />}
              {team && <TeamPage key={team.id} group={team} go={navigate} />}
              {remembering && <MemoryPanel key={remembering.id} agentId={remembering.id} onClose={() => navigate()} />}
              {tab === 'generale' && <GeneralTab />}
              {tab === 'dati' && <DataTab />}
              {tab === 'modelli' && <ModelsPage />}
              {tab === 'approvazioni' && <ApprovalsPage />}
              {tab === 'vault' && <VaultTab />}
              {tab === 'routine' && <RoutinesTab initial={routinesInitial} />}
              {tab === 'uso' && <UsageTab initial={usageInitial} />}
            </PageColumn>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** I5.3: L'unico interruttore delle impostazioni (quello di «Mostra i passaggi»). */
export function Toggle({ checked, onChange, disabled, label, testId }: {
  checked: boolean
  onChange(v: boolean): void
  disabled?: boolean
  label: string
  /** V5 (fase stato-vivo): il testid dell'interruttore Attivo (facoltativo) */
  testId?: string
}) {
  return <Switch checked={checked} onChange={onChange} disabled={disabled} label={label} testId={testId} />
}

/** After how long away. A value saved before, when any number could be typed, stays among the choices. */
function AwaySelect({ setting, usual, choices, label, name }: {
  setting: 'minAwayHours' | 'awayPauseDays'
  usual: number
  choices: number[]
  label: string
  name(n: number): string
}) {
  const [value, setValue] = useState(usual)
  useEffect(() => { void api.settingsGet(setting, usual).then((v) => setValue(Number(v) || usual)) }, [setting, usual])
  return (
    <Select className={FIELD_ROW_CLS} aria-label={label} value={value} onChange={(e) => {
      setValue(Number(e.target.value))
      void api.settingsSet(setting, Number(e.target.value))
    }}>
      {[...new Set([...choices, value])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{name(n)}</option>)}
    </Select>
  )
}

/** The time zones to choose from. Empty is the one of the Mac, and follows it when it changes. */
function zones(saved: string): string[] {
  const mac = Intl.DateTimeFormat().resolvedOptions().timeZone
  return [...new Set([...Intl.supportedValuesOf('timeZone'), saved])].filter((z) => z !== '' && z !== mac).sort()
}

function GeneralTab() {
  const { t, i18n } = useLingui()
  const agents = useStore((s) => s.agents)
  const theme = useStore((s) => s.theme)
  const setTheme = useStore((s) => s.setTheme)
  const uiLanguage = useStore((s) => s.uiLanguage)
  const setUiLanguage = useStore((s) => s.setUiLanguage)
  // OA2 (fase onboarding-a): la riga «Guida iniziale» — c'è solo se la guida
  // è mai partita (chi usa già Homun da sempre non la vede)
  const onboarding = useStore((s) => s.onboarding)
  const onboardingReopen = useStore((s) => s.onboardingReopen)
  const guideState = onboarding?.state ?? null
  const skippedSteps = guideState?.skipped ?? []
  const [atLogin, setAtLogin] = useState<{ enabled: boolean; requiresApproval: boolean; mechanism: 'agentService' | 'plist' }>({ enabled: false, requiresApproval: false, mechanism: 'plist' })
  const [busy, setBusy] = useState(false)
  // RV1 (fase beta.2): lo stato dell'aggiornamento arriva dallo store (lo
  // riempie App all'avvio); versione, canUpdate e canale vivono lì
  const updater = useStore((s) => s.updaterStatus)
  const appVersion = updater.current
  const canUpdate = updater.canUpdate
  // RP3 (fase rilascio di prova): il canale degli aggiornamenti (locale per
  // l'interruttore ottimistico, si sincronizza quando arriva lo stato)
  const [betaChannel, setBetaChannel] = useState(false)
  useEffect(() => { setBetaChannel(updater.channel === 'beta') }, [updater.channel])
  const [updateBusy, setUpdateBusy] = useState(false)
  const [updateResult, setUpdateResult] = useState<'none' | 'available' | 'current' | 'error'>('none')
  const [tz, setTz] = useState('')
  const macZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const [win, setWin] = useState(DEFAULT_DELIVERY_WINDOW)
  const [disabledNotifications, setDisabledNotifications] = useState<string[]>([])
  const [libStats, setLibStats] = useState<{ bytes: number; warn: boolean } | null>(null)

  useEffect(() => { void api.libraryStats().then(setLibStats).catch(() => undefined) }, [])
  useEffect(() => {
    void api.getLaunchAtLogin().then(setAtLogin)
    void api.settingsGet('userTimeZone', '').then(setTz)
    void api.settingsGet('deliveryWindow', DEFAULT_DELIVERY_WINDOW)
      .then((w) => setWin(deliveryWindowOf(w as Partial<DeliveryWindowConfig>)))
    void api.settingsGet(MUTED, []).then((v) => setDisabledNotifications(Array.isArray(v) ? (v as string[]) : []))
  }, [])

  async function toggle(enabled: boolean) {
    setBusy(true)
    try {
      await api.setLaunchAtLogin(enabled)
      setAtLogin(await api.getLaunchAtLogin())
    } finally {
      setBusy(false)
    }
  }

  async function checkUpdates(): Promise<void> {
    setUpdateBusy(true)
    setUpdateResult('none')
    try {
      const r = await api.updaterCheck()
      setUpdateResult(r.available ? 'available' : r.error ? 'error' : 'current')
    } catch {
      setUpdateResult('error')
    } finally {
      setUpdateBusy(false)
    }
  }

  // RP3 (fase rilascio di prova): l'interruttore cambia il canale ORA, senza
  // riavvio — il main lo applica al updater e lo salva nel setting
  async function toggleBetaChannel(enabled: boolean): Promise<void> {
    setBetaChannel(enabled)
    try {
      await api.setUpdaterChannel(enabled ? 'beta' : 'stable')
    } catch {
      setBetaChannel(!enabled)
    }
  }

  const saveWindow = async (next: DeliveryWindowConfig): Promise<void> => {
    setWin(next)
    await api.settingsSet('deliveryWindow', next)
  }
  const toggleAgentNotification = async (agentId: string, off: boolean): Promise<void> => {
    setDisabledNotifications((all) => off ? all.filter((a) => a !== agentId) : [...all, agentId])
    await muteBot(agentId, !off)
  }

  return (
    <SettingsPage>
      {/* ---- Aspetto ---- */}
      <SettingsGroup label={<Trans>Aspetto</Trans>}>
        <SettingsRow
          title={<Trans>Tema</Trans>}
          control={
            <Segmented
              label={t`Tema`}
              value={theme}
              onChange={(v) => setTheme(v)}
              options={[
                { value: 'system', label: <Trans>Sistema</Trans> },
                { value: 'light', label: <Trans>Chiaro</Trans> },
                { value: 'dark', label: <Trans>Scuro</Trans> }
              ]}
            />
          }
        />
        {/* RV3 (fase beta.2): una select (le pillole vanno bene per 2–3 voci,
            le lingue cresceranno) — la STESSA della riga «Quando consegnare».
            Le voci dall'elenco unico SUPPORTED_UI_LANGUAGES, scritte col
            ENDONIMO: gli endonimi non si traducono */}
        <SettingsRow
          title={<Trans>Lingua</Trans>}
          control={
            <Select
              className={FIELD_ROW_CLS}
              aria-label={t`Lingua`}
              data-testid="ui-language-select"
              value={uiLanguage}
              onChange={(e) => setUiLanguage(e.target.value as UiLanguageSetting)}
            >
              <option value="system">{t`Lingua del Mac`}</option>
              {SUPPORTED_UI_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>{l.endonym}</option>
              ))}
            </Select>
          }
        />
      </SettingsGroup>

      {/* ---- All'avvio ---- */}
      <SettingsGroup label={<Trans>All’avvio</Trans>}>
        <SettingsRow
          title={<Trans>Avvia all’accesso</Trans>}
          description={<Trans>I bot restano attivi anche a finestra chiusa.</Trans>}
          control={<Toggle label={t`Avvia all’accesso`} checked={atLogin.enabled} disabled={busy} onChange={(v) => void toggle(v)} />}
        />
        {atLogin.requiresApproval && (
          <SettingsRow
            title={<Trans>Per attivarlo, macOS chiede il tuo via</Trans>}
            description={<Trans>Apri Elementi login e attiva Homun.</Trans>}
            control={
              <Button variant="secondary" size="sm" onClick={() => void api.openLoginItemsSettings()}>
                <Trans>Apri Elementi login</Trans>
              </Button>
            }
          />
        )}
        {/* RV1 (fase beta.2): data-testid per i test del render (niente DOM nel repo). Fase design: sta sulla
            riga — prima stava su un div intorno, e la riga era il primo figlio di quel div: niente filetto */}
        <SettingsRow
          testId="settings-update-row"
          title={<Trans>Versione e aggiornamenti</Trans>}
          description={appVersion || '—'}
          control={
            <Text as="span" tone="muted" shrink={false} className="flex flex-wrap items-center gap-3">
              {!canUpdate ? (
                <Trans>Questa build non riceve aggiornamenti</Trans>
              ) : updater.needsMove ? (
                // l'app va spostata in Applicazioni: il motivo e il bottone
                // che RIPROPONE lo spostamento (gli aggiornamenti sono spenti
                // per questa sessione, e «Controlla aggiornamenti» non può
                // funzionare: il main risponde comunque needsMove, mai silenzio)
                <>
                  <Text as="span" size="inherit" tone="waiting" shrink={false}><Trans>Per gli aggiornamenti sposta Homun in Applicazioni</Trans></Text>
                  <Button variant="secondary" size="sm" data-testid="move-to-applications" onClick={() => { void api.moveToApplications() }}>
                    <Trans>Sposta in Applicazioni</Trans>
                  </Button>
                </>
              ) : (
                <>
                  {updateResult === 'current' && <Text as="span" size="inherit" tone="ok" shrink={false}><Trans>Aggiornato</Trans></Text>}
                  {updateResult === 'available' && <span><Trans>Versione nuova disponibile</Trans></span>}
                  {updateResult === 'error' && <span><Trans>Controllo non riuscito. Controlla la connessione, poi riprova.</Trans></span>}
                  <Button variant="secondary" size="sm" disabled={updateBusy} aria-label={t`Controlla aggiornamenti`} onClick={() => void checkUpdates()}>
                    <Trans>Controlla</Trans>
                  </Button>
                </>
              )}
            </Text>
          }
        />
        {/* RP3 (fase rilascio di prova): il canale degli aggiornamenti, sotto
            «Controlla aggiornamenti» — le prerelease le vede solo chi le chiede */}
        <SettingsRow
          title={<Trans>Ricevi le versioni di prova</Trans>}
          description={<Trans>Escono prima del rilascio e possono avere difetti.</Trans>}
          control={<Toggle label={t`Ricevi le versioni di prova`} checked={betaChannel} onChange={(v) => void toggleBetaChannel(v)} />}
        />
        {guideState && (
          <SettingsRow
            title={<Trans>Guida iniziale</Trans>}
            description={<Trans>Si riprendono solo i passi saltati. Rifarla da capo non tocca bot né dati.</Trans>}
            control={
              <span className="flex shrink-0 items-center gap-2" data-testid="settings-guide-row">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={skippedSteps.length === 0}
                  title={skippedSteps.length === 0 ? t`Nessun passo saltato da riprendere` : undefined}
                  onClick={() => { void onboardingReopen(skippedSteps[0]!) }}
                >
                  <Trans>Riprendi</Trans>
                </Button>
                <Button variant="secondary" size="sm" onClick={() => { void onboardingReopen('restart') }}>
                  <Trans>Rifai da capo</Trans>
                </Button>
              </span>
            }
          />
        )}
      </SettingsGroup>

      {/* ---- Consegna ---- */}
      <SettingsGroup label={<Trans>Consegna</Trans>}>
        <SettingsRow
          title={<Trans>Fuso orario</Trans>}
          control={
            <Select
              className={cn(FIELD_ROW_CLS, 'w-36')}
              aria-label={t`Fuso orario`}
              value={tz === macZone ? '' : tz}
              onChange={(e) => { setTz(e.target.value); void api.settingsSet('userTimeZone', e.target.value) }}
            >
              <option value="">{macZone}</option>
              {zones(tz).map((z) => <option key={z} value={z}>{z}</option>)}
            </Select>
          }
        />
        <SettingsRow
          title={<Trans>Quando consegnare</Trans>}
          description={<Trans>I messaggi non urgenti delle routine aspettano questa finestra.</Trans>}
          control={
            <span className="flex shrink-0 items-center gap-2">
              <Select
                aria-label={t`Quando consegnare`}
                className={FIELD_ROW_CLS}
                value={win.mode}
                onChange={(e) => void saveWindow({ ...win, mode: e.target.value as DeliveryWindowConfig['mode'] })}
              >
                <option value="now">{t`Subito`}</option>
                <option value="morning">{t`Mattina`}</option>
                <option value="working">{t`Orario lavorativo`}</option>
              </Select>
              {win.mode === 'now' ? null : win.mode === 'morning' ? (
                <>
                  <Input className={ORA_CLS} value={win.morning.start} onChange={(e) => setWin({ ...win, morning: { ...win.morning, start: e.target.value } })} onBlur={() => void saveWindow(win)} />
                  <Text as="span" size="inherit" tone="muted" shrink={false}>–</Text>
                  <Input className={ORA_CLS} value={win.morning.end} onChange={(e) => setWin({ ...win, morning: { ...win.morning, end: e.target.value } })} onBlur={() => void saveWindow(win)} />
                </>
              ) : (
                <>
                  <Text as="span" size="small" tone="muted" shrink={false}>{t`lun–ven`}</Text>
                  <Input className={ORA_CLS} value={win.working.start} onChange={(e) => setWin({ ...win, working: { ...win.working, start: e.target.value } })} onBlur={() => void saveWindow(win)} />
                  <Text as="span" size="inherit" tone="muted" shrink={false}>–</Text>
                  <Input className={ORA_CLS} value={win.working.end} onChange={(e) => setWin({ ...win, working: { ...win.working, end: e.target.value } })} onBlur={() => void saveWindow(win)} />
                </>
              )}
            </span>
          }
        />
      </SettingsGroup>

      {/* ---- Notifiche ---- */}
      <SettingsGroup label={<Trans>Notifiche</Trans>}>
        {agents.map((a) => {
          const off = disabledNotifications.includes(a.id)
          return (
            <SettingsRow
              key={a.id}
              title={<span className="inline-flex max-w-full items-center gap-2"><Portrait agent={a} size={18} /><span className="min-w-0 truncate">{a.name}</span></span>}
              description={off ? t`Disattivate` : t`Quando finisce o ti aspetta`}
              control={<Toggle label={a.name} checked={!off} onChange={(v) => void toggleAgentNotification(a.id, !v)} />}
            />
          )
        })}
        {agents.length === 0 && <Text tone="muted" className="py-row-pad"><Trans>Nessun bot.</Trans></Text>}
      </SettingsGroup>

      {/* fase 14 (punto 1): l'avviso della Libreria resta, in fondo */}
      {libStats?.warn && (
        <p className="rounded-surface bg-destructive/10 px-4 py-3 text-small text-destructive">
          <Trans>Libreria: {(libStats.bytes / 1024 / 1024 / 1024).toFixed(1)} GB — oltre i 2 GB consigliati. Valuta cosa cancellare dalla vista Libreria (nessun blocco automatico).</Trans>
        </p>
      )}

      <WebSearchSection />
    </SettingsPage>
  )
}

/** Your data, the computer of the bots, the space they take, and the few things almost nobody changes. */
function DataTab() {
  const { t } = useLingui()
  const debugSteps = useStore((s) => s.debugSteps)
  const setDebugSteps = useStore((s) => s.setDebugSteps)
  return (
    <SettingsPage>
      <OfficeCopy />
      <PersonalTransfer />
      <EngineSection />
      <DiskSpaceSection />
      <SettingsGroup label={<Trans>Avanzate</Trans>}>
        <SettingsRow
          title={<Trans>Mostra i passaggi in chat</Trans>}
          description={<Trans>Ogni azione del bot compare come riga nella conversazione.</Trans>}
          control={<Toggle label={t`Mostra i passaggi in chat`} checked={debugSteps} onChange={setDebugSteps} />}
        />
        <SettingsRow
          title={<Trans>Uno sguardo al rientro</Trans>}
          description={<Trans>Dopo queste ore di assenza, il bot guarda cosa è cambiato.</Trans>}
          control={<AwaySelect setting="minAwayHours" usual={12} choices={[8, 12, 24]} label={t`Uno sguardo al rientro`} name={(n) => plural(n, { one: '# ora', other: '# ore' })} />}
        />
        <SettingsRow
          title={<Trans>Pausa delle routine</Trans>}
          description={<Trans>Dopo questi giorni di assenza, le routine si fermano.</Trans>}
          control={<AwaySelect setting="awayPauseDays" usual={7} choices={[7, 14, 30]} label={t`Pausa delle routine`} name={(n) => plural(n, { one: '# giorno', other: '# giorni' })} />}
        />
      </SettingsGroup>
    </SettingsPage>
  )
}

/** I5.6 (da I2.5): la sezione «Ricerca web» — l'interruttore dei servizi senza
 *  chiave (You.com, Exa, Tavily), la nota sulla privacy e lo stato per provider. */
function WebSearchSection() {
  const { t } = useLingui()
  const [keyless, setKeyless] = useState<boolean | null>(null)
  const [status, setStatus] = useState<WebSearchStatusRpc | null>(null)

  const refresh = () => {
    void api.settingsGet<boolean>('webSearch.keyless', true).then(setKeyless).catch(() => setKeyless(null))
    void api.webSearchStatus().then(setStatus).catch(() => setStatus(null))
  }
  useEffect(refresh, [])

  const toggle = async (v: boolean): Promise<void> => {
    setKeyless(v)
    await api.settingsSet('webSearch.keyless', v)
    refresh()
  }

  const stateOf = (p: WebSearchProviderStatusRpc): { text: string; cls: string } => {
    if (p.cooldownUntil) {
      return {
        text: t`in raffreddamento fino a ${formatTime(p.cooldownUntil)}`,
        cls: 'text-destructive'
      }
    }
    if (p.lastError) {
      return { text: t`ultimo errore: ${p.lastError.kind}${p.lastError.status !== undefined ? t` (HTTP ${p.lastError.status})` : ''}`, cls: 'text-muted-foreground' }
    }
    return { text: t`disponibile`, cls: 'text-chart-2' }
  }

  return (
    <SettingsGroup label={<Trans>Ricerca web</Trans>}>
      <SettingsRow
        title={<Trans>Servizi di ricerca gratuiti</Trans>}
        description={
          <Trans>
            I bot li usano quando non c’è un servizio con chiave. Ricevono le ricerche, secondo i loro termini d’uso:{' '}
            <a className="text-primary hover:underline" href="https://you.com/acceptable-use-policy-may-2026" target="_blank" rel="noreferrer">You.com</a>
            {' · '}<a className="text-primary hover:underline" href="https://exa.ai/terms" target="_blank" rel="noreferrer">Exa</a>
            {' · '}<a className="text-primary hover:underline" href="https://docs.tavily.com/documentation/keyless" target="_blank" rel="noreferrer">Tavily</a>
          </Trans>
        }
        control={<Toggle label={t`Servizi di ricerca gratuiti`} checked={keyless ?? true} disabled={keyless === null} onChange={(v) => void toggle(v)} />}
      />
      {(status?.providers ?? []).length > 0 && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 py-3">
          {(status?.providers ?? []).map((p) => (
            <span key={p.name} className={`text-small ${stateOf(p).cls}`}>
              {p.label}: {stateOf(p).text}
            </span>
          ))}
        </div>
      )}
    </SettingsGroup>
  )
}

// ---- fase 18b (H6.2) → I5.7: Uso e costi — i quattro numeri in riquadri
// separati, col costo in evidenza; le viste restano ----
//
// Fase design (DS4): il periodo e la vista sono segmenti (Segmented),
// i numeri sono text-title (i numeri grandi di DS1) e la tabella è LA tabella
// unica (DataTable): intestazioni text-caption grigie in tono normale (prima
// in maiuscoletto), i numeri allineati a destra (align="right"), le celle che
// non sono cifre sono secondarie (Cell secondary), filetti fra le righe — e se
// la finestra è stretta scorre DENTRO la tabella, mai la pagina.

/** Le finestre del periodo, calcolate in ora LOCALE nel renderer. */
type UsagePeriod = 'today' | '7d' | '30d' | 'month'

const PERIOD_LABELS: Record<UsagePeriod, MessageDescriptor> = {
  today: msg`Oggi`,
  '7d': msg`7 giorni`,
  '30d': msg`30 giorni`,
  month: msg`Questo mese`
}
const COST_LABELS: Record<UsagePeriod, MessageDescriptor> = {
  today: msg`Costo di oggi`,
  '7d': msg`Costo degli ultimi 7 giorni`,
  '30d': msg`Costo degli ultimi 30 giorni`,
  month: msg`Costo di questo mese`
}

/** L'inizio locale del periodo (ms epoch). */
function periodStart(p: UsagePeriod): number {
  const now = new Date()
  if (p === 'today') return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  if (p === 'month') return new Date(now.getFullYear(), now.getMonth(), 1).getTime()
  return now.getTime() - (p === '7d' ? 7 : 30) * 24 * 60 * 60 * 1000
}

/** Where a request comes from: the `source` of model_usage. The turns of a chat, a routine and a mission share one. */
const SOURCE_LABELS: Record<string, MessageDescriptor> = {
  turn: msg`Chat e routine`,
  group: msg`Squadre`,
  subagent: msg`Aiutanti`,
  wake: msg`Chiusura di un lavoro`,
  review: msg`Controllo dei permessi`,
  compaction: msg`Riassunto delle chat lunghe`,
  'quick-ask': msg`Domande veloci`,
  'routine-suggest': msg`Suggerimenti di routine`,
  'team-attachment': msg`Allegati delle squadre`,
  'mission-plan': msg`Piano di una missione`,
  'mission-delegate': msg`Incarichi di una missione`,
  'mission-quality': msg`Verifica di una missione`
}

type UsageView = 'model' | 'agent' | 'source'

/** What the page shows. It keeps its own period and view, so while another one loads the old numbers keep their name. */
interface UsageData {
  period: UsagePeriod
  view: UsageView
  rows: ModelUsageRow[]
  modelRows: ModelUsageRow[]
  works: UsageWorkCount
  prices: ModelPriceMap
}

/** The data of the tests, that render without effects. */
type UsageInitial = Partial<UsageData> & { editing?: string; failed?: boolean }

/** A row and its place: a model may be there twice. */
type UsageLine = { row: ModelUsageRow; index: number }

/** What was spent, on which model, by whom; and the prices the person writes for the models that have none. */
function UsageTab({ initial }: { initial?: UsageInitial }) {
  const { t, i18n } = useLingui()
  const providers = useStore((s) => s.providers)
  const [period, setPeriod] = useState<UsagePeriod>(initial?.period ?? '7d')
  const [view, setView] = useState<UsageView>(initial?.view ?? 'model')
  const [data, setData] = useState<UsageData | null>(initial?.rows ? { period, view, rows: initial.rows, modelRows: initial.modelRows ?? initial.rows, works: initial.works ?? { works: 0, callsOutside: 0 }, prices: initial.prices ?? {} } : null)
  const [failed, setFailed] = useState(initial?.failed ?? false)
  const [round, setRound] = useState(0)
  const refresh = (): void => setRound((n) => n + 1)

  useEffect(() => {
    let live = true
    const from = periodStart(period)
    setFailed(false)
    const byModel = api.usageSummary(from, undefined, 'model')
    Promise.all([
      view === 'model' ? byModel : api.usageSummary(from, undefined, view),
      byModel,
      api.usageWorkCount(from),
      api.settingsGet<ModelPriceMap>('providers.modelPrices', {})
    ]).then(([rows, modelRows, works, prices]) => {
      if (live) setData({ period, view, rows, modelRows, works, prices })
    }, () => {
      if (live) { setData(null); setFailed(true) }
    })
    return () => { live = false }
  }, [period, view, round])

  const locale = i18n.locale
  // «openai-compatible» counts as local by its kind, but its address may be a paid service: only the address says
  const local = (r: ModelUsageRow): boolean => {
    if (!isLocalModel(r.providerKind, r.model)) return false
    const source = providers.find((p) => p.id === r.providerId)
    return source ? isLocalProvider(source) : r.providerKind !== 'openai-compatible' && r.providerKind !== 'custom'
  }
  const free = (r: ModelUsageRow): boolean => r.costUsd === null && local(r)
  // a local model has no price because it costs nothing: only the others make the total a minimum
  const unknown = !!data?.modelRows.some((r) => !free(r) && (r.costUsd === null || r.costPartial))
  const total = (data?.modelRows ?? []).reduce((sum, r) => sum + (r.costUsd ?? 0), 0)
  const calls = (data?.modelRows ?? []).reduce((sum, r) => sum + r.calls, 0)

  const sourceName = (r: ModelUsageRow): string => providers.find((p) => p.id === r.providerId)?.name ?? r.providerKind
  /** The model alone when that is enough; its source before it when it is local, or when two sources have the same model. */
  const modelName = (r: ModelUsageRow): string => {
    const source = sourceName(r)
    const twice = (data?.modelRows ?? []).some((x) => x.model === r.model && x.providerId !== r.providerId)
    return twice || local(r) ? `${source}, ${r.model}` : r.model
  }
  const costOf = (r: ModelUsageRow): string => {
    // the row of a bot or of an origin mixes models: it is free only when no price is missing anywhere
    if (r.costUsd === null) return (data?.view === 'model' ? free(r) : !unknown) ? t`gratis` : '—'
    return (r.costPartial && unknown ? '≥ ' : '') + fmtCost(r.costUsd, locale)
  }
  const read = (r: ModelUsageRow): number => r.input + r.cacheRead + r.cacheWrite
  const number = (n: number, title?: string): ReactNode => <span title={title ?? n.toLocaleString(locale)}>{fmtAmount(n, locale)}</span>
  const columns: ReadonlyArray<DataTableColumn<UsageLine>> = [
    {
      id: 'name',
      grow: true,
      header: data?.view === 'agent' ? <Trans>Bot</Trans> : data?.view === 'source' ? <Trans>Origine</Trans> : <Trans>Modello</Trans>,
      cell: ({ row }) => data?.view === 'agent'
        ? <Cell>{row.agentName ?? t`Sistema`}</Cell>
        : data?.view === 'source'
          ? <Cell>{SOURCE_LABELS[row.source] ? i18n.t(SOURCE_LABELS[row.source]!) : row.source}</Cell>
          : <Cell>{modelName(row)}</Cell>
    },
    // 422 and the 160 of the name: the table is whole in the smallest window too
    { id: 'calls', header: <Trans>Richieste</Trans>, align: 'right', width: 88, cell: ({ row }) => <Cell>{row.calls.toLocaleString(locale)}</Cell> },
    {
      id: 'read', header: <Trans>Testo letto</Trans>, align: 'right', width: 112,
      cell: ({ row }) => {
        const all = read(row).toLocaleString(locale)
        const again = (row.cacheRead + row.cacheWrite).toLocaleString(locale)
        return <Cell>{number(read(row), row.cacheRead + row.cacheWrite > 0 ? t`${all} token, di cui ${again} dalla cache` : undefined)}</Cell>
      }
    },
    { id: 'written', header: <Trans>Testo scritto</Trans>, align: 'right', width: 126, cell: ({ row }) => <Cell>{number(row.output)}</Cell> },
    { id: 'cost', header: <Trans>Costo</Trans>, align: 'right', width: 96, cell: ({ row }) => <Cell>{costOf(row)}</Cell> }
  ]

  return (
    <SettingsPage>
      <div>
        <Segmented<UsagePeriod>
          label={t`Periodo`}
          value={period}
          onChange={setPeriod}
          options={(Object.keys(PERIOD_LABELS) as UsagePeriod[]).map((p) => ({ value: p, label: i18n.t(PERIOD_LABELS[p]!) }))}
        />
      </div>

      {failed && (
        <div className="flex flex-wrap items-center gap-row-gap">
          <Text as="span" size="small" tone="destructive" role="alert"><Trans>Non riesco a leggere l’uso dei modelli.</Trans></Text>
          <Button variant="secondary" size="sm" onClick={refresh}><Trans>Riprova</Trans></Button>
        </div>
      )}
      {!data && !failed && <Text size="small" tone="muted"><Trans>Caricamento…</Trans></Text>}
      {data && (
        <>
          <dl className="flex flex-wrap items-end gap-10" data-testid="usage-total">
            <UsageNumber main name={i18n.t(COST_LABELS[data.period])} value={(unknown ? '≥ ' : '') + fmtCost(total, locale)} />
            <UsageNumber name={<Trans>Lavori</Trans>} value={data.works.works.toLocaleString(locale)}
              title={data.works.callsOutside > 0 ? t`Richieste ai modelli fuori da un lavoro: ${data.works.callsOutside.toLocaleString(locale)}` : undefined} />
            <UsageNumber name={<Trans>Richieste ai modelli</Trans>} value={calls.toLocaleString(locale)} />
          </dl>

          <section className="flex flex-col gap-nav-inset">
            <div>
              <Segmented<UsageView>
                label={t`Dividi`}
                value={view}
                onChange={setView}
                options={[
                  { value: 'model', label: t`Per modello` },
                  { value: 'agent', label: t`Per bot` },
                  { value: 'source', label: t`Per origine` }
                ]}
              />
            </div>
            {data.rows.length === 0
              ? <Text size="small" tone="muted"><Trans>Nessuna richiesta nel periodo.</Trans></Text>
              : (
                <>
                  <DataTable columns={columns} rows={data.rows.map((row, index) => ({ row, index }))} rowKey={({ row, index }) => `${row.providerId}|${row.model}|${row.agentId}|${row.source}|${index}`} />
                  <Text size="small" tone="muted"><Trans>Se un modello non ha un prezzo noto, il costo mostrato è il minimo.</Trans></Text>
                </>
              )}
          </section>

          <PriceSettings data={data} local={local} nameOf={sourceName} editing={initial?.editing} onSaved={refresh} />
        </>
      )}
    </SettingsPage>
  )
}

/** A number of the period with its name above it; the cost is the large one. */
function UsageNumber({ name, value, main, title }: { name: ReactNode; value: string; main?: boolean; title?: string }) {
  return (
    <div title={title}>
      <dt className="text-small text-muted-foreground">{name}</dt>
      <dd className={main ? 'text-figure font-semibold' : 'text-title'}>{value}</dd>
    </div>
  )
}

/** The prices the person wrote, and the models that need one (priceEditorRows picks them). */
function PriceSettings({ data, local, nameOf, editing, onSaved }: { data: UsageData; local(r: ModelUsageRow): boolean; nameOf(r: ModelUsageRow): string; editing?: string; onSaved(): void }) {
  const { i18n } = useLingui()
  const [open, setOpen] = useState<string | null>(editing ?? null)
  const [lost, setLost] = useState(false)
  const target = priceEditorRows(data.modelRows, data.prices, local)
  if (target.length === 0) return null
  return (
    <SettingsGroup label={<Trans>Prezzi personalizzati</Trans>} footer={<Trans>Valgono da qui in avanti, lo storico non cambia.</Trans>}>
      {lost && <SettingsNote tone="destructive"><span role="alert"><Trans>Non riesco a salvare il prezzo. Riprova.</Trans></span></SettingsNote>}
      {target.map((r) => {
        const key = `${r.providerId}|${r.model}`
        const price = data.prices[r.providerId]?.[r.model]
        const name = `${nameOf(r as ModelUsageRow)}, ${r.model}`
        const input = fmtPrice(price?.input ?? 0, i18n.locale)
        const output = fmtPrice(price?.output ?? 0, i18n.locale)
        if (open === key) {
          return <PriceForm key={key} providerId={r.providerId} model={r.model} name={name} price={price} onClose={() => setOpen(null)} onSaved={() => { setLost(false); onSaved() }} onLost={() => setLost(true)} />
        }
        return (
          <SettingsRow
            key={key}
            testId="price-row"
            title={name}
            description={price ? <Trans>Entrata {input}, uscita {output} per milione di token</Trans> : <Trans>Senza un prezzo il suo costo non entra nel totale.</Trans>}
            control={<Button variant="secondary" size="sm" onClick={() => setOpen(key)}>{price ? <Trans>Modifica</Trans> : <Trans>Aggiungi prezzo</Trans>}</Button>}
          />
        )
      })}
    </SettingsGroup>
  )
}

/** The two prices of a model, in the place of its row. */
function PriceForm({ providerId, model, name, price, onClose, onSaved, onLost }: {
  providerId: string
  model: string
  name: string
  price?: ModelPrice
  onClose(): void
  onSaved(): void
  onLost(): void
}) {
  const { t } = useLingui()
  const gone = useGone()
  const [input, setInput] = useState(price ? String(price.input) : '')
  const [output, setOutput] = useState(price ? String(price.output) : '')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const write = async (next: { input: number; output: number } | null): Promise<void> => {
    setBusy(true)
    setError(null)
    await sendForm(gone, () => changeSetting<ModelPriceMap>('providers.modelPrices', {}, (all) => withPrice(all, providerId, model, next)), {
      close: onClose, saved: onSaved, lost: onLost,
      failed: () => { setError(t`Non riesco a salvare il prezzo. Riprova.`); setBusy(false) }
    })
  }
  const save = (): void => {
    const next = { input: readPrice(input), output: readPrice(output) }
    if (next.input === null || next.output === null) setError(t`Scrivi i due prezzi in dollari, per esempio 0,50.`)
    else void write({ input: next.input, output: next.output })
  }

  return (
    <div className="flex flex-col gap-row-gap py-row-pad" data-testid="price-form">
      <p className="wrap-break-word text-chat">{name}</p>
      <div className="grid grid-cols-2 gap-row-gap">
        <Field label={<Trans>Entrata, dollari per milione di token</Trans>} htmlFor="price-input">
          <Input id="price-input" autoFocus inputMode="decimal" value={input} onChange={(e) => setInput(e.target.value)} />
        </Field>
        <Field label={<Trans>Uscita, dollari per milione di token</Trans>} htmlFor="price-output">
          <Input id="price-output" inputMode="decimal" value={output} onChange={(e) => setOutput(e.target.value)} />
        </Field>
      </div>
      {error && <Text size="small" tone="destructive" role="alert">{error}</Text>}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={busy} data-testid="price-save" onClick={save}><Trans>Salva</Trans></Button>
        <Button variant="ghost" size="sm" disabled={busy} onClick={onClose}><Trans>Annulla</Trans></Button>
        {price && <Button variant="ghost" size="sm" className="ml-auto text-destructive hover:text-destructive" disabled={busy} data-testid="price-remove" onClick={() => void write(null)}><Trans>Togli il prezzo</Trans></Button>}
      </div>
    </div>
  )
}

// ---- fase 6: tab Routine (stile I5: titolo e gruppi, niente funzioni nuove) ----

type TriggerKind = 'schedule' | 'email' | 'calendar_event' | 'webhook' | 'connector_poll' | 'presence_return' | 'folder_watch'

function kindOf(t: RoutineTrigger | null | undefined, legacySchedule?: string): TriggerKind {
  if (!t) return 'schedule'
  if (t.type === 'schedule') return 'schedule'
  if (t.type === 'connector_poll') return t.preset ?? 'connector_poll'
  return t.type
}

type PollDraft = import('../../../shared/types/routines').PollDraft
type RoutineModel = { providerId?: string | null; model?: string | null; thinking?: ThinkingSetting | null }
type Owner = { id: string; name: string }

/** What the card on top is for: a routine still to write, one written in chat, or one to change. */
type RoutineForm = { draft?: { agentId: string; value: PollDraft }; routine?: RoutineInfo }

/** The starting data of «Routine» (the tests run no effect). */
export interface RoutinesTabInitial {
  rows?: RoutineInfo[]
  now?: number
  view?: 'list' | 'calendar'
  form?: RoutineForm
  details?: number
  drafts?: Record<string, PollDraft>
  suggesting?: RoutineSuggestion[]
}

const errorText = (e: unknown): string => e instanceof Error ? e.message : String(e)

function RoutinesTab({ initial }: { initial?: RoutinesTabInitial }) {
  const { t } = useLingui()
  const agents = useStore(s => s.agents)
  const owners = useMemo<Owner[]>(() => {
    const bots = agents.filter(a => !a.parentId && !a.archivedAt && !a.deletedAt)
    return bots.map(a => {
      const peers = bots.filter(b => b.name === a.name)
      return { id: a.id, name: a.name + (peers.length > 1 ? ' (' + (peers.indexOf(a) + 1) + ')' : '') }
    })
  }, [agents])
  // the bot whose chat is open, when it is one of them; else the main one
  const [usual] = useState<string>(() => {
    const s = useStore.getState()
    const ids = [s.openGroupId === null ? s.activeId : null, s.mainAgentId]
    return owners.find(o => o.id === ids[0])?.id ?? owners.find(o => o.id === ids[1])?.id ?? owners.at(0)?.id ?? ''
  })
  const [form, setForm] = useState<RoutineForm | null>(initial?.form ?? null)
  const [suggesting, setSuggesting] = useState(!!initial?.suggesting)
  const [view, setView] = useState<'list' | 'calendar'>(initial?.view ?? 'list')
  const [details, setDetails] = useState<number | null>(initial?.details ?? null)
  const [now, setNow] = useState(() => initial?.now ?? Date.now())
  const [week, setWeek] = useState(0)
  const revision = useRef(0)
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const connectors = useStore((s) => s.connectors)
  const select = useStore((s) => s.select)
  const setSettingsOpen = useStore((s) => s.setSettingsOpen)
  const openBotTab = useStore((s) => s.openBotTab)
  const [rows, setRows] = useState<RoutineInfo[] | null>(initial?.rows ?? null)
  const [loadError, setLoadError] = useState('')
  const [err, setErr] = useState('')
  const [drafts, setDrafts] = useState<Record<string, PollDraft>>(initial?.drafts ?? {})
  const [manualServers, setManualServers] = useState<McpServerInfo[]>([])
  const mine = useMemo(() => (rows ?? []).filter(r => owners.some(o => o.id === r.agent_id)), [rows, owners])
  const nameOf = (id: string): string => owners.find(o => o.id === id)?.name ?? ''

  const refresh = async () => {
    const request = ++revision.current
    try {
      const data = await api.listRoutines()
      if (request !== revision.current) return
      setNow(Date.now())
      setRows(data)
      setLoadError('')
    } catch (e) {
      if (request === revision.current) setLoadError(errorText(e))
    }
  }
  useEffect(() => {
    void refresh()
    const timer = setInterval(refresh, 60_000)
    return () => { clearInterval(timer); revision.current++ }
  }, [])
  useEffect(() => {
    api.mcpList()
      .then((all) => setManualServers(all.filter((s) => s.enabled && !s.catalogId)))
      .catch(() => undefined)
  }, [])
  // a routine prepared in chat waits here, whichever bot wrote it
  const ids = owners.map(o => o.id).join('\n')
  useEffect(() => {
    let current = true
    void Promise.all(ids.split('\n').filter(Boolean).map(async (id) =>
      [id, await api.settingsGet<PollDraft | null>('routine.draft.' + id, null).catch(() => null)] as const))
      .then(all => { if (current) setDrafts(Object.fromEntries(all.filter((x): x is [string, PollDraft] => !!x[1]))) })
    return () => { current = false }
  }, [ids])

  /** An action on the list: what goes wrong is said, and the list is read again either way. */
  const act = async (work: () => Promise<unknown>): Promise<void> => {
    setErr('')
    try { await work() } catch (e) { setErr(errorText(e)) }
    await refresh()
  }
  const discard = async (agentId: string): Promise<void> => {
    await api.settingsSet('routine.draft.' + agentId, null)
    setDrafts(({ [agentId]: _gone, ...rest }) => rest)
  }
  const open = (next: RoutineForm): void => { setSuggesting(false); setForm(next) }
  // «Modifica» on a card in chat asks for one routine: its form opens as soon as the list is read
  const asked = useStore(s => s.routineToEdit)
  useEffect(() => {
    if (asked === null || rows === null) return
    const routine = rows.find(r => r.id === asked)
    if (routine) open({ routine })
    useStore.setState({ routineToEdit: null })
  }, [asked, rows])
  const show = (id: number): void => { setView('list'); setDetails(id) }

  return (
    <SettingsPage>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented label={t`Routine`} value={view} onChange={(v: 'list' | 'calendar') => { setView(v); setWeek(0) }}
          options={[{ value: 'list', label: t`Elenco` }, { value: 'calendar', label: t`Calendario`, testId: 'routine-calendar' }]} />
        <span className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" aria-expanded={suggesting} disabled={!owners.length || !!form} onClick={() => setSuggesting(!suggesting)}><Trans>Suggerisci dalle chat</Trans></Button>
          <Button onClick={() => { if (form) document.getElementById('routine-title')?.focus(); else open({}) }}><Trans>Nuova routine</Trans></Button>
        </span>
      </div>
      {form && <TriggerEditor
        key={form.routine?.id ?? form.draft?.agentId ?? 'new'}
        owners={owners}
        agentId={form.routine?.agent_id ?? form.draft?.agentId ?? usual}
        routine={form.routine}
        draft={form.draft?.value ?? null}
        connectors={connectors}
        manualServers={manualServers}
        onCancel={() => setForm(null)}
        onSaved={async (id, open) => {
          if (open) { setForm(null); show(id) }
          if (form.draft) await discard(form.draft.agentId).catch(() => undefined)
          await refresh()
        }}
        onLost={setErr}
      />}
      {suggesting && <RoutineSuggestions owners={owners} usual={usual} initial={initial?.suggesting} onClose={() => setSuggesting(false)} onAdded={refresh} />}
      {loadError && <div role="alert" className="flex flex-wrap items-center gap-2">
        <Text tone="destructive">{loadError}</Text>
        <Button variant="ghost" size="sm" onClick={() => void refresh()}><Trans>Riprova</Trans></Button>
      </div>}
      {err && <Text role="alert" size="small" tone="destructive" shrink={false}>{err}</Text>}
      {Object.keys(drafts).length > 0 && <SettingsGroup label={<Trans>Preparate in chat</Trans>}>
        {Object.entries(drafts).filter(([id]) => id !== form?.draft?.agentId).map(([id, value]) => (
          <SettingsRow key={id} title={value.title} description={<Trans>{nameOf(id)}, da controllare prima di farla partire</Trans>} control={<>
            <Button variant="secondary" size="sm" disabled={!!form} onClick={() => open({ draft: { agentId: id, value } })}><Trans>Controlla</Trans></Button>
            <Button variant="destructive" size="sm" onClick={() => void act(() => discard(id))}><Trans>Scarta</Trans></Button>
          </>} />
        ))}
      </SettingsGroup>}
      {!rows && !loadError && <Text role="status" size="small" tone="muted"><Trans>caricamento…</Trans></Text>}
      {rows && view === 'list' && (mine.length === 0 ? <Text tone="muted"><Trans>Nessuna routine.</Trans></Text> : <SettingsGroup>
        {agenda(mine, now, null).map(({ routine: r }) => <RoutineRow key={r.id} routine={r} owner={nameOf(r.agent_id)}
          open={details === r.id}
          onToggle={() => setDetails(details === r.id ? null : r.id)}
          // resuming from here is the person's own choice: no approval card
          onEnabled={(on) => void act(() => api.updateRoutine(r.id, { enabled: on ? 1 : 0 }))}
          onEdit={() => open({ routine: r })}
          onDelete={() => void act(async () => { await api.deleteRoutine(r.id); if (form?.routine?.id === r.id) setForm(null) })}
          onOpenBot={() => { void select(r.agent_id); openBotTab('routines'); setSettingsOpen(false) }}
        />)}
      </SettingsGroup>)}
      {rows && view === 'calendar' && <RoutineCalendar rows={mine} now={now} week={week} onOpen={show} />}
      <div className="flex min-h-control items-center justify-between gap-2">
        <Text size="small" tone="muted"><Trans>Orari di {zone}.</Trans></Text>
        {view === 'calendar' && <span className="flex items-center gap-1">
          <Button icon variant="ghost" size="sm" disabled={week === 0} aria-label={t`Settimana precedente`} onClick={() => setWeek(week - 1)}><Icon icon={ChevronLeft} /></Button>
          <Button icon variant="ghost" size="sm" aria-label={t`Settimana successiva`} onClick={() => setWeek(week + 1)}><Icon icon={ChevronRight} /></Button>
        </span>}
      </div>
      <RoutineConsents />
    </SettingsPage>
  )
}

/** The argument that carries the search of a mail tool, from the names it takes. */
const queryArgOf = (names: string[]): string | null =>
  chooseQueryArgName({ name: '', description: '', inputProperties: Object.fromEntries(names.map((n) => [n, {}])) })

/** A mail routine that starts for every message. An argument with words in it may be a filter written by hand: of that nothing is said. */
export function startsForEveryMail(trigger: RoutineTrigger | null | undefined): boolean {
  return trigger?.type === 'connector_poll' && trigger.preset === 'email' && !trigger.onlyWhen &&
    Object.values(trigger.args ?? {}).every((v) => v === null || typeof v === 'number' || typeof v === 'boolean' || (typeof v === 'string' && !v.trim()))
}

/** One routine: whose it is and when it starts, on or off, and the rest behind the three dots. What needs a look is always in view. */
function RoutineRow({ routine: r, owner, open, onToggle, onEnabled, onEdit, onDelete, onOpenBot }: {
  routine: RoutineInfo
  owner: string
  open: boolean
  onToggle(): void
  onEnabled(on: boolean): void
  onEdit(): void
  onDelete(): void
  onOpenBot(): void
}) {
  const { t } = useLingui()
  const everyMail = startsForEveryMail(r.trigger)
  const when = describeTrigger(r.trigger ?? null, r.schedule, uiLang())
  const state = r.waitingForBot ? t`In attesa del bot` : r.enabled ? '' : r.paused_for_away ? t`In pausa per assenza` : t`In pausa`
  const wrong = r.priceIssues ? t`Ultima lettura con dati mancanti, discordanti o oltre il limite. Verifica il listino.`
    : !r.pollFailures ? ''
    : r.trigger?.type === 'folder_watch' ? t`Controllo non riuscito. Verifica la cartella e i permessi del bot.`
    : r.pollFailures >= 5 ? t`5 chiamate fallite. Controlla il connettore prima di riattivare la routine.`
    : t`L’ultimo controllo non è riuscito.`
  const hook = r.trigger?.type === 'webhook' ? r.trigger : null
  const watch = r.trigger?.type === 'connector_poll' ? r.trigger : null
  const only = (hook ?? watch)?.onlyWhen
  const moment = (at: number): string => `${formatDate(at, { weekday: 'long', day: 'numeric', month: 'long' })}, ${formatTime(at)}`
  const facts: Array<[string, string]> = [
    ...(r.next_run && r.enabled && !r.waitingForBot ? [[isCheck(r) ? t`Prossimo controllo` : t`Prossimo avvio`, moment(r.next_run)] as [string, string]] : []),
    ...(r.lastSuccess != null ? [[t`Ultima riuscita`, moment(r.lastSuccess)] as [string, string]] : []),
    ...(r.timezone ? [[t`Fuso orario`, r.timezone] as [string, string]] : []),
    ...(only ? [[t`Filtro`, `${only.field} = ${only.equals}`] as [string, string]] : []),
    ...(watch?.priceWatch ? [[t`Paese`, (watch.priceWatch.country || t`Tutti i paesi`) + (watch.priceWatch.urgentOnly ? t` · Solo urgenti` : '')] as [string, string]] : []),
    ...(r.webhook_url ? [[t`Indirizzo`, r.webhook_url] as [string, string]] : [])
  ]
  return (
    <div data-testid="routine-row">
      <SettingsRow
        title={r.title}
        description={<>
          {everyMail ? <Trans>{owner}. Parte per ogni e-mail nuova, senza filtro</Trans> : <>{owner}, {when}</>}{state && `. ${state}`}
          {wrong && <Text as="span" size="small" tone="destructive" shrink={false} className="block">{wrong}</Text>}
        </>}
        control={<>
          {everyMail && <Button variant="secondary" size="sm" aria-label={t`Modifica ${r.title}`} onClick={onEdit}><Trans>Modifica</Trans></Button>}
          <Switch label={r.title} checked={!!r.enabled} onChange={onEnabled} />
          <DropdownMenu>
            <DropdownMenuTrigger className={buttonVariants({ variant: 'ghost', size: 'sm', icon: true })} aria-label={t`Altre azioni su ${r.title}`}>
              <Icon icon={Ellipsis} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={onEdit}><Trans>Modifica</Trans></DropdownMenuItem>
              <DropdownMenuItem onClick={onToggle}>{open ? <Trans>Nascondi i dettagli</Trans> : <Trans>Dettagli</Trans>}</DropdownMenuItem>
              <DropdownMenuItem onClick={onOpenBot}><Trans>Apri nel bot</Trans></DropdownMenuItem>
              {hook && r.webhook_url && <DropdownMenuItem onClick={() => void navigator.clipboard?.writeText(hook.githubSigned
                ? hook.token
                : `curl -X POST ${r.webhook_url} -H "Authorization: Bearer ${hook.token}" -d '{"test":1}'`)}>
                {hook.githubSigned ? <Trans>Copia token locale</Trans> : <Trans>Copia il comando curl</Trans>}
              </DropdownMenuItem>}
              <DropdownMenuItem variant="destructive" onClick={onDelete}><Trans>Elimina</Trans></DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </>}
      />
      {open && facts.length > 0 && <Text as="div" size="small" tone="muted" shrink={false} className="flex flex-col gap-1 pb-row-pad" testId="routine-details">
        {facts.map(([name, value]) => <span key={name} className="wrap-anywhere">{name}: {value}</span>)}
      </Text>}
    </div>
  )
}

/** Seven days, each with what starts in it. Saturday and Sunday appear only when they have something. */
function RoutineCalendar({ rows, now, week, onOpen }: { rows: RoutineInfo[]; now: number; week: number; onOpen(id: number): void }) {
  const { t } = useLingui()
  const days = Array.from({ length: 7 }, (_, i) => dayStart(now, week * 7 + i)).map((day) => {
    const starts = new Map<number, { routine: RoutineInfo; at: number; times: number; more: boolean }>()
    for (const { routine, at, more } of agenda(rows, now, day)) {
      if (at === null) continue
      const known = starts.get(routine.id)
      starts.set(routine.id, { routine, at: known?.at ?? at, times: (known?.times ?? 0) + 1, more: !!more || !!known?.more })
    }
    return { day, starts: [...starts.values()] }
  }).filter(({ day, starts }) => starts.length > 0 || ![0, 6].includes(new Date(day).getDay()))
  // with the weekend in view the columns are narrower: the words keep the room
  const tight = days.length > 5
  return (
    <div className="flex divide-x divide-border overflow-x-auto rounded-menu border border-input" data-testid="routine-week">
      {days.map(({ day, starts }) => (
        <section key={day} aria-label={formatDate(day, { dateStyle: 'full' })} className={cn('flex min-h-48 min-w-22 flex-1 flex-col gap-nav-inset py-nav-inset', tight ? 'px-1' : 'px-nav-inset')}>
          <Text size="small" tone="muted" className={cn('first-letter:uppercase', tight && 'px-2')}>{formatDate(day, { weekday: 'short', day: 'numeric' })}</Text>
          {starts.map(({ routine: r, at, times, more }) => (
            <button key={r.id} type="button" title={t`Apri ${r.title} nell’elenco`} onClick={() => onOpen(r.id)}
              className={cn('rounded-menu bg-muted py-2 text-left text-small hover:bg-accent', tight ? 'px-2' : 'px-nav-inset', FOCUS_RING)}>
              <span className="block text-muted-foreground">
                {formatTime(at, { hour: 'numeric', minute: '2-digit' })}{more ? t` e più volte` : times > 1 ? t` e altre ${times - 1}` : isCheck(r) ? t`, controllo` : ''}
              </span>
              <span className="block wrap-anywhere">{r.title}</span>
            </button>
          ))}
        </section>
      ))}
    </div>
  )
}

/** Routines the bot finds in its own chat: one bot at a time, because reading costs. */
function RoutineSuggestions({ owners, usual, initial, onClose, onAdded }: {
  owners: Owner[]
  usual: string
  initial?: RoutineSuggestion[]
  onClose(): void
  onAdded(): Promise<void>
}) {
  const { t } = useLingui()
  const [agentId, setAgentId] = useState(usual)
  const [found, setFound] = useState<RoutineSuggestion[] | null>(initial ?? null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const during = async (work: () => Promise<void>): Promise<void> => {
    setBusy(true)
    setErr('')
    try { await work() } catch (e) { setErr(errorText(e)) } finally { setBusy(false) }
  }
  return (
    <Card testId="routine-suggestions" className="flex flex-col gap-block">
      <Field label={<Trans>Dalle chat di</Trans>} htmlFor="routine-suggest-bot" aiuto={<Trans>Il bot rilegge la sua chat con il suo modello e propone le routine.</Trans>}>
        <span className="flex flex-wrap items-center gap-2">
          <Select id="routine-suggest-bot" autoFocus className="w-auto max-w-full" value={agentId} disabled={busy} onChange={(e) => { setAgentId(e.target.value); setFound(null); setErr('') }}>
            {owners.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
          </Select>
          <Button variant="secondary" disabled={busy || !agentId} onClick={() => void during(async () => setFound(await api.suggestRoutines(agentId)))}>
            {busy ? t`Cerco…` : <Trans>Cerca</Trans>}
          </Button>
          <Button variant="ghost" onClick={onClose}><Trans>Chiudi</Trans></Button>
        </span>
      </Field>
      {err && <Text role="alert" size="small" tone="destructive" shrink={false}>{err}</Text>}
      {found?.length === 0 && <Text role="status" size="small" tone="muted"><Trans>Nessun suggerimento da questa chat.</Trans></Text>}
      {!!found?.length && <SettingsGroup>
        {found.map((s) => <SettingsRow key={s.title + s.schedule} title={s.title}
          description={<>{describeTrigger(null, s.schedule, uiLang())}. {s.description}</>}
          control={<Button variant="secondary" size="sm" disabled={busy} onClick={() => void during(async () => {
            await api.createRoutine(agentId, s.title, s.description, s.schedule)
            setFound(found.filter(x => x !== s))
            await onAdded()
          })}><Trans>Aggiungi</Trans></Button>} />)}
      </SettingsGroup>}
    </Card>
  )
}

const webhookFilters = [
  { field: '', label: 'JSON', example: '' },
  { field: GITHUB_CI_FIELD, label: 'GitHub CI', example: 'owner/repo#42:success' },
  { field: GITHUB_PUSH_FIELD, label: 'GitHub Push', example: 'owner/repo:Feature/Intro' },
  { field: GITHUB_PR_FIELD, label: 'GitHub PR', example: 'owner/repo#42:merged' },
  { field: GITHUB_REVIEW_FIELD, label: 'GitHub Review', example: 'owner/repo#42:approved' }
] as const

/** The card of a routine: what it does, for whom, when it starts; the rest under «Avanzate». */
function TriggerEditor(props: {
  owners: Owner[]
  /** the bot it starts from */
  agentId: string
  routine?: RoutineInfo
  draft?: PollDraft | null
  connectors: ConnectorInfo[]
  manualServers: McpServerInfo[]
  onCancel(): void
  /** `open`: the card is still the one on the screen */
  onSaved(id: number, open: boolean): Promise<void>
  /** it was not saved, and the card is no longer there to say it */
  onLost(message: string): void
}) {
  const { t, i18n } = useLingui()
  const r = props.routine
  const [kind, setKind] = useState<TriggerKind>(props.draft ? 'connector_poll' : kindOf(r?.trigger, r?.schedule))
  const [owner, setOwner] = useState(props.agentId)
  const [title, setTitle] = useState(r?.title ?? props.draft?.title ?? '')
  const [prompt, setPrompt] = useState(r?.prompt ?? props.draft?.prompt ?? '')
  const macZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const [timezone, setTimezone] = useState(r?.timezone || macZone)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const gone = useGone()
  // fase 18b (H7): il modello PROPRIo della routine (null = quello del bot)
  const [modelProvider, setModelProvider] = useState(r?.providerId ?? '')
  const [modelId, setModelId] = useState(r?.model ?? '')
  const [modelThinking, setModelThinking] = useState<ThinkingSetting>((r?.thinking as ThinkingSetting) ?? 'default')
  /** il modello della routine per la RPC (null = quello del bot) */
  const modelPatch: RoutineModel = modelProvider
    ? { providerId: modelProvider, model: modelId, thinking: modelThinking !== 'default' ? modelThinking : null }
    : { providerId: null, model: null, thinking: null }

  // schedule: recovery is on for a new routine, one created before this rule keeps its own choice
  const initialSchedule = r?.trigger?.type === 'schedule' ? r.trigger : null
  const recoversByDefault = !r || r.catch_up_since != null, initialEvery = initialSchedule?.kind === 'every' ? initialSchedule : null
  const [secondCron, setSecondCron] = useState(initialSchedule?.secondCron ?? '')
  const [recover, setRecover] = useState(initialSchedule?.recoverWhenBusy ?? recoversByDefault)
  // a routine of before kept its cron in `schedule`; a new one starts from every day at 9
  const savedCron = initialSchedule ? (initialSchedule.kind === 'cron' ? initialSchedule.cron : '') : r && !r.trigger ? r.schedule : ''
  const [useCron, setUseCron] = useState(savedCron !== '')
  const [cron, setCron] = useState(savedCron)
  const [every, setEvery] = useState<'day' | 'weekday' | 'week' | 'month' | 'hour'>(
    r?.trigger?.type === 'schedule' && r.trigger.kind === 'every' ? r.trigger.every : 'day'
  )
  const [at, setAt] = useState(r?.trigger?.type === 'schedule' && r.trigger.kind === 'every' ? (r.trigger.at ?? '09:00') : '09:00')
  const [weekday, setWeekday] = useState(initialEvery?.weekday ?? 1)
  const [monthDay, setMonthDay] = useState(initialEvery?.monthDay ?? 1)
  const [mode, setMode] = useState<'at' | 'around'>(initialEvery?.mode ?? 'at')
  // poll (email/calendar/generico)
  const poll = r?.trigger?.type === 'connector_poll' ? r.trigger : props.draft?.trigger
  const [connectorId, setConnectorId] = useState(poll?.connectorId ?? '')
  const [tool, setTool] = useState(poll?.tool ?? '')
  const [idField, setIdField] = useState(poll?.idField ?? '')
  const [intervalMin, setIntervalMin] = useState(poll?.intervalMin ?? 5)
  const [pauseOnErrors, setPauseOnErrors] = useState(!!poll?.pauseOnErrors)
  const hook = r?.trigger?.type === 'webhook' ? r.trigger : undefined
  const [githubSigned, setGithubSigned] = useState(!!hook?.githubSigned)
  const githubInput = useRef<HTMLInputElement>(null)
  const pollField = useState(poll?.onlyWhen?.field ?? '')
  const pollValue = useState(poll?.onlyWhen?.equals ?? '')
  const hookField = useState(hook?.onlyWhen?.field ?? '')
  const hookValue = useState(hook?.onlyWhen?.equals ?? '')
  const [filterField, setFilterField] = kind === 'webhook' ? hookField : pollField
  const [equals, setEquals] = kind === 'webhook' ? hookValue : pollValue
  // Only the active pair is serialized. Manual JSON and each shortcut
  // keep their own unsaved values until the editor is closed.
  const [hookDrafts, setHookDrafts] = useState<Record<string, { field: string; value: string }>>({})
  const selectedHook = webhookFilters.find(item => item.field === hookField[0].trim()) ?? webhookFilters[0]
  const reviewFilter = selectedHook.field === GITHUB_REVIEW_FIELD
  const requireSignature = githubSigned || reviewFilter
  const chooseHook = (next: string) => {
    if (selectedHook.field === next) return
    setHookDrafts(prev => ({ ...prev, [selectedHook.field]: { field: hookField[0], value: hookValue[0] } }))
    hookField[1](hookDrafts[next]?.field ?? next)
    hookValue[1](hookDrafts[next]?.value ?? '')
    setErr('')
  }
  const filter = filterField.trim() || equals.trim()
    ? { onlyWhen: { field: filterField.trim(), equals: equals.trim() } } : {}
  const [stableField, setStableField] = useState(poll?.restockWatch ? '' : poll?.stableField ?? '')
  const [monitor, setMonitor] = useState(poll?.priceWatch ? 'price' : poll?.restockWatch ? 'stock' : 'items')
  const watch = monitor === 'price'
  const [stockField, setStockField] = useState(poll?.restockWatch ? poll.stableField ?? '' : 'available')
  const [sku, setSku] = useState(poll?.restockWatch?.sku ?? '')
  const [available, setAvailable] = useState(poll?.restockWatch?.available ?? 'true')
  const [unavailable, setUnavailable] = useState(poll?.restockWatch?.unavailable ?? 'false')
  const [priceField, setPriceField] = useState(poll?.priceWatch?.field ?? 'price')
  const [country, setCountry] = useState(poll?.priceWatch?.country ?? '')
  const [urgent, setUrgent] = useState(!!poll?.priceWatch?.urgentOnly)
  const [offsetMinutes, setOffsetMinutes] = useState(poll?.offsetMinutes ?? 15)
  /** the name under which the saved search of the mail travels */
  const savedQueryArg = poll?.preset === 'email' ? queryArgOf(Object.keys(poll.args ?? {})) : null
  const [query, setQuery] = useState(savedQueryArg ? String(poll?.args?.[savedQueryArg] ?? '') : '')
  const [argsJson, setArgsJson] = useState(JSON.stringify(poll?.args ?? {}))
  const [confirmReadOnly, setConfirmReadOnly] = useState(r?.trigger?.type === 'connector_poll' ? !!r.trigger.userConfirmedReadOnly : false)

  // The folder grant is identified by both path and timestamp. A new
  // grant at the same path requires a fresh choice, even during editing.
  const watchOwner = owner
  const initialWatch = r?.trigger?.type === 'folder_watch' ? r.trigger : null
  const [folderGrant, setFolderGrant] = useState<{ path: string; addedAt: number } | null>(
    initialWatch ? { path: initialWatch.root, addedAt: initialWatch.addedAt } : null
  )
  const [folderScope, setFolderScope] = useState<'all' | 'file' | 'extension'>(
    initialWatch?.file ? 'file' : initialWatch?.extension ? 'extension' : 'all'
  )
  const [watchFile, setWatchFile] = useState(initialWatch?.file ?? '')
  const [watchExtension, setWatchExtension] = useState(initialWatch?.extension ?? '')
  const [watchMinutes, setWatchMinutes] = useState(String(initialWatch?.intervalMin ?? 15))
  const [folderList, setFolderList] = useState<AgentFolderInfo[] | 'loading' | 'error'>('loading')
  const [folderRevision, setFolderRevision] = useState(0)
  useEffect(() => {
    if (kind !== 'folder_watch') return
    if (!watchOwner) { setFolderList([]); return }
    let current = true
    setFolderList('loading')
    void api.listAgentFolders(watchOwner)
      .then(rows => { if (current) setFolderList(rows) })
      .catch(() => { if (current) setFolderList('error') })
    const refresh = () => setFolderRevision(n => n + 1)
    window.addEventListener('focus', refresh)
    return () => {
      current = false
      window.removeEventListener('focus', refresh)
    }
  }, [kind, watchOwner, folderRevision])
  const folders = Array.isArray(folderList) ? folderList : []
  const selectedFolder = folders.find(f => folderGrant && f.path === folderGrant.path && f.addedAt === folderGrant.addedAt)
  const folderProblem = kind !== 'folder_watch' ? '' :
    !/^\d+$/.test(watchMinutes) || Number(watchMinutes) < 5 || Number(watchMinutes) > 1440
      ? t`Inserisci un intervallo intero da 5 a 1440 minuti.`
      : folderScope === 'extension' && !/^[a-zA-Z0-9]{1,16}$/.test(watchExtension)
        ? t`Usa da 1 a 16 lettere o cifre, senza punto.`
        : folderScope === 'file' && (watchFile.length > 512 || /[:\\\x00-\x1f]/.test(watchFile) ||
          watchFile.split('/').some(part => !part.trim() || part.startsWith('.')))
          ? t`Indica un file con un percorso relativo di massimo 512 caratteri. Separa le cartelle con / ed evita nomi che iniziano con un punto.`
          : ''

  // preset: il tool lo sceglie l'euristica dai tool del connettore connesso
  const presetConnectors = props.connectors.filter((c) => c.state.status === 'connected' && c.tools.length > 0)
  const autoTool = (preset: 'email' | 'calendar_event', cid: string): { tool: string | null; argName: string | null; noSearch?: boolean } => {
    const conn = presetConnectors.find((c) => c.id === (cid || (preset === 'email' ? 'gmail' : 'gcalendar')))
    // what the saved routine says of its own tool holds only until the connector tells, and only for that tool
    const saved = tool.trim() === poll?.tool && (cid || 'gmail') === poll?.connectorId ? savedQueryArg : null
    if (!conn) return { tool: null, argName: saved }
    const chosen = choosePollTool(
      conn.tools.map((t) => ({
        name: t.name,
        description: t.description,
        annotations: t.annotations
      })),
      preset
    )
    // the search goes to the tool the routine really calls, which may be another one written by hand
    const called = conn.tools.find((t) => t.name === (tool.trim() || chosen))
    const argName = called?.inputNames ? queryArgOf(called.inputNames) : saved
    return { tool: chosen, argName, noSearch: !!called?.inputNames && !argName }
  }

  const buildTrigger = (): RoutineTrigger | null => {
    if (kind === 'folder_watch') {
      if (!selectedFolder || folderProblem) throw new Error(folderProblem || t`Scegli una cartella collegata al bot.`)
      return {
        type: 'folder_watch', root: selectedFolder.path, addedAt: selectedFolder.addedAt,
        intervalMin: Number(watchMinutes),
        ...(folderScope === 'file' ? { file: watchFile } : {}),
        ...(folderScope === 'extension' ? { extension: watchExtension.toLowerCase() } : {})
      }
    }
    if (kind === 'schedule') {
      const policy = {
        ...(recover !== recoversByDefault ? { recoverWhenBusy: recover } : {}),
        ...(secondCron.trim() ? { secondCron: secondCron.trim() } : {})
      }
      if (useCron && !cron.trim()) throw new Error(t`Scrivi l’espressione cron.`)
      return useCron
        ? { type: 'schedule', ...policy, kind: 'cron', cron: cron.trim() }
        : { type: 'schedule', ...policy, kind: 'every', every, at, mode, ...(every === 'week' ? { weekday } : {}), ...(every === 'month' ? { monthDay } : {}) }
    }
    if (kind === 'webhook') {
      const secret = githubInput.current?.value
      const verification = requireSignature && selectedHook.field
        ? { githubSigned: true as const, ...(secret ? { githubInput: secret } : {}) } : {}
      return { type: 'webhook', token: hook?.token ?? '', ...filter, ...verification }
    }
    if (kind === 'presence_return') return { type: 'presence_return' }
    // email / calendar_event / connector_poll
    const cid = connectorId || (kind === 'email' ? 'gmail' : kind === 'calendar_event' ? 'gcalendar' : '')
    // fase 7 (residuo 0a): server manuale (non del catalogo) → serve la
    // conferma esplicita che il tool legge soltanto
    const isManual = props.manualServers.some((s) => s.id === cid)
    let args: Record<string, unknown>
    try {
      args = JSON.parse(argsJson || '{}') as Record<string, unknown>
    } catch {
      return null // args non validi: il salvataggio lo segnala
    }
    if (kind === 'email') {
      const searched = withMailSearch(args, query, autoTool('email', cid).argName, savedQueryArg)
      if (!searched) throw new Error(t`Non so come passare questa ricerca a Gmail. Lascia vuoto «Quale e-mail»: la routine partirà per ogni e-mail nuova.`)
      args = searched
    }
    return {
      type: 'connector_poll',
      connectorId: cid,
      tool: tool.trim(),
      args,
      intervalMin: Math.max(2, Number(intervalMin) || 2),
      idField: idField.trim(),
      ...(kind === 'connector_poll' && pauseOnErrors ? { pauseOnErrors: true } : {}),
      ...(kind === 'connector_poll' && monitor === 'items' && stableField.trim() ? { stableField: stableField.trim() } : {}),
      ...(kind === 'connector_poll' && monitor === 'items' ? filter : {}),
      ...(kind === 'connector_poll' && monitor === 'stock' ? {
        stableField: stockField.trim(),
        restockWatch: { sku: sku.trim(), unavailable: unavailable.trim(), available: available.trim() }
      } : {}),
      ...(kind === 'connector_poll' && watch ? { priceWatch: {
        field: priceField.trim(),
        ...(country.trim() ? { country: country.trim().toUpperCase() } : {}),
        ...(urgent ? { urgentOnly: true } : {})
      } } : {}),
      ...(kind === 'email' ? { preset: 'email' as const } : {}),
      ...(kind === 'calendar_event' ? { preset: 'calendar_event' as const, offsetMinutes: Math.max(0, Number(offsetMinutes) || 0) } : {}),
      ...(isManual ? { userConfirmedReadOnly: confirmReadOnly } : {})
    }
  }

  const save = async (): Promise<void> => {
    setErr('')
    setBusy(true)
    let id = r?.id
    let open = false
    await sendForm(gone, async () => {
      if (hook?.githubSigned && (kind !== 'webhook' || !selectedHook.field)) {
        throw new Error(t`Mantieni un filtro GitHub per questa routine firmata.`)
      }
      if (kind === 'webhook' && selectedHook.field && requireSignature &&
          (!hook?.githubSigned || githubInput.current?.value) && !/^[!-~]{32,128}$/.test(githubInput.current?.value ?? '')) {
        throw new Error(t`Usa da 32 a 128 caratteri ASCII senza spazi per il segreto GitHub.`)
      }
      const trigger = buildTrigger()
      if (!trigger) throw new Error(t`Argomenti (args) non sono JSON valido`)
      if (trigger.type === 'folder_watch' && watchOwner) {
        const current = await api.listAgentFolders(watchOwner)
        setFolderList(current)
        if (!current.some(f => f.path === trigger.root && f.addedAt === trigger.addedAt)) {
          throw new Error(t`Il collegamento è cambiato. Scegli di nuovo una cartella.`)
        }
      }
      if (id === undefined) id = (await api.createRoutineTrigger(owner, title.trim(), prompt.trim(), trigger, timezone.trim() || undefined, modelPatch)).id
      else await api.updateRoutineTrigger(id, { title: title.trim(), prompt: prompt.trim(), trigger, timezone: timezone.trim(), ...modelPatch })
    }, {
      close: () => { open = true },
      saved: () => props.onSaved(id!, open),
      failed: (e) => { setErr(errorText(e)); setBusy(false) },
      lost: (e) => props.onLost(errorText(e))
    })
  }

  // the mail and the calendar know their tool by themselves; one already chosen stays
  useEffect(() => {
    if (kind !== 'email' && kind !== 'calendar_event') return
    const { tool: found } = autoTool(kind, connectorId)
    if (found) setTool((v) => v || found)
    setIdField((v) => v || (kind === 'email' ? 'messages[].id' : 'events[].id'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, connectorId, props.connectors])

  /** something chosen here that is not the usual: it must be in view */
  const optionsUsed = !!secondCron || recover !== recoversByDefault || timezone !== macZone || (kind === 'connector_poll' && !!(poll?.onlyWhen || poll?.stableField || poll?.pauseOnErrors)) || !!props.draft

  const preset = kind === 'email' || kind === 'calendar_event' ? kind : null
  const presetServer = kind === 'email' ? 'Gmail' : 'Google Calendar'
  const presetMissing = preset === null ? null
    : !presetConnectors.some((c) => c.id === (connectorId || (preset === 'email' ? 'gmail' : 'gcalendar'))) ? 'connector'
    : !tool && !autoTool(preset, connectorId).tool ? 'tool' : null
  /** the connector is there, and says that its tool takes no search */
  const noSearch = kind === 'email' && presetMissing === null && !!autoTool('email', connectorId).noSearch
  const other = kind === 'connector_poll' ? monitor : kind
  /** Another way of starting: the fields of a connector do not pass from the mail to the calendar. */
  const choose = (next: string): void => {
    const poll = next === 'items' || next === 'price' || next === 'stock'
    const to = (poll ? 'connector_poll' : next) as TriggerKind
    if (poll) setMonitor(next)
    if (to === kind) return
    setErr('')
    setKind(to)
    setConnectorId(''); setTool(''); setIdField(''); setArgsJson('{}'); setQuery('')
  }
  const times: Array<[typeof every | 'cron', string]> = [
    ['day', t`Ogni giorno`], ['weekday', t`Giorni feriali`], ['week', t`Ogni settimana`], ['month', t`Ogni mese`], ['hour', t`Ogni ora`], ['cron', t`Espressione cron`]
  ]

  const filterInputs = <>
    <Field label={<Trans>Campo da filtrare</Trans>} htmlFor="routine-filter">
      <Input id="routine-filter" data-testid="routine-filter" value={filterField} placeholder={t`Es. order.status`} onChange={e => setFilterField(e.target.value)} />
    </Field>
    <Field label={<Trans>Valore esatto</Trans>} htmlFor="routine-equals"
      aiuto={kind === 'webhook' && filterField.trim() === GITHUB_PUSH_FIELD
        ? <Trans>GitHub Push · <code>owner/repo:Branch</code> (Main ≠ main)</Trans>
        : kind === 'webhook' && reviewFilter
          ? <Trans>Repository, numero della PR e stato in minuscolo</Trans>
          : <Trans>Maiuscole e minuscole non contano.</Trans>}>
      <Input id="routine-equals" data-testid="routine-equals" value={equals} placeholder={(kind === 'webhook' && selectedHook.example) || t`Es. paid`} onChange={e => setEquals(e.target.value)} />
    </Field>
  </>
  const toolFields = <>
    <Field label={<Trans>Strumento</Trans>} htmlFor="routine-tool">
      <Input id="routine-tool" className="font-mono" placeholder={t`tool (mcp__…__…)`} value={tool} onChange={(e) => setTool(e.target.value)} />
    </Field>
    <Field label={<Trans>Dove si trova l’ID di ogni elemento</Trans>} htmlFor="routine-id-field">
      <Input id="routine-id-field" className="font-mono" placeholder={watch ? t`ID articolo (items[].id)` : t`idField (es. "messages[].id")`} value={idField} onChange={(e) => setIdField(e.target.value)} />
    </Field>
  </>
  const isPoll = preset !== null || kind === 'connector_poll'

  return (
    <Card testId="routine-form" className="flex flex-col gap-block">
      <Text as="h3" weight="semibold">{r ? <Trans>Modifica routine</Trans> : <Trans>Nuova routine</Trans>}</Text>
      {props.draft && <Text size="small" shrink={false}><Trans>Bozza dalla chat. Controlla istruzioni, strumento e argomenti. Creando la routine avvii i controlli periodici.</Trans></Text>}
      <Field label={<Trans>Titolo</Trans>} htmlFor="routine-title">
        <Input id="routine-title" autoFocus placeholder={t`Es. Riepilogo della posta del mattino`} value={title} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <Field label={<Trans>Cosa deve fare ogni volta</Trans>} htmlFor="routine-prompt">
        <Textarea id="routine-prompt" rows={3} placeholder={t`Es. Leggi la posta nuova e dimmi cosa è urgente.`} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
      </Field>
      <div className="flex flex-wrap gap-3">
        <Field className="w-auto min-w-0" label={<Trans>Per</Trans>} htmlFor="routine-owner">
          <Select id="routine-owner" data-testid="routine-owner" className="w-auto max-w-full" value={owner} disabled={busy || !!r || !!props.draft}
            onChange={(e) => { setOwner(e.target.value); setFolderGrant(null) }}>
            {!props.owners.some(o => o.id === owner) && <option value="">{t`Scegli un bot`}</option>}
            {props.owners.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
          </Select>
        </Field>
        <Field className="w-auto min-w-0" label={<Trans>Con il modello</Trans>}>
          <ModelSelect className="w-52" allowNone noneLabel={t`Quello del bot`} ariaLabel={t`Con il modello`}
            value={modelProvider && modelId ? { providerId: modelProvider, model: modelId } : null}
            onChange={(route) => { setModelProvider(route?.providerId ?? ''); setModelId(route?.model ?? ''); setModelThinking('default') }}
            thinking={modelThinking} onThinking={setModelThinking} />
        </Field>
      </div>
      <div className="flex flex-col gap-nav-inset">
        <Text weight="medium"><Trans>Quando parte</Trans></Text>
        <div className="max-w-full overflow-x-auto">
          <Segmented label={t`Quando parte`} disabled={busy}
            value={['schedule', 'email', 'calendar_event', 'folder_watch'].includes(kind) ? kind : 'other'}
            onChange={(v: string) => choose(v === 'other' ? 'presence_return' : v)}
            options={[
              { value: 'schedule', label: t`A un orario` }, { value: 'email', label: t`Arriva un’e-mail` }, { value: 'calendar_event', label: t`Evento` },
              { value: 'folder_watch', label: t`Cambia un file`, testId: 'routine-folder-watch' }, { value: 'other', label: t`Altro`, testId: 'routine-other' }
            ]} />
        </div>

        {kind === 'schedule' && <div className="flex flex-wrap items-center gap-2">
          <Select className="w-auto" aria-label={t`Ogni quanto`} data-testid="routine-every" value={useCron ? 'cron' : every}
            onChange={(e) => { setUseCron(e.target.value === 'cron'); if (e.target.value !== 'cron') setEvery(e.target.value as typeof every) }}>
            {times.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
          </Select>
          {useCron ? <Input className="h-control w-48 font-mono" aria-label={t`Espressione cron`} data-testid="routine-cron" placeholder="0 9 * * *" value={cron} onChange={(e) => setCron(e.target.value)} /> : <>
            {every === 'week' && <Select className="w-auto" aria-label={t`Giorno della settimana`} value={weekday} onChange={(e) => setWeekday(Number(e.target.value))}>
              {[msg`domenica`, msg`lunedì`, msg`martedì`, msg`mercoledì`, msg`giovedì`, msg`venerdì`, msg`sabato`].map((d, i) => <option key={i} value={i}>{i18n.t(d)}</option>)}
            </Select>}
            {every === 'month' && <Select className="w-auto" aria-label={t`Giorno del mese`} value={monthDay} onChange={(e) => setMonthDay(Number(e.target.value))}>
              {Array.from({ length: 31 }, (_, i) => <option key={i} value={i + 1}>{t`il ${i + 1}`}</option>)}
            </Select>}
            <Text as="span" tone="muted">{every === 'hour' ? <Trans>al minuto</Trans> : <Trans>alle</Trans>}</Text>
            {every === 'hour'
              ? <Input className="h-control w-20" type="number" min={0} max={59} aria-label={t`Minuto`} value={Number(at.split(':')[1] ?? 0)}
                  onChange={(e) => setAt('00:' + String(Math.min(59, Math.max(0, Number(e.target.value) || 0))).padStart(2, '0'))} />
              : <Input className="h-control w-28" type="time" aria-label={t`Ora`} data-testid="routine-at" value={at} onChange={(e) => setAt(e.target.value)} />}
            <Select className="w-auto" aria-label={t`Precisione`} value={mode} onChange={(e) => setMode(e.target.value as 'at' | 'around')}>
              <option value="at">{t`Preciso`}</option>
              <option value="around">{t`Circa, 15 minuti`}</option>
            </Select>
          </>}
        </div>}

        {preset && presetMissing === 'connector' && <Text role="status" size="small" tone="waiting" shrink={false}><Trans>Prima collega {presetServer} nella pagina Plugin.</Trans></Text>}
        {preset && presetMissing === 'tool' && <Text role="status" size="small" tone="waiting" shrink={false}><Trans>Non riconosco lo strumento giusto di {presetServer}. Indicalo in «Avanzate».</Trans></Text>}
        {kind === 'email' && <Field label={<Trans>Quale e-mail</Trans>} htmlFor="routine-query" aiuto={noSearch
          ? <Trans>Questo collegamento a Gmail non permette di scegliere: la routine parte per ogni e-mail nuova.</Trans>
          : <Trans>Lascia vuoto per tutte.</Trans>}>
          <Input id="routine-query" disabled={noSearch && !query} placeholder={t`Es. da ordini@rossi.example`} value={query} onChange={(e) => setQuery(e.target.value)} />
        </Field>}
        {kind === 'calendar_event' && <div className="flex flex-wrap items-center gap-2">
          <Text as="span"><Trans>Avvisa</Trans></Text>
          <Select className="w-auto" aria-label={t`Anticipo`} value={offsetMinutes} onChange={(e) => setOffsetMinutes(Number(e.target.value))}>
            {[...new Set([0, 5, 10, 15, 30, 60, offsetMinutes])].sort((a, b) => a - b).map(n => <option key={n} value={n}>{n === 60 ? t`1 ora` : t`${n} minuti`}</option>)}
          </Select>
          <Text as="span"><Trans>prima</Trans></Text>
        </div>}

        {kind === 'folder_watch' && (
          <fieldset className="flex min-w-0 flex-col gap-block" disabled={busy} data-testid="routine-folder-fields">
            <Field label={<Trans>Cartella collegata al bot</Trans>} htmlFor="routine-folder-root" aiuto={<Trans>Il primo controllo non avvia nulla, serve solo a memorizzare i file.</Trans>}>
              <span className="flex items-center gap-2">
                <Select id="routine-folder-root" data-testid="routine-folder-root" value={selectedFolder?.path ?? ''} disabled={!folders.length}
                  onChange={event => {
                    const folder = folders.find(f => f.path === event.target.value)
                    setFolderGrant(folder ? { path: folder.path, addedAt: folder.addedAt } : null)
                    setErr('')
                  }}>
                  <option value="" disabled>{t`Scegli una cartella`}</option>
                  {folders.map(f => <option key={f.path} value={f.path}>{f.shortPath || f.path}</option>)}
                </Select>
                <Button variant="ghost" className="shrink-0" data-testid="routine-folder-refresh" disabled={folderList === 'loading'}
                  onClick={() => { setErr(''); setFolderRevision(n => n + 1) }}><Trans>Aggiorna elenco</Trans></Button>
              </span>
            </Field>
            <div aria-live="polite">
              {folderList === 'loading' && <Text size="small"><Trans>Lettura delle cartelle collegate…</Trans></Text>}
              {folderList === 'error' && <Text size="small" tone="destructive"><Trans>Impossibile leggere le cartelle. Aggiorna l’elenco per riprovare.</Trans></Text>}
              {Array.isArray(folderList) && folderGrant && !selectedFolder && <Text size="small" tone="destructive"><Trans>Il collegamento precedente non è più valido. Scegli di nuovo una cartella.</Trans></Text>}
              {!watchOwner && <Text size="small" tone="muted"><Trans>Seleziona un bot per vedere le cartelle collegate.</Trans></Text>}
              {watchOwner && Array.isArray(folderList) && !folders.length && <Text size="small" tone="muted"><Trans>Collega una cartella nelle impostazioni del bot, poi aggiorna l’elenco.</Trans></Text>}
            </div>
            <div className="flex flex-wrap gap-3">
              <Field className="w-auto min-w-0" label={<Trans>Che cosa controllare</Trans>} htmlFor="routine-folder-scope">
                <Select id="routine-folder-scope" data-testid="routine-folder-scope" className="w-auto max-w-full" value={folderScope} onChange={event => setFolderScope(event.target.value as typeof folderScope)}>
                  <option value="all">{t`Tutti i file, anche nelle sottocartelle`}</option>
                  <option value="extension">{t`Estensione, anche nelle sottocartelle`}</option>
                  <option value="file">{t`Un solo file`}</option>
                </Select>
              </Field>
              <Field className="w-auto" label={<Trans>Ogni quanti minuti</Trans>} htmlFor="routine-folder-minutes">
                <Input id="routine-folder-minutes" type="number" min={5} max={1440} step={1} className="h-control w-28" data-testid="routine-folder-minutes" value={watchMinutes} onChange={event => setWatchMinutes(event.target.value)} />
              </Field>
            </div>
            {folderScope === 'file' && <Field label={<Trans>Percorso relativo alla cartella</Trans>} htmlFor="routine-folder-file">
              <Input id="routine-folder-file" data-testid="routine-folder-file" placeholder={t`Es. Report/vendite.csv`} value={watchFile} onChange={event => setWatchFile(event.target.value)} />
            </Field>}
            {folderScope === 'extension' && <Field label={<Trans>Estensione senza punto</Trans>} htmlFor="routine-folder-extension">
              <Input id="routine-folder-extension" data-testid="routine-folder-extension" placeholder={t`Es. csv`} value={watchExtension} onChange={event => setWatchExtension(event.target.value)} />
            </Field>}
            {folderProblem && <Text role="alert" size="small" tone="destructive">{folderProblem}</Text>}
          </fieldset>
        )}

        {(kind === 'connector_poll' || kind === 'webhook' || kind === 'presence_return') && <div className="flex flex-col gap-block">
          <Select className="w-auto max-w-full self-start" aria-label={t`Altro avvio`} data-testid="routine-monitor" value={other} onChange={(e) => choose(e.target.value)}>
            <option value="presence_return">{t`Quando torno al computer`}</option>
            <option value="webhook">{t`Una chiamata web`}</option>
            <option value="items">{t`Un connettore ha novità`}</option>
            <option value="price">{t`Cambia un prezzo`}</option>
            <option value="stock">{t`Torna disponibile un articolo`}</option>
          </Select>
          {kind === 'presence_return' && <Text size="small" tone="muted" shrink={false}><Trans>La routine gira quando torni al computer dopo un'assenza lunga.</Trans></Text>}
          {kind === 'connector_poll' && <>
            <Field label={<Trans>Connettore</Trans>} htmlFor="routine-connector">
              <Select id="routine-connector" value={connectorId} onChange={(e) => { setConnectorId(e.target.value); setConfirmReadOnly(false) }}>
                <option value="">{t`Scegli un connettore`}</option>
                {presetConnectors.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                {props.manualServers.map((s) => <option key={s.id} value={s.id}>{s.name} {t`(server manuale)`}</option>)}
                {/* a connector no longer connected keeps its place: another one is never shown instead */}
                {connectorId && ![...presetConnectors, ...props.manualServers].some(c => c.id === connectorId) && <option value={connectorId}>{connectorId}</option>}
              </Select>
            </Field>
            {/* a server added by hand declares by itself that a tool only reads: the person confirms it */}
            {props.manualServers.some((s) => s.id === connectorId) && <Text as="label" size="small" tone="waiting" shrink={false} className="flex items-start gap-2">
              <Checkbox className="mt-1" checked={confirmReadOnly} onChange={(e) => setConfirmReadOnly(e.target.checked)} />
              <span><Trans>Confermo che questo tool legge soltanto e non modifica nulla (server aggiunto a mano: la dichiarazione «sola lettura» non è verificata)</Trans></span>
            </Text>}
            {toolFields}
            {monitor === 'stock' && <div className="flex flex-col gap-3" data-testid="routine-restock">
              <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,12rem),1fr))]">
                <Field label={<Trans>Codice articolo esatto</Trans>} htmlFor="routine-sku"><Input id="routine-sku" value={sku} placeholder={t`Es. BLU-42`} maxLength={256} onChange={e => setSku(e.target.value)} /></Field>
                <Field label={<Trans>Campo disponibilità</Trans>} htmlFor="routine-stock-field"><Input id="routine-stock-field" value={stockField} placeholder={t`Es. available`} onChange={e => setStockField(e.target.value)} /></Field>
                <Field label={<Trans>Valore per esaurito</Trans>} htmlFor="routine-unavailable"><Input id="routine-unavailable" value={unavailable} maxLength={256} onChange={e => setUnavailable(e.target.value)} /></Field>
                <Field label={<Trans>Valore per disponibile</Trans>} htmlFor="routine-available"><Input id="routine-available" value={available} maxLength={256} onChange={e => setAvailable(e.target.value)} /></Field>
              </div>
              <Text size="small" tone="muted" shrink={false}><Trans>Usa il percorso ID della variante, ad esempio items[].sku. Il primo controllo è silenzioso. Ogni cambio richiede due letture consecutive. Il bot parte solo quando l’articolo torna disponibile.</Trans></Text>
            </div>}
            {watch && <>
              <Field label={<Trans>Campo prezzo</Trans>} htmlFor="routine-price" aiuto={<Trans>La prima lettura di ogni articolo salva il prezzo senza avvisare. Se i prezzi sono discordanti, resta valido l’ultimo dato affidabile.</Trans>}>
                <Input id="routine-price" value={priceField} placeholder={t`Es. price`} onChange={e => setPriceField(e.target.value)} />
              </Field>
              <Field label={<Trans>Paese facoltativo · country</Trans>} htmlFor="routine-country" aiuto={<Trans>Indica il codice articolo nel campo ID, ad esempio items[].id. Usa una valuta per articolo. Massimo 10.000 articoli per routine.</Trans>}>
                <Input id="routine-country" value={country} placeholder={t`Tutti i paesi (es. IT per l’Italia)`} onChange={e => setCountry(e.target.value)} />
              </Field>
              <SwitchLine label={t`Solo urgenti · urgent = true`} checked={urgent} onChange={setUrgent} testId="routine-urgent" />
            </>}
          </>}
          {kind === 'webhook' && <>
            <Text size="small" tone="muted" shrink={false}>
              <Trans>Dopo il salvataggio puoi copiare URL e token. Con il filtro attivo, solo i POST con un campo JSON corrispondente avviano la routine.</Trans>
            </Text>
            {/* always mounted: the secret typed here lives only in its field */}
            <details open={!!hook?.onlyWhen}>
              <summary className="cursor-pointer text-small text-muted-foreground"><Trans>Filtro facoltativo</Trans></summary>
              <div className="flex flex-col gap-3 pt-3">
                <Select className="w-auto self-start" aria-label={t`Tipo di filtro`} value={selectedHook.field} onChange={(e) => chooseHook(e.target.value)}>
                  {webhookFilters.map(item => <option key={item.label} value={item.field}>{item.label}</option>)}
                </Select>
                {filterInputs}
                {selectedHook.example && <Text size="small" tone="muted" shrink={false}>
                  <code>{selectedHook.example}</code>
                  {reviewFilter && <> · <Trans>Una singola revisione con stato approved o changes_requested. Firma obbligatoria.</Trans></>}
                  {selectedHook.field === GITHUB_PR_FIELD && ' (opened / closed / merged)'}
                </Text>}
                {!!selectedHook.field && <>
                  <SwitchLine label={t`Richiedi firma GitHub`} checked={requireSignature} disabled={reviewFilter || !!hook?.githubSigned} onChange={setGithubSigned} testId="github-signed" />
                  {requireSignature && <Field label={hook?.githubSigned ? t`Nuovo segreto GitHub (facoltativo)` : t`Segreto del webhook GitHub`} htmlFor="github-secret"
                    aiuto={<Trans>Serve un inoltro locale con token e firma originale. Usa un segreto distinto di 32–128 caratteri. Cambiarlo rinnova il token locale.</Trans>}>
                    <Input id="github-secret" type="password" autoComplete="new-password" data-testid="github-secret" ref={githubInput} maxLength={128} />
                  </Field>}
                </>}
              </div>
            </details>
          </>}
        </div>}
      </div>

      <SettingsAdvanced defaultOpen={optionsUsed}>
        {kind === 'schedule' && <>
          <SwitchLine label={t`Se il bot è occupato, recupera una sola esecuzione appena si libera.`} checked={recover} onChange={setRecover} testId="routine-recover" />
          <Field label={<Trans>Secondo orario facoltativo · cron nello stesso fuso</Trans>} htmlFor="routine-second">
            <Input id="routine-second" data-testid="routine-second" className="font-mono" value={secondCron} placeholder="30 17 * * 1-5" onChange={e => setSecondCron(e.target.value)} />
          </Field>
        </>}
        {preset && toolFields}
        {kind === 'connector_poll' && <>
          {monitor === 'items' && <>
            {filterInputs}
            <Field label={<Trans>Campo da osservare al posto dei nuovi ID</Trans>} htmlFor="routine-stable" aiuto={<Trans>La prima lettura di ogni ID resta silenziosa. Una modifica deve comparire in due letture consecutive. Il bot riceve solo ID e nome del campo. Limite di 10.000 ID.</Trans>}>
              <Input id="routine-stable" data-testid="routine-stable" value={stableField} placeholder={t`Es. revision`} onChange={e => setStableField(e.target.value)} />
            </Field>
          </>}
          <Field label={<Trans>Argomenti dello strumento</Trans>} htmlFor="routine-args">
            <Input id="routine-args" className="font-mono" placeholder={t`args JSON, es. {"query":"x"}`} value={argsJson} onChange={(e) => setArgsJson(e.target.value)} />
          </Field>
          <SwitchLine label={t`Metti in pausa dopo 5 chiamate consecutive fallite`} checked={pauseOnErrors} onChange={setPauseOnErrors} testId="routine-failures" />
        </>}
        {isPoll && <Field className="w-auto self-start" label={<Trans>Ogni quanti minuti</Trans>} htmlFor="routine-minutes">
          <Input id="routine-minutes" className="h-control w-28" type="number" min={2} title={t`minuti tra i poll (minimo 2)`} value={intervalMin} onChange={(e) => setIntervalMin(Number(e.target.value))} />
        </Field>}
        <Field label={<Trans>Fuso orario</Trans>} htmlFor="routine-zone">
          <Select id="routine-zone" value={timezone} onChange={(e) => setTimezone(e.target.value)}>
            {[macZone, ...zones(timezone)].map(z => <option key={z} value={z}>{z}</option>)}
          </Select>
        </Field>
        {kind === 'folder_watch' && <Text size="small" tone="muted" shrink={false}><Trans>Ogni controllo riunisce aggiunte, modifiche ed eliminazioni in un solo incarico. Il modello riceve solo i conteggi e fino a 20 percorsi relativi. I contenuti non vengono inviati automaticamente.</Trans></Text>}
        <Text size="small" tone="muted" shrink={false}><Trans>Il testo può cominciare con /nome di una skill: il bot la caricherà a ogni esecuzione.</Trans></Text>
      </SettingsAdvanced>

      {err && <Text role="alert" size="small" tone="destructive" shrink={false}>{err}</Text>}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={props.onCancel}><Trans>Annulla</Trans></Button>
        <Button
          disabled={busy || (kind === 'webhook' && !!selectedHook.field && !equals.trim()) || (kind === 'folder_watch' && (!selectedFolder || !!folderProblem)) || (!!props.draft && kind === 'connector_poll' && ![...presetConnectors, ...props.manualServers].some(s => s.id === connectorId)) || !title.trim() || !prompt.trim() || !owner}
          onClick={() => void save()}
        >
          {r ? <Trans>Salva</Trans> : <Trans>Crea routine</Trans>}
        </Button>
      </div>
    </Card>
  )
}

/** A yes or no inside the card of a routine. */
function SwitchLine({ label, checked, disabled, onChange, testId }: { label: string; checked: boolean; disabled?: boolean; onChange(on: boolean): void; testId: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <Text size="small">{label}</Text>
      <Switch testId={testId} label={label} checked={checked} disabled={disabled} onChange={onChange} />
    </div>
  )
}
