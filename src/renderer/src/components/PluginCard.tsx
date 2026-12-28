// The plugin's column (approved mockups of 27 December 2026): what opens on
// the RIGHT of the Plugins page when a row is chosen — the mark, where it
// runs and the «Acceso» switch, the tabs «Panoramica · Autorizzazioni ·
// Account e bot», and under them the tab that scrolls. The permission
// selectors write the per-tool rules that ALREADY exist (permissions:
// always_allow / needs_approval / blocked) and the tools of the fixed set
// (sends, payments) show the lock and never offer «Sempre». Nothing made up:
// a field the data does not have is not shown. «Rimuovi» keeps today's
// confirmation; the connection test stays in the ⋯ menu.
import { useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { msg } from '@lingui/core/macro'
import { Lock, MoreHorizontal } from 'lucide-react'
import { api, useStore, type PluginCardTab } from '../store'
import { i18n } from '../lib/i18n'
import type { McpServerInfo, McpServerSetupSpec, PermissionMode, PermissionsConfig, ConnectorInfo } from '../../../shared/types'
import type { CatalogRowView } from '../lib/apps-view'
import { stateLabelOf, stradaOfServer, pluginStateOfServer, cardGrayLineOf, type PluginStrada } from '../lib/plugins-view'
import { classifyPluginTool, type FixedAskKind, type ToolGroup } from '../../../shared/tool-classify'
import { changePermissions, toolModeInForce, type PermissionsChange } from '../../../shared/permissions-tools'
import { serverCommandLine } from '../lib/mcp-row'
// the STABLE prefix of the tools (mcp__<toolSlug>__…): the same point the system reads (pure module of main/mcp)
import { toolSlugOf } from '../../../main/mcp/slug'
// the name and the description without the internal prefix [MCP:<name>] (mcpToolPresentation, the UI's single function)
import { mcpToolPresentation } from '../../../shared/tool-names'
import { logoUrlForName, LOGO_CLASS } from '../lib/app-logos'
import { useBotInfo } from '../bot/use-bot'
import { DetailColumn } from './ui/detail-column'
// PP2: the secret changes where the server lives — the «Account» rows and the «secret variables»
import { ServerAccountRow, accountTitleOf } from './plugin/ServerSecretRows'
import { ServerSetupAccount } from './plugin/server-setup-account'
import { SECRET_EDIT_INITIAL, secretEditReducer, type SecretEditState, type ServerSecretNames } from '../lib/plugin-secret'
import { AppLogo } from './ui/app-logo'
import { Avatar } from './ui/avatar'
import { Button } from './ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './ui/dropdown-menu'
import { Icon } from './ui/icon'
import { ListGroup } from './ui/list-group'
import { ListRow } from './ui/list-row'
import { ReviewDetails } from './ui/review'
import { Row } from './ui/row'
import { Select } from './ui/select'
import { Stack } from './ui/stack'
import { Switch } from './ui/switch'
import { Text } from './ui/text'
import { UnderlineTabs } from './ui/underline-tabs'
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
  const mark = logoUrl
    ? <img src={logoUrl} alt="" className={`${LOGO_CLASS} size-8`} />
    : <AppLogo logo={app?.row.app.logo ?? null} name={name} className="size-8 text-body" />

  // the facts of Panoramica: honest, only what is there
  const directConnector = !isServer && app!.row.app.directId ? connectors.find((c) => c.id === app!.row.app.directId) ?? null : null
  const gatewayApp = !isServer && app!.row.app.composioSlug
    ? composioGateway?.connected.find((a) => a.slug === app!.row.app.composioSlug) ?? null
    : null
  const keyApp = !isServer && app!.row.app.composioSlug
    ? composio?.connected.find((a) => a.slug === app!.row.app.composioSlug) ?? null
    : null

  // the tools: from the direct connector (annotations included) or from the server
  useEffect(() => {
    let alive = true
    if (initial?.tools || initial?.permissions) return
    void api.getPermissions().then((p) => { if (alive) { confirmed.current ??= p; setPerms((now) => now ?? p) } }).catch(() => undefined)
    if (isServer) {
      void api.mcpTools(server.id)
        .then((list) => { if (alive) setTools(toolsOf(list, server)) })
        .catch(() => { if (alive) setTools([]) })
    }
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

  // the state in words ONLY when it is not fine (as the list); when it is not fine, the column also says WHY (the error of the last test, as it is — cut)
  const serverState = isServer ? pluginStateOfServer(server) : 'active'
  const stateOk = isServer ? serverState === 'active' : app!.row.connected === 'connected'
  const stateTone = serverState === 'off-homun' || serverState === 'off-user' ? 'muted' : 'destructive'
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
  // in the head: the switch for MCP servers and Composio connectors; for the server switched off by Homun «Riaccendi» takes its place (as the list)
  const reenable = isServer && state.action === 'reenable'
  const showToggle = activeChecked !== null && !reenable
  const removeLabel = confirmRemove
    ? (isServer ? <Trans>Rimuovi davvero</Trans> : <Trans>Scollega davvero</Trans>)
    : (isServer ? <Trans>Rimuovi</Trans> : <Trans>Scollega</Trans>)
  const facts = overviewFacts({
    app: app?.row, server, directConnector,
    via: !isServer ? app!.row.app.via : undefined,
    composioSlug: app?.row.app.composioSlug,
    keyApp: keyApp !== null,
    names: secretNames?.[server?.id ?? ''] ?? null
  })

  return (
    <DetailColumn titolo={name} chiudi={t`Chiudi la colonna`} onClose={onClose} testId="plugin-card">
      {/* what stays while the tab scrolls (the mockup keeps it out of the scroll): the mark, where it runs, the switch, the tabs */}
      <Stack gap="block" className="sticky top-0 z-10 bg-background pb-block">
        <Row gap="item" testId="plugin-card-head">
          {mark}
          {/* the grey line: «type · road · origin», the same as the list */}
          <Text size="body" tone="muted" truncate className="flex-1" data-testid="plugin-card-gray">
            {cardGrayLineOf(isServer ? { server } : { app: { name: app!.row.app.name, via: app!.row.app.via } }, lang)}
          </Text>
          {/* PL4: not connected — «Connetti» proposes the FIRST road available */}
          {!isServer && app!.row.connected === null && onConnect && (
            <Button variant="secondary" size="sm" data-testid={`plugin-card-connect-${app!.row.app.id}`} onClick={() => onConnect(app!.row)}>
              <Trans>Connetti</Trans>
            </Button>
          )}
          {/* V4: switched off by Homun → «Riaccendi», which turns on and tests; switched off by the user proposes nothing (it is their word) */}
          {reenable && (
            <Button variant="secondary" size="sm" data-testid="plugin-card-reenable" onClick={reenableServer}>
              <Trans>Riaccendi</Trans>
            </Button>
          )}
          {showToggle && <Switch checked={activeChecked} onChange={setActive} label={t`Acceso`} testId="plugin-card-active" />}
          {isServer && (
            // the connection test has no place in the mockup: it stays in the ⋯ menu (always in the DOM for servers)
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" icon aria-label={t`Altre azioni`} data-testid="plugin-card-menu-trigger">
                  <Icon icon={MoreHorizontal} />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" aria-label={t`Altre azioni`} data-testid="plugin-card-menu">
                <DropdownMenuItem data-testid="plugin-card-test" onSelect={runTest}>
                  <Trans>Prova la connessione</Trans>
                </DropdownMenuItem>
                {canReconnect && (
                  <DropdownMenuItem data-testid="plugin-card-reconnect" onSelect={reconnect}>
                    <Trans>Ricollega</Trans>
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </Row>
        {!stateOk && <Text size="small" tone={stateTone} data-testid="plugin-card-state">{state.label}</Text>}
        {why !== '' && <Text size="small" tone="muted" truncate title={why} data-testid="plugin-card-why">{why}</Text>}
        {lastTest !== null && (
          <Text size="small" tone={lastTest.ok ? 'ok' : 'destructive'} truncate title={lastTest.error ?? ''} data-testid="plugin-card-test-result">
            {lastTest.ok ? t`collegato · ${(lastTest.tools ?? []).length} strumenti` : clipErrorText(lastTest.error ?? '')}
          </Text>
        )}
        <UnderlineTabs<PluginCardTab>
          tabs={[['overview', t`Panoramica`], ['permissions', t`Autorizzazioni`], ['accounts', t`Account e bot`]]}
          value={tab}
          onChange={setTab}
          label={t`Schede del plugin`}
          testId="plugin-card-tabs"
          className="w-full"
        />
      </Stack>

      {/* the panels are ALL in the DOM (hidden when inactive): the probes open the tab with a click, the tests read without clicking */}
      {/* --- PANORAMICA: the facts, a label and a value per line --- */}
      <Stack gap="block" hidden={tab !== 'overview'} testId="plugin-overview">
        {app?.row.tagline && <Text>{app.row.tagline}</Text>}
        <ReviewDetails lines rows={facts} />
      </Stack>

      {/* --- AUTORIZZAZIONI: a group per kind, a selector per tool --- */}
      <Stack gap="block" hidden={tab !== 'permissions'} testId="plugin-permissions">
        <Text tone="muted"><Trans>Scegli cosa i bot possono fare da soli. Vale per tutti i bot che lo usano.</Trans></Text>
        {tools === null && <Text size="small" tone="muted"><Trans>caricamento…</Trans></Text>}
        {tools !== null && tools.length === 0 && (
          <Text size="small" tone="muted"><Trans>Nessuno strumento elencato.</Trans></Text>
        )}
        {unsaved.length > 0 && <Text role="alert" size="small" tone="destructive"><Trans>Scelta non salvata. Riprova.</Trans></Text>}
        {(['read', 'write', 'other'] as const).map((g) => {
          const list = groups[g]
          if (list.length === 0) return null
          const label = g === 'read' ? t`Sola lettura` : g === 'write' ? t`Scrittura` : t`Altro`
          return (
            <ListGroup
              key={g}
              testId={`plugin-group-${g}`}
              titolo={<span data-testid={`plugin-group-head-${g}`}>{label} · {list.length}</span>}
              azione={(
                <GroupSelect
                  testid={`plugin-group-select-${g}`}
                  fixed={list.every((x) => x.fixedAsk !== null)}
                  value={groupValueOf(perms, list)}
                  onChange={(mode) => setGroupRule(g, mode)}
                />
              )}
            >
              {list.map((tool) => (
                <ListRow
                  key={tool.full}
                  testId={`plugin-tool-${tool.name}`}
                  titolo={(
                    <>
                      {tool.name}
                      {tool.fixedAsk && <Icon icon={Lock} className="inline-flex align-text-bottom text-muted-foreground" aria-label={t`azione dell'insieme fisso: chiede sempre`} />}
                    </>
                  )}
                  sottotitolo={tool.description ? <Text as="span" size="inherit" truncate={false} title={tool.description}>{tool.description}</Text> : undefined}
                  azione={(
                    <GroupSelect
                      testid={`plugin-tool-select-${tool.name}`}
                      fixed={tool.fixedAsk !== null}
                      value={perms ? toolModeInForce(perms, tool.full, tool.declaredMode) : 'needs_approval'}
                      onChange={(mode) => setRule(tool.full, mode)}
                    />
                  )}
                />
              ))}
            </ListGroup>
          )
        })}
        {/* the F8 sentence (true in the code: liftContaminatedAllow) */}
        <Text size="small" tone="muted">
          <Trans>Le scelte: Sempre · Chiedi · Blocca. Dopo che un bot ha letto contenuti non fidati, le azioni di scrittura tornano a chiedere anche se le hai consentite.</Trans>
        </Text>
      </Stack>

      {/* --- ACCOUNT E BOT: the account, then the bots, then «Rimuovi» --- */}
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
          <ListGroup titolo={<Trans>Account</Trans>}>
            <ListRow
              titolo={keyApp ? t`con la chiave di progetto` : t`con il tuo account`}
              sottotitolo={!stateOk ? <Text as="span" size="inherit" tone={stateTone}>{state.label}</Text> : undefined}
              azione={canReconnect ? (
                <Button variant="secondary" size="sm" data-testid="plugin-card-reconnect" onClick={reconnect}>
                  <Trans>Ricollega</Trans>
                </Button>
              ) : undefined}
            />
          </ListGroup>
        )}

        {/* the bots that use it: the switch per bot (enabledFor) — «Tutti i bot» and one bot per row */}
        <ListGroup titolo={<Trans>Bot che lo usano</Trans>} testId="plugin-card-bots">
          {isServer ? (
            <BotRows serverId={server.id} enabledFor={server.enabledFor} agents={agents} onChanged={onChanged} />
          ) : app!.row.app.via === 'direct' && app!.row.app.directId ? (
            <BotRows serverId={app!.row.app.directId} enabledFor={directEnabledFor} agents={agents} onChanged={onChanged} />
          ) : (
            <ListRow titolo={<Trans>Tutti i bot</Trans>} />
          )}
        </ListGroup>

        {/* «Rimuovi» at the bottom, in the red word (PP1: reached by scrolling): the first click asks, the second takes it away */}
        <Row>
          <Button
            variant="destructive"
            size="sm"
            data-testid="plugin-card-remove-bottom"
            onClick={() => { if (confirmRemove) void remove(); else setConfirmRemove(true) }}
          >
            {removeLabel}
          </Button>
        </Row>
      </Stack>
    </DetailColumn>
  )
}

// ---- the small pieces ----

/**
 * «Bot che lo usano»: the first row «Tutti i bot» with the switch, then ONE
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
      <ListRow titolo={<Trans>Tutti i bot</Trans>} azione={<Switch label={t`Tutti i bot`} checked={all} onChange={(v) => save(v ? ['*'] : [])} />} />
      {agents.map((a) => (
        <BotRow
          key={a.id}
          id={a.id}
          name={a.name}
          checked={all || enabledFor.includes(a.id)}
          disabled={all}
          onChange={(v) => {
            // from «all»: switching ONE bot off keeps ALL THE OTHERS (as ServerSheet); the rest adds/removes the chosen id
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
function BotRow({ id, name, checked, disabled, onChange }: { id: string; name: string; checked: boolean; disabled: boolean; onChange(v: boolean): void }): ReactNode {
  const info = useBotInfo(id)
  return (
    <ListRow
      titolo={name}
      segno={info ? <Avatar family={info.avatar.family} color={info.avatar.color} label={name} track={false} dimmed={info.dimmed} /> : undefined}
      azione={<Switch label={name} checked={checked} disabled={disabled} onChange={onChange} />}
    />
  )
}

/** The three-way selector (the fixed set has two: never «Sempre»). A4: the value «Misto» when the rules of the group differ — choosing one holds for all. */
function GroupSelect({ testid, fixed, value, onChange }: {
  testid: string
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
    <Select
      className="h-control-sm w-auto shrink-0"
      aria-label={testid}
      data-testid={testid}
      value={value}
      onChange={(e) => onChange(e.target.value as PermissionsConfig['default'])}
    >
      {options.map(([mode, label]) => (
        <option key={mode} value={mode} disabled={mode === GROUP_VALUE_MIXED}>{label}</option>
      ))}
    </Select>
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

// ---- Panoramica: the facts, one label and one value per line — never made up ----

/** A fact of the column: the label and the value, as the data gives it. */
interface Fact {
  label: ReactNode
  value: string
}

/**
 * The facts in the order of the mockup — «Da dove viene» · «Sicurezza» ·
 * «Account» — then what else the data says («Comando», «Dati», «Alternativa»):
 * each one only when there is a fact to tell.
 */
function overviewFacts(input: {
  app?: CatalogRowView
  server?: McpServerInfo
  directConnector: ConnectorInfo | null
  via?: 'direct' | 'composio'
  composioSlug?: string
  /** the account of a Composio app with the project key (the gateway's has its own rows) */
  keyApp: boolean
  names?: ServerSecretNames | null
}): Fact[] {
  const { app, server, directConnector, via, composioSlug, keyApp, names } = input
  const from: string[] = []
  const security: string[] = []
  const data: string[] = []
  let account: string
  let command = ''
  let alternativa: string | null = null
  if (server) {
    const strada = stradaOfServer(server)
    const origin = stradaOrigin(server)
    from.push(whereFromOf(strada))
    if (origin && strada !== 'mac') from.push(origin)
    command = serverCommandLine(server) || server.url || ''
    security.push(server.source?.kind === 'npm' || server.box ? i18n._(msg`gira nel computer isolato`) : i18n._(msg`gira sul tuo Mac`))
    if (server.url) {
      const host = hostOf(server.url)
      if (host) data.push(i18n._(msg`i dati vanno a ${host}`))
    }
    if (server.egress) data.push(i18n._(msg`rete: solo ${server.egress.allowHosts.join(', ')}`))
    account = accountTitleOf(server, names ?? null)
  } else if (via === 'direct') {
    from.push(i18n._(msg`MCP diretto di ${app!.app.name}`))
    if (composioSlug) alternativa = i18n._(msg`Alternativa: tramite Composio`)
    security.push(i18n._(msg`login con il tuo account`), i18n._(msg`nessun intermediario`))
    if (directConnector?.mcpUrl) {
      const host = hostOf(directConnector.mcpUrl)
      if (host) data.push(i18n._(msg`i dati vanno solo a ${host}`))
    }
    account = i18n._(msg`con il tuo account`)
  } else {
    from.push(i18n._(msg`tramite Composio`))
    if (app?.app.directId) alternativa = i18n._(msg`Alternativa: MCP diretto`)
    security.push(i18n._(msg`i login e le azioni passano dai server di Composio`))
    account = keyApp ? i18n._(msg`con la chiave di progetto`) : i18n._(msg`con il tuo account`)
  }
  security.push(i18n._(msg`le chiavi stanno cifrate sul tuo Mac`))
  const rows: Fact[] = [
    { label: <Trans>Da dove viene</Trans>, value: from.join(' · ') },
    { label: <Trans>Sicurezza</Trans>, value: security.join(' · ') },
    { label: <Trans>Account</Trans>, value: account }
  ]
  if (command) rows.push({ label: <Trans>Comando</Trans>, value: command })
  if (data.length > 0) rows.push({ label: <Trans>Dati</Trans>, value: data.join(' · ') })
  if (alternativa) rows.push({ label: <Trans>Alternativa</Trans>, value: alternativa })
  return rows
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
