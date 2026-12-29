// «Plugin» (approved mockups of 27 December 2026): the list page (ListPage) —
// the tabs «Tutto · Connettori · Skill · Collegati» and the search in ONE
// bar, «Aggiungi» with its menu in the header; the groups as ListGroup and
// the rows as ListRow (the connectors of the catalog with their «Connetti»,
// the skill catalog with its categories as a segmented filter, «Collegati» as
// the table). A click on a row opens the plugin in the column on the right
// (PluginCard, passed as `panel`); «Crea una skill», «Importa skill» and
// «Server personalizzato» are pages at reading width with the way back to the
// plugins. Nothing the page did is gone: the connection flows
// (plugin/connect-flows), the import of skills and of servers, the editor,
// the developer tools (a page of their own), the sheets of the skills. The
// grey line and the state with their action come from the pure model
// lib/plugins-view: never made up.
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { msg } from '@lingui/core/macro'
import { BadgeCheck, X } from 'lucide-react'
import { api, useStore, type PluginCardTab, type PluginPoint } from '../store'
import { i18n } from '../lib/i18n'
import { loadAppCatalog, appCategoryLabel, type AppCategoryId } from '../../../shared/app-catalog'
import type { McpServerInfo, SkillLibraryItem, SkillCatalogEntry } from '../../../shared/types'
import { appsCatalogModel, type AppsFilter, type InstalledPluginLike } from '../lib/apps-view'
import { yourPlugins, stateLabelOf, connectedTable, daSistemareCount, whereItRunsOf, type PluginSegment, type YourPluginRow, type ConnectedFilter, type ConnectedTableRow } from '../lib/plugins-view'
import type { PermissionsConfig } from '../../../shared/types'
import { humanizeSkillName } from '../../../shared/skill-md'
import { CatalogAppRow } from './plugin/app-row'
import { useConnectFlows } from './plugin/connect-flows'
import { DevelopersContent } from './plugin/developers-content'
import { ListPage } from './ui/list-page'
import { PageToolbar } from './ui/page-toolbar'
import { PageShell } from './ui/page-shell'
import { PageHeader } from './ui/page-header'
import { SearchField } from './ui/search-field'
import { FilterChipsMenu, FilterChipsInterruttore } from './ui/filter-chips'
import { UnderlineTabs } from './ui/underline-tabs'
import { ChoiceCards } from './ui/choice-cards'
import { SegmentedFit } from './ui/segmented'
import { DataTable, Cell, type DataTableColumn } from './ui/data-table'
import { Button } from './ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from './ui/dropdown-menu'
import { Icon } from './ui/icon'
import { AppLogo } from './ui/app-logo'
import { EmptyState } from './ui/empty-state'
import { ListGroup } from './ui/list-group'
import { ListRow } from './ui/list-row'
import { Row } from './ui/row'
import { Stack } from './ui/stack'
import { Switch } from './ui/switch'
import { Text } from './ui/text'
import { PluginCard } from './PluginCard'
import { ApiReads } from './plugin/api-reads'
import { ManualServers } from './plugin/manual-servers'
import { SkillTransferDialog } from './plugin/skill-transfer-preview'
import { SkillEditor } from './plugin/skill-editor'
import { PluginDetail } from './plugin/plugin-detail'
import { CatalogPreview } from './plugin/catalog-preview'
import { SKILL_CATEGORIES, SKILL_CATEGORY_LABELS, searchSkillCatalog, skillCatalogDescription, skillCatalogInstallState, type SkillCategoryId } from '../../../shared/skill-catalog'
import { humanizeSkillName as humanize } from '../../../shared/skill-md'
import { ChevronRight } from './ui/glyphs'
import { logoUrlForName, LOGO_CLASS } from '../lib/app-logos'

/** The active language. */
function uiLang(): 'it' | 'en' {
  return i18n.locale === 'en' ? 'en' : 'it'
}

/** The inner views of the page: the list, the servers, the editor of a skill, the import. */
type PluginView = 'list' | 'api-reads' | 'developers' | 'mcp' | 'skill-new' | 'skill-import'

/** The initial data (for the tests without effects; in the product it comes from the api). */
export interface PluginPanelInitial {
  installed?: { servers: McpServerInfo[]; plugins: InstalledPluginLike[] }
  usage?: Array<{ tool: string; last: number; week: number }>
  perms?: PermissionsConfig
  skills?: SkillLibraryItem[]
  /** the skills of the plugins */
  pluginSkills?: Array<{ plugin: string; skills: Array<{ name: string; description: string }> }>
  /** the skill catalog (in the tests without effects) */
  skillCatalog?: SkillCatalogEntry[]
  /** the rows of the skill import (in the tests without effects) */
  importRows?: Array<{ name: string; description: string; sources: string[]; valid: boolean; existing: boolean; files: string[] }>
  /** the starting view (in the tests without clicks) */
  view?: PluginView
  /** the starting segment (in the tests without clicks; in the product pluginAt decides) */
  seg?: PluginSegment
  /** the column already open from the first render (in the tests without effects; in the product pluginAt decides) */
  card?: { appId?: string; serverId?: string; tab?: PluginCardTab }
}

/** The first letter as a capital («Attivo», «Non parte»). */
const capitalized = (s: string): string => (s.length > 0 ? s.charAt(0).toUpperCase() + s.slice(1) : s)

/**
 * The columns of «Collegati», those of the mockup: «Collegamento · Dove gira
 * · Account · Bot · Ultimo uso · Stato». The rules written for a plugin are
 * read in its column, «Autorizzazioni». No wrapping: the whole value sits in
 * the tip.
 */
function connectedColumns(lang: 'it' | 'en', rows: ReadonlyArray<ConnectedTableRow>): Array<DataTableColumn<ConnectedTableRow>> {
  const doveWidth = Math.max(...rows.map((r) => whereItRunsOf(r.row.gray.strada, lang).length), 0)
  return [
    {
      id: 'collegamento',
      grow: true,
      header: <Trans>Collegamento</Trans>,
      cell: (r) => <Cell><Text as="span" weight="medium" size="inherit" title={r.row.countTitle ?? r.countLabel ?? r.row.name}>{r.row.name}</Text></Cell>
    },
    {
      id: 'dove-gira',
      width: Math.min(280, Math.max(128, Math.ceil(doveWidth * 7.2) + 28)),
      header: <Trans>Dove gira</Trans>,
      cell: (r) => <Cell>{whereItRunsOf(r.row.gray.strada, lang)}</Cell>
    },
    { id: 'account', width: 88, header: <Trans>Account</Trans>, cell: (r) => <Cell>{r.row.accountLabel || '—'}</Cell> },
    { id: 'bot', width: 104, header: <Trans>Bot</Trans>, cell: (r) => <Cell>{r.row.bots.all ? <Trans>Tutti i bot</Trans> : r.row.bots.names.length > 0 ? r.row.bots.names.join(', ') : '—'}</Cell> },
    { id: 'ultimo-uso', width: 144, header: <Trans>Ultimo uso</Trans>, cell: (r) => <Cell><Text as="span" size="inherit" title={useFullOf(r.usage)}>{useBriefOf(r.usage)}</Text></Cell> },
    {
      id: 'stato',
      width: 128,
      header: <Trans>Stato</Trans>,
      // the state in words: «Attivo» for the ones that work, the red word for the ones that do not
      cell: (r) => {
        const label = r.row.state === 'off-homun' ? i18n._(msg`Non rispondeva`) : capitalized(stateLabelOf(r.row.state, lang).label)
        return (
          <Cell>
            <Text as="span" size="inherit" tone={r.daSistemare ? 'destructive' : r.row.state === 'off-user' ? 'muted' : 'normal'}>{label}</Text>
          </Cell>
        )
      }
    }
  ]
}

/**
 * The Plugins page. The point asked by a link (`pluginAt`) is consumed
 * here: the «Apri Server MCP» card arrives at the servers, the panel's
 * suggestion at the right app, the Skill row at the bot's skills.
 */
export function PluginPanel({ initial }: { initial?: PluginPanelInitial }): ReactNode {
  const { t } = useLingui()
  const lang = uiLang()
  const connectors = useStore((s) => s.connectors)
  const connectorsTick = useStore((s) => s.connectorsTick)
  const refreshConnectors = useStore((s) => s.refreshConnectors)
  const composio = useStore((s) => s.composio)
  const refreshComposio = useStore((s) => s.refreshComposio)
  const composioGateway = useStore((s) => s.composioGateway)
  const refreshComposioGateway = useStore((s) => s.refreshComposioGateway)
  const agents = useStore((s) => s.agents)
  const skillsFilterAgent = useStore((s) => s.skillsFilterAgent)
  const setSkillsFilterAgent = useStore((s) => s.setSkillsFilterAgent)
  const setPluginOpen = useStore((s) => s.setPluginOpen)

  const [seg, setSeg] = useState<PluginSegment>(initial?.seg ?? 'all')
  const [query, setQuery] = useState('')
  const [view, setView] = useState<PluginView>(initial?.view ?? 'list')
  const [category, setCategory] = useState<AppsFilter>('all')
  const [addOpen, setAddOpen] = useState(false)
  const [installed, setInstalled] = useState<{ servers: McpServerInfo[]; plugins: InstalledPluginLike[] } | null>(initial?.installed ?? null)
  const [skills, setSkills] = useState<SkillLibraryItem[] | null>(initial?.skills ?? null)
  const [pluginSkills, setPluginSkills] = useState<Array<{ plugin: string; skills: Array<{ name: string; description: string }> }> | null>(initial?.pluginSkills ?? null)
  // the import of the skills of the other apps — the scan starts ONLY at the click (never at the opening)
  const [importRows, setImportRows] = useState<Array<{ name: string; description: string; sources: string[]; valid: boolean; existing: boolean; files: string[] }> | null>(initial?.importRows ?? null)
  const [reviewImport, setReviewImport] = useState(false)
  // every skill found starts chosen: they arrive switched off, and the preview comes before anything is copied
  const [importPicks, setImportPicks] = useState<Record<string, boolean>>({})
  const [importMode, setImportMode] = useState<'copy' | 'link'>('copy')
  const [importDirs, setImportDirs] = useState<Array<{ source: string; dir: string }>>([])
  const [catalog, setCatalog] = useState<SkillCatalogEntry[] | null>(initial?.skillCatalog ?? null)
  const [catalogId, setCatalogId] = useState<string | null>(null)
  const [skillCatFilter, setSkillCatFilter] = useState<'all' | SkillCategoryId>('all')
  // the use from the INDEX (never the transcripts) and the rules for the «permissions in brief»
  const [usage, setUsage] = useState<Array<{ tool: string; last: number; week: number }> | null>(initial?.usage ?? null)
  const [perms, setPerms] = useState<PermissionsConfig | null>(initial?.perms ?? null)
  const [connFilter, setConnFilter] = useState<ConnectedFilter>('all')
  const [onlyDaSistemare, setOnlyDaSistemare] = useState(false)
  // the column: the IDs are remembered and the objects are looked up at EVERY render (live: a switch that changes enabledFor is seen)
  const [card, setCard] = useState<{ appId?: string; serverId?: string; tab?: PluginCardTab } | null>(initial?.card ?? null)
  const [skillDetail, setSkillDetail] = useState<string | null>(null)
  // «Crea con il bot»: the chat with a prefilled request (the mechanism of composerPrefill, consumed by Chat's composer)
  const setComposerPrefill = useStore((s) => s.setComposerPrefill)

  /** The scan of the skills of the other apps — ONLY here, at the click. */
  const runImportScan = async (): Promise<void> => {
    const scan = await api.skillsImportScan(importDirs.length ? importDirs : undefined).catch(() => ({ rows: [] as never[] }))
    setImportRows(scan.rows)
    setImportPicks({})
  }

  const refreshInstalled = async (): Promise<void> => {
    try {
      const r = await api.connectorsInstalled() as unknown as { servers: McpServerInfo[]; plugins: InstalledPluginLike[] }
      setInstalled({ servers: r.servers, plugins: r.plugins })
    } catch {
      setInstalled({ servers: [], plugins: [] })
    }
  }
  const reloadSkills = (): void => {
    void api.skillsLibrary().then((r) => { setSkills(r.library); setPluginSkills(r.plugins) }).catch(() => { setSkills([]); setPluginSkills([]) })
  }
  useEffect(() => {
    void refreshConnectors()
    void refreshComposioGateway()
    void refreshInstalled()
    reloadSkills()
    void api.pluginsUsage().then(setUsage).catch(() => setUsage([]))
    void api.getPermissions().then(setPerms).catch(() => setPerms(null))
    // the curated catalog (no network: it comes from the repo)
    void api.skillsCatalog().then(setCatalog).catch(() => setCatalog([]))
  }, [refreshConnectors, refreshComposioGateway])
  // SC3: when the daemon updates the state of a server it emits { type: 'connectors' } — the open page reloads the list
  useEffect(() => {
    if (connectorsTick > 0) void refreshInstalled()
  }, [connectorsTick])

  // the catalog model: the same rows and filters as today
  const staticReady = useMemo(
    () => new Set(connectors.filter((c) => c.clientRegistration === 'static' && c.hasStaticCredentials).map((c) => c.id)),
    [connectors]
  )
  const apps = useMemo(() => loadAppCatalog({ staticClientsReady: staticReady }), [staticReady])
  const catalogFilter: AppsFilter = seg === 'connectors' ? category : 'all'
  const model = useMemo(
    () => appsCatalogModel({ apps, connectors, composio, composioGateway, filter: catalogFilter, query, lang }),
    [apps, connectors, composio, composioGateway, catalogFilter, query, lang]
  )

  // the rows of «I tuoi»: connected connectors, MCP servers, plugins, skills
  const yourRows = useMemo(
    () => yourPlugins({
      connectedApps: model.connectedRows,
      composio,
      composioGateway,
      installed,
      skills,
      pluginSkills,
      agents,
      query: seg === 'connectors' ? '' : query
    }),
    [model, composio, composioGateway, installed, skills, agents, query, seg]
  )
  // the rows of «Collegati»: the same as «I tuoi», with the filters of the table
  const connectedRows = useMemo(
    () => connectedTable({ rows: yourRows, usage: usage ?? [], perms, filter: connFilter, onlyDaSistemare }),
    [yourRows, usage, perms, connFilter, onlyDaSistemare]
  )
  // the rows of the catalog: with a search or a filter it is ONE grid, otherwise the list
  const catalogList = model.grid ?? model.rows

  const flows = useConnectFlows(model.rows)

  // the rows of the skill catalog (the search above filters this too)
  const catalogRows = useMemo(() => {
    const found = searchSkillCatalog(catalog ?? [], query, lang)
    return skillCatFilter === 'all' ? found : found.filter((e) => e.category === skillCatFilter)
  }, [catalog, query, lang, skillCatFilter])
  const catalogEntrySel = catalogId !== null ? (catalog ?? []).find((e) => e.id === catalogId) ?? null : null

  // the point of a link is consumed HERE (once, at the opening)
  const pluginAt = useStore((s) => s.pluginAt)
  useEffect(() => {
    const at = pluginAt as PluginPoint | null
    if (!at) return
    useStore.setState({ pluginAt: null })
    if (at.kind === 'mcp') { setView('mcp'); setSeg('all') }
    else if (at.kind === 'skill-new') { setView('skill-new'); setSeg('skills') }
    else if (at.kind === 'segment') { setView('list'); setSeg(at.seg) }
    else if (at.kind === 'app') {
      setView('list'); setSeg('connectors')
      setCard({ appId: at.appId })
    }
    else if (at.kind === 'server') {
      setView('list')
      // the inner tab asked by the link (the Vault: «Account e bot»), otherwise Panoramica
      setCard({ serverId: at.serverId, ...(at.tab ? { tab: at.tab } : {}) })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pluginAt])

  /** The click on a row of «I tuoi»: every row opens its column. `tab` is the inner tab to open on — «Ricollega» and «Completa» lead where it is done, «Account e bot». */
  const openRow = (row: YourPluginRow, tab?: PluginCardTab): void => {
    const target = row.open
    if (target.kind === 'app') {
      setCard({ appId: target.appId, ...(tab ? { tab } : {}) })
    } else if (target.kind === 'server') {
      setCard({ serverId: target.serverId, ...(tab ? { tab } : {}) })
    } else if (target.kind === 'plugin') {
      // the plugin shows its pieces: the row leads to its main server when there is one, otherwise it stays in the list (honest)
      const sv = installed?.servers.find((s) => s.source?.kind === 'plugin' && s.source.plugin === target.name)
      if (sv) setCard({ serverId: sv.id })
    } else {
      setSkillDetail(target.folder)
    }
  }
  /**
   * V5: the «Riaccendi» of a row — the MCP server writes enabled (without
   * the reason of the switching off), the Composio connector the enabled of
   * the ENTRY, the library skill its own. The on/off switch lives in the
   * column of the plugin.
   */
  const toggleActive = (row: YourPluginRow, next: boolean): void => {
    const saveServer = (srv: McpServerInfo): void => {
      const { disabledReason: _r, ...rest } = srv
      void api.mcpSave(next ? { ...rest, enabled: true } : { ...rest, enabled: false, disabledReason: 'user' })
        .then(() => refreshInstalled())
        .catch(() => undefined)
    }
    const open = row.open
    if (open.kind === 'server') {
      const srv = installed?.servers.find((x) => x.id === open.serverId)
      if (srv) saveServer(srv)
    } else if (open.kind === 'app') {
      if (row.composioSlug) {
        void api.composioSetConnectorEnabled(row.composioSlug, next)
          .then(() => refreshComposio())
          .catch(() => undefined)
      } else {
        // a DIRECT connector: the switch is the one of its server
        const srv = installed?.servers.find((x) => x.catalogId === open.appId)
        if (srv) saveServer(srv)
      }
    } else if (open.kind === 'skill' && row.gray.strada === 'skill') {
      void api.skillsSetEnabled(open.folder, next)
        .then(() => reloadSkills())
        .catch(() => undefined)
    }
  }
  // the LIVE objects of the column (looked up at every render: the switches are seen)
  const cardApp = card?.appId ? model.rows.find((r) => r.app.id === card.appId) ?? null : null
  const cardServer = card?.serverId ? installed?.servers.find((s) => s.id === card.serverId) ?? null : null
  // the tabs on top: Tutto · Connettori · Skill · Collegati (with the count)
  const segments: Array<[PluginSegment, string]> = [
    ['all', t`Tutto`],
    ['connectors', t`Connettori`],
    ['skills', t`Skill`],
    ['connected', t`Collegati, ${yourRows.length}`]
  ]
  // the skills of «I tuoi»: the library's and the plugins'
  const skillRows = useMemo(() => yourRows.filter((r) => r.kind === 'skill'), [yourRows])

  /** «Indietro» of the inner pages: back to the list. */
  const backToList = { onClick: () => setView('list'), label: t`Torna ai plugin` }
  /** The shell of the three inner pages: reading width, the arrow that returns to the plugins. */
  const innerPage = (title: ReactNode, children: ReactNode, back = backToList): ReactNode => (
    <PageShell width="settings" testId="plugin-page" z={20} header={<PageHeader back={back} title={title} />} contentClassName="flex flex-col gap-5">
      {children}
    </PageShell>
  )

  // ---- the inner pages: the servers (form and import of today), the editor, the import ----
  if (view === 'api-reads') {
    return innerPage(<Trans>API di lettura</Trans>, <ApiReads />)
  }
  if (view === 'developers') {
    return innerPage(
      <Trans>Per sviluppatori</Trans>,
      <section id="plugin-advanced" data-testid="plugin-advanced" className="flex flex-col gap-block">
        <DevelopersContent scrollTo={null} />
        {/* the sentence of the most direct road */}
        <Text size="caption" tone="muted" shrink={false}>
          <Trans>Prima la strada più diretta. Per ogni servizio Homun usa, in quest'ordine: il server del fornitore, un server verificato nel computer isolato, e Composio solo per i servizi che non ne hanno uno.</Trans>
        </Text>
      </section>
    )
  }
  if (view === 'mcp') {
    return innerPage(<Trans>Server personalizzato</Trans>, <ManualServers />)
  }
  if (view === 'skill-new') {
    return innerPage(<Trans>Crea una skill</Trans>, <SkillEditor folder={null} page onDone={() => { reloadSkills() }} onCancel={() => setView('list')} />)
  }
  if (view === 'skill-import') {
    const rows = importRows ?? []
    const picked = rows.filter((r) => !r.existing && r.valid && importPicks[r.name] !== false)
    const payload = {
      picks: picked.map(({ name, sources }) => ({ name, sources })),
      mode: importMode,
      ...(importDirs.length ? { extraDirs: importDirs } : {})
    }
    return innerPage(
      <Trans>Importa skill</Trans>,
      <Stack gap="block" testId="plugin-skill-import">
        <Text><Trans>Cerco le skill delle altre app sul tuo Mac. Si importano solo file di testo: nessuno script viene eseguito.</Trans></Text>
        {importRows === null && <Text size="small" tone="muted" shrink={false}><Trans>cerco…</Trans></Text>}
        {importRows !== null && rows.length === 0 && (
          <EmptyState titolo={t`Nessuna skill trovata nelle altre app`} testId="plugin-skill-import-empty" />
        )}
        {rows.length > 0 && (
          <ListGroup
            titolo={t`Trovate, ${rows.length}`}
            testId="plugin-skill-import-list"
          >
            {rows.map((r) => (
              <ListRow
                key={r.name}
                testId="plugin-skill-import-row"
                titolo={r.name}
                sottotitolo={r.existing ? t`già presente` : !r.valid ? t`non valida` : `${t`Da ${r.sources.join(', ')}`}`}
                azione={(
                  <Switch
                    label={t`Importa ${r.name}`}
                    testId="plugin-skill-import-check"
                    checked={!r.existing && r.valid && importPicks[r.name] !== false}
                    disabled={r.existing || !r.valid}
                    onChange={(v) => setImportPicks({ ...importPicks, [r.name]: v })}
                  />
                )}
              />
            ))}
          </ListGroup>
        )}
        {/* the folder chosen by the user */}
        <Row>
          <Button
            variant="secondary"
            data-testid="plugin-skill-import-folder"
            onClick={async () => {
              const dir = await api.skillsImportPickFolder().catch(() => null)
              if (!dir) return
              const next = [...importDirs, { source: 'folder', dir }]
              setImportDirs(next)
              const scan = await api.skillsImportScan(next).catch(() => ({ rows: [] as never[] }))
              setImportRows(scan.rows)
            }}
          >
            <Trans>Scegli una cartella</Trans>
          </Button>
        </Row>
        {/* copy, or use the original folder (read only) */}
        <Stack gap="tight" testId="plugin-skill-import-mode">
          <Text size="label" tone="muted" shrink={false}><Trans>Come</Trans></Text>
          <ChoiceCards<'copy' | 'link'>
            label={t`Come importare`}
            value={importMode}
            onChange={setImportMode}
            options={[
              { value: 'copy', label: t`Copia nella libreria di Homun`, testId: 'plugin-skill-import-copy' },
              { value: 'link', label: t`Usa la cartella originale`, description: t`Sola lettura: cambia con l’originale`, testId: 'plugin-skill-import-link' }
            ]}
          />
        </Stack>
        <Text size="small" tone="muted" shrink={false}><Trans>Le skill arrivano spente. Per usarle, scegli i bot e accendile.</Trans></Text>
        <Row gap="tight" className="justify-end">
          <Button variant="ghost" onClick={() => { setView('list'); setSeg('skills'); setImportRows(null) }}>
            <Trans>Annulla</Trans>
          </Button>
          <Button
            disabled={picked.length === 0}
            data-testid="plugin-skill-import-apply"
            onClick={() => setReviewImport(true)}
          >
            {t`Importa ${picked.length}`}
          </Button>
        </Row>
        {reviewImport && (
          <SkillTransferDialog
            mode={importMode}
            names={picked.map(r => r.name)}
            localNames={picked.filter(r => r.sources.includes('folder')).map(r => r.name)}
            load={() => api.skillsImportPreview(payload)}
            confirm={async items => {
              const expected = importMode === 'copy' ? 'created' : 'linked'
              const picks = payload.picks.map(pick => ({
                ...pick, digest: items.find(item => item.name === pick.name)!.digest
              }))
              try {
                const out = await api.skillsImportApply({ ...payload, picks })
                const failed = picks.filter(pick => !out.some(row => row.name === pick.name && row.outcome === expected))
                if (failed.length) {
                  const names = failed.map(pick => pick.name).join(', ')
                  throw new Error(t`Importazione non completata per ${names}. Controlla la libreria prima di riprovare.`)
                }
              } catch (error) {
                void runImportScan()
                throw error
              } finally {
                reloadSkills()
              }
              setImportRows(null)
              setImportDirs([])
              setView('list')
              setSeg('skills')
            }}
            close={() => setReviewImport(false)}
          />
        )}
      </Stack>
    )
  }

  // ---- the page: header, bar with tabs and search, the segments ----
  const categoria: (c: AppCategoryId) => string = (c) => appCategoryLabel(c, lang)
  return (
    <>
    <ListPage
      testId="plugin-page"
      titolo={t`Plugin`}
      indietro={{ onClick: () => { setSkillsFilterAgent(null); setPluginOpen(false) }, label: t`Torna alla chat` }}
      azione={(
        // «Aggiungi» with its menu (the mockup's five roads, then the one that has no place in it: the read APIs). The menu pierces the drag strip: it is portalled
        <DropdownMenu open={addOpen} onOpenChange={setAddOpen}>
          <DropdownMenuTrigger asChild>
            <Button size="sm" className="no-drag" data-testid="plugin-add">
              <Trans>Aggiungi</Trans>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" data-testid="plugin-add-menu" className="w-60">
            <DropdownMenuItem data-testid="plugin-add-with-bot" onSelect={() => {
              setPluginOpen(false)
              setComposerPrefill(t`Crea una skill che `)
            }}>
              <Trans>Crea con il bot</Trans>
            </DropdownMenuItem>
            <DropdownMenuItem data-testid="plugin-add-skill-new" onSelect={() => setView('skill-new')}>
              <Trans>Crea una skill</Trans>
            </DropdownMenuItem>
            <DropdownMenuItem data-testid="plugin-add-skill-import" onSelect={() => { setView('skill-import'); void runImportScan() }}>
              <Trans>Importa da altre app</Trans>
            </DropdownMenuItem>
            <DropdownMenuItem data-testid="plugin-add-mcp" onSelect={() => setView('mcp')}>
              <Trans>Server personalizzato</Trans>
            </DropdownMenuItem>
            <DropdownMenuItem data-testid="plugin-add-marketplace" onSelect={() => setView('developers')}>
              <Trans>Per sviluppatori</Trans>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem data-testid="plugin-add-api" onSelect={() => setView('api-reads')}>
              <Trans>API di lettura</Trans>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      toolbar={(
        <PageToolbar
          ricerca={(
            // the tabs and the search always in the same place, whichever tab is chosen
            <Row gap="item" wrap className="min-w-0 flex-1">
              <div data-testid="plugin-segments" className="shrink-0">
                <UnderlineTabs<PluginSegment> tabs={segments} value={seg} onChange={setSeg} label={t`Visualizza`} />
              </div>
              <SearchField value={query} onChange={setQuery} placeholder={t`Cerca tra plugin e skill`} ariaLabel={t`Cerca tra plugin e skill`} testId="plugin-search" className="min-w-0 flex-1" />
            </Row>
          )}
          pillole={seg === 'connected' ? (
            // the roads of «Collegati» in ONE menu and «Da sistemare» as the switch with the count: the mockup does not show them, the bar keeps them
            <div className="flex shrink-0 items-center gap-2" data-testid="plugin-connected-filters" role="group" aria-label={t`Filtra per strada`}>
              <FilterChipsMenu<ConnectedFilter>
                label={t`Strada`}
                value={connFilter}
                options={[
                  { value: 'all', label: t`tutte` },
                  { value: 'direct', label: t`MCP diretto` },
                  { value: 'composio', label: t`Composio` },
                  { value: 'mac', label: t`Sul Mac` },
                  { value: 'box', label: t`Nel computer isolato` }
                ]}
                onSelect={(v) => { setConnFilter(v); setOnlyDaSistemare(false) }}
              />
              <FilterChipsInterruttore
                active={onlyDaSistemare}
                count={daSistemareCount(yourRows)}
                onToggle={() => setOnlyDaSistemare(!onlyDaSistemare)}
              >
                <Trans>Da sistemare</Trans>
              </FilterChipsInterruttore>
            </div>
          ) : undefined}
        />
      )}
      panel={(cardApp ?? cardServer) && card ? (
        // the list stays beside the column: each plugin gets a column of its own, or what you are
        // typing (a key, a removal to confirm) would pass from one plugin to the next
        <PluginCard
          key={card.serverId ?? `app:${card.appId}`}
          app={cardApp ? { row: cardApp } : undefined}
          server={cardServer ?? undefined}
          initialTab={card.tab}
          directEnabledFor={cardApp?.app.directId ? installed?.servers.find((s) => s.id === cardApp.app.directId)?.enabledFor ?? null : null}
          onConnect={cardApp ? (r) => { setCard(null); void flows.connect(r) } : undefined}
          onClose={() => setCard(null)}
          onChanged={() => { void refreshConnectors(); void refreshComposioGateway(); void refreshInstalled(); reloadSkills() }}
        />
      ) : undefined}
      contentClassName="flex flex-col gap-5"
    >
      {/* --- TUTTO: I tuoi · Consigliati --- */}
      {seg === 'all' && (
        <>
          <ListGroup
            inset
            titolo={<Trans>I tuoi</Trans>}
            azione={<Button variant="ghost" size="sm" onClick={() => setSeg('connected')}><Trans>Vedi i collegati</Trans><Icon icon={ChevronRight} /></Button>}
            testId="plugin-yours"
          >
            {yourRows.length === 0 ? (
              <Text size="small" tone="muted" shrink={false} className="px-3">
                <Trans>Nulla di collegato: comincia dai consigliati qui sotto.</Trans>
              </Text>
            ) : (
              yourRows.map((row) => (
                <YourRow key={row.key} row={row} lang={lang} onOpen={openRow} onToggleActive={toggleActive} />
              ))
            )}
          </ListGroup>

          {model.featured.length > 0 && !query && (
            <ListGroup inset titolo={<Trans>Consigliati per il tuo lavoro</Trans>}>
              {model.featured.map((r) => (
                <CatalogAppRow key={r.app.id} row={r} flows={flows} onOpen={(x) => setCard({ appId: x.app.id })} />
              ))}
            </ListGroup>
          )}
        </>
      )}

      {/* --- CONNETTORI: the catalog of today (rows and flows reused), the categories as a segmented filter --- */}
      {seg === 'connectors' && (
        <Stack gap="block" testId="plugin-connectors">
          <Row wrap className="min-w-0">
            <SegmentedFit<AppsFilter>
              more={t`Altro`}
              label={t`Categorie`}
              value={category}
              onChange={setCategory}
              testId="plugin-connector-filters"
              options={[
                { value: 'all', label: t`Tutte`, testId: 'plugin-category-all' },
                ...model.categoriesPresent.map((c) => ({ value: c as AppsFilter, label: categoria(c), testId: `plugin-category-${c}` }))
              ]}
            />
          </Row>
          {catalogList.length > 0 ? (
            <ListGroup inset>
              {catalogList.map((r) => (
                <CatalogAppRow key={r.app.id} row={r} flows={flows} onOpen={(x) => setCard({ appId: x.app.id })} />
              ))}
            </ListGroup>
          ) : (
            <Text size="small" tone="muted" shrink={false}><Trans>Nessuna app trovata. Prova con un altro nome.</Trans></Text>
          )}
        </Stack>
      )}

      {/* --- SKILL: the library and the plugins' skills (discreet, on top), then the catalog with its categories --- */}
      {seg === 'skills' && (
        <Stack gap="block" testId="plugin-skills">
          {skillsFilterAgent && (
            // the per-bot filter that comes from the panel: a pill that goes away
            <Row>
              <Button variant="secondary" size="sm" onClick={() => setSkillsFilterAgent(null)} data-testid="plugin-skills-agent">
                {agents.find((a) => a.id === skillsFilterAgent)?.name ?? skillsFilterAgent}
                <Icon icon={X} />
              </Button>
            </Row>
          )}
          {skillRows.length > 0 && (
            <ListGroup inset titolo={<Trans>I tuoi</Trans>}>
              {skillRows.map((row) => (
                <YourRow key={row.key} row={row} lang={lang} onOpen={openRow} onToggleActive={toggleActive} />
              ))}
            </ListGroup>
          )}
          {skillRows.length === 0 && (
            <Text size="small" tone="muted" shrink={false}><Trans>Nessuna skill. Creane una, importala, o chiedi a un bot di salvarne una.</Trans></Text>
          )}
          <Stack gap="block" testId="plugin-skills-catalog">
            <Row wrap className="min-w-0">
              <SegmentedFit<'all' | SkillCategoryId>
                more={t`Altro`}
                label={t`Categorie`}
                value={skillCatFilter}
                onChange={setSkillCatFilter}
                testId="plugin-skill-filters"
                options={[
                  { value: 'all', label: t`Tutte`, testId: 'plugin-skill-category-all' },
                  ...SKILL_CATEGORIES.map((c) => ({ value: c, label: skillCategoryLabel(c, lang), testId: `plugin-skill-category-${c}` }))
                ]}
              />
            </Row>
            {catalogRows.length === 0
              ? <Text size="small" tone="muted" shrink={false}><Trans>Nessuna skill trovata</Trans></Text>
              : (
                <ListGroup inset>
                  {catalogRows.map((entry) => {
                    const state = skillCatalogInstallState(entry, skills ?? [])
                    return (
                      <ListRow
                        key={entry.id}
                        testId={`plugin-catalog-${entry.id}`}
                        titolo={humanize(entry.id)}
                        sottotitolo={skillCatalogDescription(entry, lang)}
                        onClick={() => setCatalogId(entry.id)}
                        azione={state === 'installed'
                          ? <Text as="span" size="small" tone="muted" shrink={false}><Trans>Aggiunta</Trans></Text>
                          : state === 'update'
                            ? (
                              <Row gap="tight">
                                <Text as="span" size="small" tone="waiting" shrink={false}><Trans>Aggiornamento disponibile</Trans></Text>
                                <Button variant="secondary" size="sm" aria-label={t`Aggiorna ${humanize(entry.id)}`}><Trans>Aggiorna</Trans></Button>
                              </Row>
                            )
                            : <Button variant="secondary" size="sm" aria-label={t`Aggiungi ${humanize(entry.id)}`}><Trans>Aggiungi</Trans></Button>}
                      />
                    )
                  })}
                </ListGroup>
              )}
          </Stack>
        </Stack>
      )}

      {/* --- COLLEGATI: the table --- */}
      {seg === 'connected' && (
        <Stack gap="block" testId="plugin-connected">
          <DataTable<ConnectedTableRow>
            columns={connectedColumns(lang, connectedRows)}
            rows={connectedRows}
            rowKey={(r) => r.row.key}
            onRowClick={(r) => openRow(r.row)}
            rowTestId={(r) => `plugin-connected-row-${r.row.key}`}
            testId="plugin-connected-table"
            empty={<Text size="small" tone="muted" shrink={false}><Trans>Nessun collegamento con questi filtri.</Trans></Text>}
          />
        </Stack>
      )}

    </ListPage>
      {/* the sheets of the skills (the editor of a library skill, the read-only detail of a plugin's one, the preview of a catalog entry): OUTSIDE the shell — a fixed overlay must not live inside the page's container */}
      {skillDetail !== null && (
        <div className="no-drag fixed inset-0 z-50 grid place-items-center bg-foreground/20 p-4" onClick={() => setSkillDetail(null)}>
          <div className="@container max-h-[85vh] w-full max-w-reading overflow-y-auto scroll-thin rounded-surface bg-card p-6 shadow-soft" onClick={(e) => e.stopPropagation()} data-testid="plugin-skill-detail">
            {(pluginSkills ?? []).some((g) => g.skills.some((x) => x.name === skillDetail))
              ? <PluginDetail name={skillDetail} plugins={pluginSkills ?? []} onClose={() => setSkillDetail(null)} />
              : <SkillEditor folder={skillDetail} onDone={() => reloadSkills()} onCancel={() => setSkillDetail(null)} embedded />}
          </div>
        </div>
      )}
      {catalogEntrySel && (
        <div className="no-drag fixed inset-0 z-50 grid place-items-center bg-foreground/20 p-4" onClick={() => setCatalogId(null)}>
          <div className="@container max-h-[85vh] w-full max-w-reading overflow-y-auto scroll-thin rounded-surface bg-card p-6 shadow-soft" onClick={(e) => e.stopPropagation()} data-testid="plugin-skill-catalog-preview">
            <CatalogPreview
              entry={catalogEntrySel}
              state={skillCatalogInstallState(catalogEntrySel, skills ?? [])}
              installedFolder={(skills ?? []).find((x) => x.origin?.catalogId === catalogEntrySel.id)?.folder ?? null}
              onClose={() => setCatalogId(null)}
              onChanged={() => reloadSkills()}
            />
          </div>
        </div>
      )}
    </>
  )
}

/** The label of a skill catalog category (the words of the catalog, in the active language). */
function skillCategoryLabel(c: SkillCategoryId, lang: 'it' | 'en'): string {
  return SKILL_CATEGORY_LABELS[c][lang]
}

/** «oggi», «questa settimana», the day, or «mai»: the hour and the count are in the tip. */
function useBriefOf(usage: { last: number; week: number } | null): string {
  if (!usage) return i18n._(msg`mai`)
  const last = new Date(usage.last)
  if (last.toDateString() === new Date().toDateString()) return i18n._(msg`oggi`)
  return usage.week > 0 ? i18n._(msg`questa settimana`) : last.toLocaleDateString()
}

/** «oggi 9:12 · 48 questa settimana» (or «mai»). */
function useFullOf(usage: { last: number; week: number } | null): string {
  if (!usage) return i18n._(msg`mai`)
  const d = new Date(usage.last)
  const today = new Date()
  const sameDay = d.toDateString() === today.toDateString()
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  const when = sameDay ? `${i18n._(msg`oggi`)} ${time}` : d.toLocaleDateString()
  return `${when} · ${usage.week} ${i18n._(msg`questa settimana`)}`
}

/**
 * The mark of a plugin row: the repo file looked up BY NAME (servers and
 * plugins do not declare one: «Mattermost» → mattermost.svg), otherwise the
 * logo the catalog declares or the initial. The size is given by whoever
 * renders it — 32 in the rows.
 */
function RowLogo({ row, name, className }: { row: Pick<YourPluginRow, 'kind' | 'name' | 'logo'>; name: string; className: string }): ReactNode {
  const url = row.kind === 'server' || row.kind === 'plugin' ? logoUrlForName(row.name) : null
  if (url) return <img src={url} alt="" className={`${LOGO_CLASS} ${className}`} />
  return <AppLogo logo={row.logo} name={name} className={className} />
}

/**
 * A row of «I tuoi»: the mark at 32, the name (verified when it is), the
 * line «state, bots» — red when it does not work — and on the right the
 * action the state proposes («Riaccendi», «Ricollega», «Completa», «Vedi
 * perché») or the way into the column. The on/off switch lives in the
 * column: from the list nothing gets easier than today. «All the bots» is
 * said, as the mockup does; the bots are named only when the access is
 * restricted («solo Ricerca, Scrittura», or «nessun bot»).
 */
function YourRow({ row, lang, onOpen, onToggleActive }: {
  row: YourPluginRow
  lang: 'it' | 'en'
  /** opens the column; `tab` the inner tab («Ricollega» and «Completa» lead to «Account e bot») */
  onOpen(row: YourPluginRow, tab?: PluginCardTab): void
  onToggleActive(row: YourPluginRow, next: boolean): void
}): ReactNode {
  const { t } = useLingui()
  const st = stateLabelOf(row.state, lang)
  const shown = row.kind === 'skill' ? humanizeSkillName(row.name) : row.name
  // the bots are named only when the access is restricted
  const bots = row.bots.all ? t`tutti i bot`
    : row.bots.names.length === 0 ? t`nessun bot`
    : row.bots.extra > 0 ? t`solo ${row.bots.names.join(', ')} +${row.bots.extra}`
    : t`solo ${row.bots.names.join(', ')}`
  const line = `${capitalized(st.label)}, ${bots}`
  // the state in red only when it does not work; switched off is neutral
  const tone = row.state === 'off-user' ? 'muted' : row.state === 'active' ? 'normal' : 'destructive'
  const actionLabel = st.action === 'why' ? t`Vedi perché` : st.action === 'reconnect' ? t`Ricollega` : st.action === 'setup' ? t`Completa` : st.action === 'reenable' ? t`Riaccendi` : ''
  const onAction = (e: React.MouseEvent): void => {
    e.stopPropagation()
    if (st.action === 'reenable') onToggleActive(row, true)
    else if (st.action === 'reconnect' || st.action === 'setup') onOpen(row, 'accounts')
    else onOpen(row)
  }
  return (
    <ListRow
      segno={<RowLogo row={row} name={shown} className="size-8 text-body" />}
      titolo={(
        <>
          {shown}
          {row.verified && (
            // the mark of the first-party road (PL4): a small grey word with the icon
            <Text as="span" size="caption" tone="muted" shrink={false} className="ml-2 inline-flex items-center gap-1 align-middle" title={t`verificato`}>
              <Icon icon={BadgeCheck} /><Trans>verificato</Trans>
            </Text>
          )}
        </>
      )}
      sottotitolo={(
        <Text as="span" size="inherit" tone={tone} {...(row.state !== 'active' ? { testId: `plugin-state-${row.key}` } : {})}>{line}</Text>
      )}
      onClick={() => onOpen(row)}
      testId={`plugin-row-${row.key}`}
      azione={st.action !== null ? (
        <Button variant="ghost" size="sm" data-testid={`plugin-action-${row.key}`} onClick={onAction}>
          <Text as="span" tone="primary">{actionLabel}</Text>
        </Button>
      ) : (
        <Icon icon={ChevronRight} className="text-muted-foreground" />
      )}
    />
  )
}
