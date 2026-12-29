// The plugin's column (mockups approved on 29 December 2026): what opens on the RIGHT of the Plugins page
// when a row is chosen — whose account it is and the switch, what is wrong with its command, then
// «Panoramica · Permessi · Account e bot». The choices write the per-tool rules that already exist
// (always_allow / needs_approval / blocked); the tools of the fixed set (sends, payments) show the lock and
// never offer «Sempre». Nothing made up: a field the data does not have is not shown.
import { useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react'
import { useLingui, Plural, Trans } from '@lingui/react/macro'
import { msg } from '@lingui/core/macro'
import { Lock } from 'lucide-react'
import { api, useStore, type PluginCardTab } from '../store'
import { formatDate, i18n } from '../lib/i18n'
import type { McpServerInfo, McpServerSetupSpec, PermissionMode, PermissionsConfig, ConnectorInfo } from '../../../shared/types'
import type { CatalogRowView } from '../lib/apps-view'
import { stateLabelOf, stradaOfServer, pluginStateOfServer, type PluginStrada } from '../lib/plugins-view'
import { classifyPluginTool, type FixedAskKind, type ToolGroup } from '../../../shared/tool-classify'
import { changePermissions, toolModeInForce, type PermissionsChange } from '../../../shared/permissions-tools'
import { serverCommandLine } from '../lib/mcp-row'
// the STABLE prefix of the tools (mcp__<toolSlug>__…): the same point the system reads (pure module of main/mcp)
import { toolSlugOf } from '../../../main/mcp/slug'
// the name and the description without the internal prefix [MCP:<name>] (mcpToolPresentation, the UI's single function)
import { mcpToolPresentation, readableToolName } from '../../../shared/tool-names'
import { gatewayAccountRows } from '../lib/apps-view'
import { logoUrlForName, LOGO_CLASS } from '../lib/app-logos'
import { useBotInfo } from '../bot/use-bot'
import { DetailColumn } from './ui/detail-column'
// PP2: the secret changes where the server lives — the «Account» rows and the «secret variables»
import { ServerAccountRow, accountTitleOf } from './plugin/ServerSecretRows'
import { ServerSetupAccount } from './plugin/server-setup-account'
import { SECRET_EDIT_INITIAL, accountKindOf, secretEditReducer, type SecretEditState, type ServerSecretNames } from '../lib/plugin-secret'
import { AppLogo } from './ui/app-logo'
import { Avatar } from './ui/avatar'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './ui/dropdown-menu'
import { Ellipsis, Plug } from './ui/glyphs'
import { Icon } from './ui/icon'
import { Row } from './ui/row'
import { PanelAlert, PanelButton, PanelFacts, PanelIcon, PanelItem, PanelPin, PanelSection, PanelSegments, PanelSelect, PanelWaiting } from './ui/side-panel'
import { Stack } from './ui/stack'
import { Switch } from './ui/switch'
import { Text } from './ui/text'
import { GatewayAccountsSection } from './plugin/gateway-accounts'
// X2: the error of the last test is shown cut at 300
import { clipErrorText } from '../../../main/mcp/error-category'

/** The active language. */
function uiLang(): 'it' | 'en' {
  return i18n.locale === 'en' ? 'en' : 'it'
}

/** A tool as the column shows it. */
interface CardTool {
  full: string
  name: string
  description: string
  group: ToolGroup
  fixedAsk: FixedAskKind | null
  declaredMode?: PermissionMode | null
}

/** The initial data (for the tests without effects; in the product it comes from the api). */
export interface PluginCardInitial {
  tools?: Array<{ name: string; description: string; annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; openWorldHint?: boolean }; declaredMode?: PermissionMode | null }>
  permissions?: PermissionsConfig
  /** the tools whose last choice was not written */
  unsaved?: string[]
  /** PP2: the NAMES of the servers' secrets (mcp:secret-names), by id */
  secretNames?: Record<string, ServerSecretNames>
  /** PP2: the starting state of the secret editor (to render the open field in the tests) */
  secretEdit?: SecretEditState
  /** the inner tab to open on (in the tests without clicks) */
  tab?: PluginCardTab
  /** the confirmation of «Rimuovi» already open (to render «Rimuovi davvero» in the tests) */
  confirmRemove?: boolean
  setupSpec?: McpServerSetupSpec | null
  /** «Dettagli» already open */
  details?: boolean
}

export function PluginCard({ app, server, initial, initialTab, directEnabledFor, onConnect, onClose, onChanged }: {
  /** the catalog connector (direct or Composio) */
  app?: { row: CatalogRowView }
  /** the installed MCP server (manual, registry, npm, plugin) */
  server?: McpServerInfo
  initial?: PluginCardInitial
  /** the enabledFor of the direct server (from the page, for the per-bot switches) */
  directEnabledFor?: string[] | null
  /** the inner tab to open on (the Vault's link asks for «Account e bot») */
  initialTab?: PluginCardTab
  /** connects on the first road available (apps:connect proposes it) */
  onConnect?(row: CatalogRowView): void
  onClose(): void
  onChanged(): void
}): ReactNode {
  const { t } = useLingui()
  const lang = uiLang()
  const agents = useStore((s) => s.agents)
  const connectors = useStore((s) => s.connectors)
  const composio = useStore((s) => s.composio)
  const composioGateway = useStore((s) => s.composioGateway)
  // PL7: «da completare» opens where it is completed («Account e bot»)
  const [tab, setTab] = useState<PluginCardTab>(initialTab ?? initial?.tab ?? (server && pluginStateOfServer(server) === 'setup' ? 'accounts' : 'overview'))
  const [tools, setTools] = useState<CardTool[] | null>(initial?.tools ? toolsOf(initial.tools, server) : null)
  const [perms, setPerms] = useState<PermissionsConfig | null>(initial?.permissions ?? null)
  /** the tools whose last choice was not written */
  const [unsaved, setUnsaved] = useState<string[]>(initial?.unsaved ?? [])
  const lastChange = useRef(0)
  const lastOfTool = useRef(new Map<string, number>())
  /** the rules as the engine last gave them */
  const confirmed = useRef<PermissionsConfig | null>(initial?.permissions ?? null)
  const [confirmRemove, setConfirmRemove] = useState(initial?.confirmRemove ?? false)
  // PP2: the secret editor (pure reducer: the value does not stay after saving) and the NAMES of the saved secrets
  const [secretEdit, dispatchSecret] = useReducer(secretEditReducer, initial?.secretEdit ?? SECRET_EDIT_INITIAL)
  const [secretNames, setSecretNames] = useState<Record<string, ServerSecretNames> | null>(initial?.secretNames ?? null)

  const isServer = server !== undefined
  const name = isServer ? server.name : app!.row.app.name
  const logoUrl = isServer ? logoUrlForName(server.name) : null
  const logo = app?.row.app.logo
  const mark = logoUrl ? <img src={logoUrl} alt="" className={`${LOGO_CLASS} size-5`} />
    : logo ? <AppLogo logo={logo} name={name} className="size-5" />
      : <Icon icon={Plug} className="size-5 shrink-0 text-muted-foreground" />

  // the facts of Panoramica: honest, only what is there
  const directConnector = !isServer && app!.row.app.directId ? connectors.find((c) => c.id === app!.row.app.directId) ?? null : null
  const gatewayApp = !isServer && app!.row.app.composioSlug
    ? composioGateway?.connected.find((a) => a.slug === app!.row.app.composioSlug) ?? null
    : null
  const keyApp = !isServer && app!.row.app.composioSlug
    ? composio?.connected.find((a) => a.slug === app!.row.app.composioSlug) ?? null
    : null

  // the tools, with what the engine knows of each
  useEffect(() => {
    let alive = true
    if (initial?.tools || initial?.permissions) return
    void api.getPermissions().then((p) => { if (alive) { confirmed.current ??= p; setPerms((now) => now ?? p) } }).catch(() => undefined)
    // a direct connector lives in a server with its own id; the actions of Composio have no list of their own
    const from = server?.id ?? (app!.row.app.via === 'direct' && app!.row.connected === 'connected' ? app!.row.app.directId : undefined)
    if (!from) { setTools([]); return }
    void api.mcpTools(from)
      .then((list) => { if (alive) setTools(toolsOf(list, server)) })
      .catch(() => { if (alive) setTools([]) })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [server?.id, server?.needsAuth]) // PL7: the tools are read again when the server connects («Completa»)

  // PP2: the NAMES of the secrets (never the values) come from the daemon; if they do not, the row trusts the config
  const reloadSecretNames = (): void => {
    void api.mcpSecretNames()
      .then((list) => setSecretNames(Object.fromEntries(list.map((n) => [n.id, n]))))
      .catch(() => setSecretNames({}))
  }
  useEffect(() => {
    if (initial?.secretNames) return
    reloadSecretNames()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [server?.id])

  const groups = useMemo(() => groupTools(tools ?? []), [tools])

  /** Only the tools just chosen are sent: a rule written elsewhere meanwhile stays. The last answer is the one shown. */
  const change = (rules: NonNullable<PermissionsChange['rules']>): void => {
    if (!rules.length) return
    const mine = ++lastChange.current
    const names = rules.map((r) => r.tool)
    for (const n of names) lastOfTool.current.set(n, mine)
    setUnsaved((all) => all.filter((n) => !names.includes(n)))
    setPerms((now) => now && changePermissions(now, { rules }))
    void api.changePermissions({ rules }).then((next) => {
      confirmed.current = next
      if (mine === lastChange.current) setPerms(next)
      onChanged()
    }, async () => {
      setUnsaved((all) => [...all, ...names.filter((n) => lastOfTool.current.get(n) === mine)])
      const now = await api.getPermissions().catch(() => confirmed.current)
      // an answer that arrives late says nothing about the choices made after it
      if (mine !== lastChange.current) return
      confirmed.current = now
      setPerms(now)
    })
  }
  const setRule = (full: string, mode: PermissionsConfig['default']): void => change([{ tool: full, pattern: '*', mode }])
  /** The choice of the GROUP selector: it holds for ALL the tools of the group. A4: «Sempre» cannot be chosen for the fixed set (the daemon refuses it) — those tools stay at «Chiedi»; «Chiedi» and «Blocca» hold for them too. */
  const setGroupRule = (group: ToolGroup, mode: PermissionsConfig['default']): void => {
    change((tools ?? []).filter((x) => x.group === group && !(x.fixedAsk && mode === 'always_allow'))
      .map((x) => ({ tool: x.full, pattern: '*', mode })))
  }

  const state = isServer
    ? stateLabelOf(pluginStateOfServer(server), lang)
    : stateLabelOf(app!.row.connected === 'reconnect' ? 'expired' : 'active', lang)

  /** V4: Riaccendi — the server switched off NOT by the user turns back on and the U5 test of mcp:save starts (if it fails the server stays ON with «non parte · Vedi perché»: it does not switch itself off again). */
  const reenableServer = (): void => {
    if (!server) return
    const { disabledReason: _r, ...rest } = server
    void api.mcpSave({ ...rest, enabled: true }).then(() => onChanged()).catch(() => undefined)
  }

  // ---- V5: the «Acceso» switch ----
  // MCP server: writes enabled — OFF writes disabledReason 'user' (the user's word: migrations and repairs do not touch it), ON removes the reason and starts the U5 test of mcp:save. Composio connector: the enabled of the ENTRY, without unlinking the account.
  const composioSlug = !isServer && app!.row.app.composioSlug ? app!.row.app.composioSlug : null
  const composioDisabled = new Set(composio?.disabled ?? [])
  const activeChecked = isServer
    ? server.enabled !== false
    : composioSlug !== null
      ? !composioDisabled.has(composioSlug)
      : null
  const setActive = (next: boolean): void => {
    if (isServer) {
      const { disabledReason: _r, ...rest } = server
      void api.mcpSave(next ? { ...rest, enabled: true } : { ...rest, enabled: false, disabledReason: 'user' })
        .then(() => onChanged())
        .catch(() => undefined)
    } else if (composioSlug !== null) {
      void api.composioSetConnectorEnabled(composioSlug, next).then(() => onChanged()).catch(() => undefined)
    }
  }

  // the state in words ONLY when it is not fine, with the reason (the error of the last test, as it is — cut)
  const serverState = isServer ? pluginStateOfServer(server) : 'active'
  const why = isServer && serverState === 'broken' && server.stateError ? clipErrorText(server.stateError) : ''
  // the outcome of «Prova la connessione» (the ⋯ menu): it stays until the next one
  const [lastTest, setLastTest] = useState<{ ok: boolean; tools?: string[]; error?: string } | null>(null)
  const runTest = (): void => {
    if (!server) return
    void api.mcpTest(server.id)
      .then((r) => { setLastTest({ ok: r.ok, tools: r.tools, error: r.error }); onChanged() })
      .catch((e) => { setLastTest({ ok: false, error: e instanceof Error ? e.message : String(e) }) })
  }
  const canReconnect = isServer
    ? server.auth?.kind === 'oauth' || server.needsReauth === true
    : app!.row.connected === 'reconnect' && onConnect !== undefined
  const reconnect = (): void => {
    if (isServer) void api.connectorsReconnectServer(server.id).then(() => onChanged()).catch(() => undefined)
    else if (onConnect) onConnect(app!.row)
  }
  /** Rimuovi / Scollega: the right road for each kind of plugin (with the confirmation: `confirmRemove`). */
  const remove = async (): Promise<void> => {
    if (isServer) {
      if (server.catalogId || server.source) await api.connectorsUninstallServer(server.id).catch(() => undefined)
      else await api.mcpDelete(server.id).catch(() => undefined)
    } else if (gatewayApp) {
      await api.composioGatewayRemove(app!.row.app.composioSlug!).catch(() => undefined)
    } else if (keyApp) {
      await api.composioDisconnect(app!.row.app.composioSlug!).catch(() => undefined)
    } else if (app!.row.app.directId) {
      await api.connectorsDisconnect(app!.row.app.directId).catch(() => undefined)
    }
    onChanged()
    onClose()
  }
  const reenable = isServer && state.action === 'reenable'
  const showToggle = activeChecked !== null && !reenable
  const removeLabel = confirmRemove
    ? (isServer ? <Trans>Rimuovi davvero</Trans> : <Trans>Scollega davvero</Trans>)
    : (isServer ? <Trans>Rimuovi</Trans> : <Trans>Scollega</Trans>)
  const account = isServer ? accountTitleOf(server, secretNames?.[server.id] ?? null)
    : gatewayApp ? gatewayAccountRows(gatewayApp).map((a) => a.email ?? a.alias).join(', ') || gatewayApp.email || t`con il tuo account`
      : keyApp ? t`con la chiave di progetto` : t`con il tuo account`
  const noAccount = isServer && accountKindOf(server, secretNames?.[server.id] ?? null) === 'none'
  const kind = isServer ? t`Server MCP` : t`Connettore`
  // who it is in one grey line: the kind, then whose account, or where it runs when there is none
  const how = noAccount ? (inBox(server) ? t`nel computer isolato` : t`sul tuo Mac`)
    : isServer || keyApp ? account : t`con il tuo account`
  const enabledFor = (isServer ? server.enabledFor : app!.row.app.via === 'direct' ? directEnabledFor : keyApp?.enabledFor) ?? ['*']
  const connected = isServer || app!.row.connected !== null
  const facts = [
    { label: t`Tipo`, value: kind },
    connected && { label: t`Account`, value: sentence(account) },
    connected && { label: t`Bot`, value: enabledFor.includes('*') ? t`Tutti` : agents.filter((a) => enabledFor.includes(a.id)).map((a) => a.name).join(', ') || t`Nessuno` },
    isServer && server.firstOkAt !== undefined && { label: t`Collegato`, value: t`dal ${sinceDay(server.firstOkAt)}` }
  ]
  const [details, setDetails] = useState(initial?.details ?? false)
  const expired = serverState === 'expired' || app?.row.connected === 'reconnect'
  const askRemove = (): void => { setTab('accounts'); setConfirmRemove(true) }

  return (
    <DetailColumn titolo={name} chiudi={t`Chiudi la colonna`} onClose={onClose} testId="plugin-card" end={connected && (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <PanelIcon icon={Ellipsis} label={t`Altre azioni`} testId="plugin-card-menu-trigger" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" aria-label={t`Altre azioni`} data-testid="plugin-card-menu">
          {isServer && <DropdownMenuItem data-testid="plugin-card-test" onSelect={runTest}><Trans>Prova la connessione</Trans></DropdownMenuItem>}
          {canReconnect && <DropdownMenuItem data-testid="plugin-card-reconnect" onSelect={reconnect}><Trans>Ricollega</Trans></DropdownMenuItem>}
          <DropdownMenuItem variant="destructive" data-testid="plugin-card-remove" onSelect={askRemove}>{isServer ? <Trans>Rimuovi</Trans> : <Trans>Scollega</Trans>}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    )}>
      <PanelPin>
        <Row gap="tight" testId="plugin-card-head">
          {mark}
          <Text tone="muted" truncate className="flex-1" data-testid="plugin-card-gray">{kind}, {how}</Text>
          {/* PL4: not connected — «Connetti» proposes the FIRST road available */}
          {!isServer && app!.row.connected === null && onConnect && (
            <PanelButton data-testid={`plugin-card-connect-${app!.row.app.id}`} onClick={() => onConnect(app!.row)}><Trans>Connetti</Trans></PanelButton>
          )}
          {showToggle && <Switch checked={activeChecked} onChange={setActive} label={t`Acceso`} testId="plugin-card-active" />}
        </Row>
        {expired ? (
          <PanelAlert tone="bad" testId="plugin-card-state" end={canReconnect && <PanelButton data-testid="plugin-card-reconnect-now" onClick={reconnect}><Trans>Ricollega</Trans></PanelButton>}>
            <Trans>Il collegamento è scaduto</Trans>
          </PanelAlert>
        ) : reenable ? (
          // V4: switched off by Homun → «Riaccendi», which turns on and tests
          <PanelAlert tone="care" testId="plugin-card-state" end={<PanelButton data-testid="plugin-card-reenable" onClick={reenableServer}><Trans>Riaccendi</Trans></PanelButton>}>{sentence(state.label)}</PanelAlert>
        ) : serverState === 'setup' ? (
          <PanelAlert tone="care" testId="plugin-card-state" end={tab !== 'accounts' && <PanelButton onClick={() => setTab('accounts')}><Trans>Completa</Trans></PanelButton>}>{sentence(state.label)}</PanelAlert>
        ) : (serverState === 'broken' || serverState === 'invalid') && (
          <PanelAlert tone="bad" testId="plugin-card-state" end={<PanelButton data-testid="plugin-card-retry" onClick={runTest}><Trans>Riprova</Trans></PanelButton>}>
            {sentence(state.label)}{why !== '' && <Text size="small" tone="muted" shrink={false} data-testid="plugin-card-why">{why}</Text>}
          </PanelAlert>
        )}
        {lastTest !== null && (lastTest.ok || why === '') && (
          <PanelAlert tone={lastTest.ok ? 'plain' : 'bad'} {...(lastTest.ok ? { sign: 'done' as const } : {})} testId="plugin-card-test-result">
            {lastTest.ok ? <Plural value={(lastTest.tools ?? []).length} one="Collegato, # strumento" other="Collegato, # strumenti" /> : clipErrorText(lastTest.error ?? '')}
          </PanelAlert>
        )}
        <PanelSegments<PluginCardTab> tabs label={t`Schede del plugin`} testId="plugin-card-tabs" value={tab} onChange={setTab}
          options={[{ value: 'overview', label: t`Panoramica` }, { value: 'permissions', label: t`Permessi` }, { value: 'accounts', label: t`Account e bot` }]} />
      </PanelPin>

      {/* the panels are ALL in the DOM (hidden when inactive): the probes open the tab with a click, the tests read without clicking */}
      <Stack gap="tight" hidden={tab !== 'overview'} testId="plugin-overview">
        <PanelFacts flat rows={facts} />
        <PanelSection title={<Trans>Dettagli</Trans>} open={details} onToggle={() => setDetails(!details)} testId="plugin-overview-details">
          <PanelFacts flat rows={detailFacts({ app: app?.row, server, directConnector })} />
        </PanelSection>
      </Stack>

      {/* a section per kind, a choice per tool */}
      <Stack gap="block" hidden={tab !== 'permissions'} testId="plugin-permissions">
        {tools === null && <PanelWaiting label={t`caricamento…`} />}
        {tools !== null && tools.length === 0 && <Text tone="muted"><Trans>Nessuno strumento elencato.</Trans></Text>}
        {unsaved.length > 0 && <PanelAlert tone="bad"><Trans>Scelta non salvata. Riprova.</Trans></PanelAlert>}
        {(['read', 'write', 'other'] as const).map((g) => {
          const list = groups[g]
          if (list.length === 0) return null
          const label = g === 'read' ? t`Sola lettura` : g === 'write' ? t`Scrittura` : t`Altro`
          return (
            <PanelSection
              key={g}
              testId={`plugin-group-${g}`}
              title={<span data-testid={`plugin-group-head-${g}`}>{label} · {list.length}</span>}
              end={(
                <GroupSelect
                  testid={`plugin-group-select-${g}`}
                  label={label}
                  fixed={list.every((x) => x.fixedAsk !== null)}
                  value={groupValueOf(perms, list)}
                  onChange={(mode) => setGroupRule(g, mode)}
                />
              )}
            >
              {list.map((tool) => (
                <PanelItem
                  key={tool.full}
                  testId={`plugin-tool-${tool.name}`}
                  hint={tool.description ? `${tool.name}: ${tool.description}` : tool.name}
                  name={(
                    <>
                      {readableToolName(tool.name)}
                      {tool.fixedAsk && <Icon icon={Lock} className="ml-1 inline-flex size-4 align-text-bottom text-muted-foreground" aria-label={t`azione dell'insieme fisso: chiede sempre`} />}
                    </>
                  )}
                  end={(
                    <GroupSelect
                      testid={`plugin-tool-select-${tool.name}`}
                      label={readableToolName(tool.name)}
                      fixed={tool.fixedAsk !== null}
                      value={perms ? toolModeInForce(perms, tool.full, tool.declaredMode) : 'needs_approval'}
                      onChange={(mode) => setRule(tool.full, mode)}
                    />
                  )}
                />
              ))}
            </PanelSection>
          )
        })}
        {/* the F8 sentence (true in the code: liftContaminatedAllow) */}
        {groups.write.length + groups.other.length > 0 && (
          <Text size="small" tone="muted" shrink={false}>
            <Trans>Valgono per tutti i bot che lo usano. Dopo che un bot ha letto contenuti non fidati, le azioni di scrittura tornano a chiedere anche se le hai consentite.</Trans>
          </Text>
        )}
      </Stack>

      {/* the account, then who uses it, then «Rimuovi» */}
      <Stack gap="block" hidden={tab !== 'accounts'} testId="plugin-accounts">
        {isServer ? (
          // PL7: «da completare» → THE form of the card in place of the Account row (plugin/server-setup-account)
          <ServerSetupAccount server={server} initialSpec={initial?.setupSpec} onChanged={onChanged}
            onConnected={(r) => { setLastTest({ ok: true, tools: r.tools }); reloadSecretNames() }}>
            <ServerAccountRow
              server={server} names={secretNames?.[server.id] ?? null} state={secretEdit}
              onAction={dispatchSecret} onChanged={() => { onChanged(); reloadSecretNames() }} />
          </ServerSetupAccount>
        ) : gatewayApp ? (
          // the accounts of the gateway (CA2): one row per account
          <GatewayAccountsSection app={gatewayApp} appName={name} onChanged={onChanged} />
        ) : (
          <PanelSection title={<Trans>Account</Trans>}><Text>{connected ? sentence(account) : t`Non collegato`}</Text></PanelSection>
        )}

        {/* who uses it: a switch per bot (enabledFor) */}
        <PanelSection title={<Trans>Chi lo usa</Trans>} testId="plugin-card-bots">
          {isServer ? (
            <BotRows serverId={server.id} enabledFor={server.enabledFor} agents={agents} onChanged={onChanged} />
          ) : app!.row.app.via === 'direct' && app!.row.app.directId ? (
            <BotRows serverId={app!.row.app.directId} enabledFor={directEnabledFor} agents={agents} onChanged={onChanged} />
          ) : (
            <PanelItem name={<Trans>Tutti i bot</Trans>} />
          )}
        </PanelSection>

        {/* in the red word: the first click asks, the second takes it away */}
        {connected && (
          <Row>
            <PanelButton danger data-testid="plugin-card-remove-bottom" onClick={() => { if (confirmRemove) void remove(); else setConfirmRemove(true) }}>{removeLabel}</PanelButton>
          </Row>
        )}
      </Stack>
    </DetailColumn>
  )
}

// ---- the small pieces ----

/** The first letter of a value, large. */
const sentence = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1)

/** «20 dicembre», with the year when it is not this one. */
const sinceDay = (at: number): string => formatDate(at, { day: 'numeric', month: 'long', ...(new Date(at).getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) })

/** A server that runs in the isolated computer. */
const inBox = (server: McpServerInfo): boolean => server.source?.kind === 'npm' || !!server.box

/**
 * «Chi lo usa»: the first row «Tutti i bot» with the switch, then ONE
 * bot per row — the face and the name on the left, the switch on the right.
 * It writes the server's enabledFor (MCP server or direct connector).
 */
function BotRows({ serverId, enabledFor: raw, agents, onChanged }: {
  serverId: string
  enabledFor: string[] | null | undefined
  agents: Array<{ id: string; name: string }>
  onChanged(): void
}): ReactNode {
  const { t } = useLingui()
  const enabledFor = raw ?? ['*']
  const all = enabledFor.includes('*')
  const save = (ids: string[]): void => {
    void api.connectorsSetEnabledFor('server', serverId, ids).then(() => onChanged())
  }
  return (
    <>
      <PanelItem name={<Trans>Tutti i bot</Trans>} end={<Switch label={t`Tutti i bot`} checked={all} onChange={(v) => save(v ? ['*'] : [])} />} />
      {agents.map((a) => (
        <BotRow
          key={a.id}
          id={a.id}
          name={a.name}
          checked={all || enabledFor.includes(a.id)}
          onChange={(v) => {
            // from «all»: switching ONE bot off keeps ALL THE OTHERS; the rest adds/removes the chosen id
            if (all) { save(v ? ['*'] : agents.map((x) => x.id).filter((id) => id !== a.id)); return }
            const ids = enabledFor.filter((id) => id !== '*')
            save(v ? [...ids, a.id] : ids.filter((id) => id !== a.id))
          }}
        />
      ))}
    </>
  )
}

/** One bot: its face (when the store knows it) and its name, the switch on the right. */
function BotRow({ id, name, checked, onChange }: { id: string; name: string; checked: boolean; onChange(v: boolean): void }): ReactNode {
  const info = useBotInfo(id)
  return (
    <PanelItem
      name={name}
      mark={info ? <Avatar family={info.avatar.family} color={info.avatar.color} size="sm" label={name} track={false} dimmed={info.dimmed} /> : undefined}
      end={<Switch label={name} checked={checked} onChange={onChange} />}
    />
  )
}

/** The three-way selector (the fixed set has two: never «Sempre»). A4: the value «Misto» when the rules of the group differ — choosing one holds for all. */
function GroupSelect({ testid, label, fixed, value, onChange }: {
  testid: string
  /** what the choice is about */
  label: string
  fixed: boolean
  value: PermissionsConfig['default'] | typeof GROUP_VALUE_MIXED
  onChange(mode: PermissionsConfig['default']): void
}): ReactNode {
  const { t } = useLingui()
  const options: Array<[PermissionsConfig['default'] | typeof GROUP_VALUE_MIXED, string]> = fixed
    ? [['needs_approval', t`Chiedi`], ['blocked', t`Blocca`]]
    : [['always_allow', t`Sempre`], ['needs_approval', t`Chiedi`], ['blocked', t`Blocca`]]
  if (value === GROUP_VALUE_MIXED) options.unshift([GROUP_VALUE_MIXED, t`Misto`])
  return (
    <PanelSelect aria-label={label} data-testid={testid} value={value} onChange={(e) => onChange(e.target.value as PermissionsConfig['default'])}>
      {options.map(([mode, text]) => (
        <option key={mode} value={mode} disabled={mode === GROUP_VALUE_MIXED}>{text}</option>
      ))}
    </PanelSelect>
  )
}

/** The tools of a server/list → the rows of the column (full name mcp__<toolSlug>__<tool>, the same prefix as the system). */
function toolsOf(list: Array<{ name: string; description: string; annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; openWorldHint?: boolean }; declaredMode?: PermissionMode | null }>, server?: McpServerInfo): CardTool[] {
  return list.map((tool) => {
    const full = server && !tool.name.startsWith('mcp__') ? `mcp__${toolSlugOf(server)}__${tool.name}` : tool.name
    const { group, fixedAsk } = classifyPluginTool(full, tool.annotations)
    // A4: name and description as the USER sees them (mcpToolPresentation) — without the mcp__<slug>__ prefix and without the [MCP:<name>] tag: those stay for the model
    const shown = mcpToolPresentation(full, tool.description)
    return { full, name: shown.name, description: shown.description, group, fixedAsk, declaredMode: tool.declaredMode }
  })
}

/** The three lists of the division. */
function groupTools(tools: CardTool[]): Record<ToolGroup, CardTool[]> {
  const out: Record<ToolGroup, CardTool[]> = { read: [], write: [], other: [] }
  for (const tool of tools) out[tool.group].push(tool)
  return out
}

/** the «Misto» value of the group selector: the rules of the group differ */
export const GROUP_VALUE_MIXED = 'mixed'

/** The value of the group selector: the common rule, or «Misto» if they differ. */
function groupValueOf(perms: PermissionsConfig | null, list: CardTool[]): PermissionsConfig['default'] | typeof GROUP_VALUE_MIXED {
  if (!perms || list.length === 0) return 'needs_approval'
  const modes = new Set(list.filter((x) => !x.fixedAsk).map((x) => toolModeInForce(perms, x.full, x.declaredMode)))
  if (modes.size === 1) return [...modes][0]!
  return GROUP_VALUE_MIXED
}

// ---- «Dettagli»: where it comes from and where the data go — never made up ----

/** Each line only when there is a fact to tell. */
function detailFacts({ app, server, directConnector }: {
  app?: CatalogRowView
  server?: McpServerInfo
  directConnector: ConnectorInfo | null
}): Array<{ label: string; value: string }> {
  const from: string[] = []
  const security: string[] = []
  const data: string[] = []
  let command = ''
  let other = ''
  if (server) {
    const strada = stradaOfServer(server)
    const origin = stradaOrigin(server)
    from.push(whereFromOf(strada))
    if (origin && strada !== 'mac') from.push(origin)
    command = serverCommandLine(server) || server.url || ''
    security.push(inBox(server) ? i18n._(msg`gira nel computer isolato`) : i18n._(msg`gira sul tuo Mac`))
    const host = server.url && hostOf(server.url)
    if (host) data.push(i18n._(msg`i dati vanno a ${host}`))
    if (server.egress) data.push(i18n._(msg`rete: solo ${server.egress.allowHosts.join(', ')}`))
  } else if (app?.app.via === 'direct') {
    from.push(i18n._(msg`MCP diretto di ${app.app.name}`))
    if (app.app.composioSlug) other = i18n._(msg`tramite Composio`)
    security.push(i18n._(msg`login con il tuo account`), i18n._(msg`nessun intermediario`))
    const host = directConnector?.mcpUrl && hostOf(directConnector.mcpUrl)
    if (host) data.push(i18n._(msg`i dati vanno solo a ${host}`))
  } else {
    from.push(i18n._(msg`tramite Composio`))
    if (app?.app.directId) other = i18n._(msg`MCP diretto`)
    security.push(i18n._(msg`i login e le azioni passano dai server di Composio`))
  }
  security.push(i18n._(msg`le chiavi stanno cifrate sul tuo Mac`))
  const rows: Array<[string, string]> = [
    [i18n._(msg`Da dove viene`), from.join(' · ')], [i18n._(msg`Sicurezza`), security.join(', ')],
    [i18n._(msg`Comando`), command], [i18n._(msg`Dati`), data.join(', ')], [i18n._(msg`Alternativa`), other]
  ]
  return rows.filter(([, value]) => value !== '').map(([label, value]) => ({ label, value: value === command ? value : sentence(value) }))
}

/** «Il server del fornitore», «Sul tuo Mac»…: where a connection comes from, from its road alone. */
function whereFromOf(strada: PluginStrada): string {
  switch (strada) {
    case 'direct': case 'registry': case 'gateway': return i18n._(msg`Il server del fornitore`)
    case 'composio': return i18n._(msg`Composio`)
    case 'mac': return i18n._(msg`Sul tuo Mac`)
    case 'box-npm': return i18n._(msg`Nel computer isolato`)
    case 'plugin': return i18n._(msg`Da un plugin`)
    case 'skill': return i18n._(msg`Homun`)
  }
}

/** The honest origin of a server, from its source (the registry's name, the npm package, the plugin). */
function stradaOrigin(server: McpServerInfo): string | undefined {
  const src = server.source
  if (!src) return undefined
  if (src.kind === 'registry') return src.name
  if (src.kind === 'npm') return `${src.package}@${src.version}`
  if (src.kind === 'plugin') return src.plugin
  if (src.kind === 'gateway') return src.preset
  return undefined
}

/** The host of a URL (for the honest line of the data). */
function hostOf(url: string): string | null {
  try {
    return new URL(url).host
  } catch {
    return null
  }
}
