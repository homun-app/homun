// «Server personalizzato» (approved mockups of 27 December 2026), a page of
// the Plugins area: the servers of the person as rows (name, what they are
// and who uses them, with «Prova», «Modifica», «Elimina»), then the card
// that adds one — name, the type («Comando locale · Indirizzo»), command and
// arguments or address, the key (saved encrypted) and the variables. The
// import from the other apps (Cursor, Claude, ZCode…) stays as the action of
// the list: the scan starts ONLY at the click, the files are read in the
// main. U5: every server created or saved receives the connection test at
// once (the result in its row); the servers «da compilare» (needsAuth) are
// not tested: they wait for the person's values. The key fields never show a
// saved value: a secret is replaced, not read.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLingui, Trans, Plural } from '@lingui/react/macro'
import { X } from 'lucide-react'
import { api, useStore } from '../../store'
import type { McpServerInfo, McpServerSecret } from '../../../../shared/types'
import { serverCommandLine } from '../../lib/mcp-row'
// E1: the «Variabili» rows of the stdio form
import { envRowsFromServer, saveEnvPayload, newEnvRow, envNameLooksSecret, type EnvRow } from '../../lib/mcp-env'
// U2: the import list grouped by origin
import { groupImportRows, importRowKey, type ImportScanRow, type ImportSkipRow } from '../../lib/mcp-import-groups'
// K4: the REAL logo of the app when the file is in the repo
import { logoUrlForName, LOGO_CLASS } from '../../lib/app-logos'
// X2: the error of the test is shown cut at 300
import { clipErrorText } from '../../../../main/mcp/error-category'
import { ImportList } from './import-list'
import { AppLogo } from '../ui/app-logo'
import { Button } from '../ui/button'
import { Card } from '../ui/card'
import { Checkbox } from '../ui/checkbox'
import { Field } from '../ui/field'
import { Icon } from '../ui/icon'
import { Input } from '../ui/input'
import { ListGroup } from '../ui/list-group'
import { ListRow } from '../ui/list-row'
import { Row } from '../ui/row'
import { Segmented } from '../ui/segmented'
import { Stack } from '../ui/stack'
import { Tag } from '../ui/tag'
import { Text } from '../ui/text'

/** The empty form: what the card shows when nothing is being edited. */
const EMPTY: McpServerInfo = { id: '', name: '', transport: 'stdio', command: '', args: [], enabled: true }

/**
 * U1/U5: the outcome of the connection test in the row — the green tag «N
 * strumenti» or the red one with the readable error; the whole message in the
 * tip. While it runs, the grey «test in corso…».
 */
function RowTestStatus({ test }: { test: { ok: boolean; error?: string; tools?: string[]; pending?: boolean } }): React.ReactNode {
  const { t } = useLingui()
  const n = test.tools?.length ?? 0
  // X2: the whole error stays ONLY here in the UI, cut at 300 and as text — never to the bot, never HTML
  const error = test.error ? clipErrorText(test.error) : ''
  const tip = test.pending ? t`test in corso…` : test.ok ? t`${n} strumenti: ${(test.tools ?? []).join(', ')}` : error
  return (
    <Tag tone={test.pending ? 'muted' : test.ok ? 'ok' : 'error'} className="max-w-48 truncate" testId="mcp-row-status" >
      <span title={tip} className="truncate">
        {test.pending
          ? <Trans>test in corso…</Trans>
          : test.ok ? <Plural value={n} one="# strumento" other="# strumenti" /> : error}
      </span>
    </Tag>
  )
}

export function ManualServers() {
  const { t } = useLingui()
  const agents = useStore((s) => s.agents)
  const [servers, setServers] = useState<McpServerInfo[]>([])
  // null: the card adds a server; otherwise the server being edited (its key fields start EMPTY: a secret is replaced, not read)
  const [edit, setEdit] = useState<McpServerInfo | null>(null)
  const form = edit ?? EMPTY
  // read after a wait: the form may have moved to another server meanwhile
  const editing = useRef('')
  editing.current = form.id
  const [editBearer, setEditBearer] = useState('')
  const [envRows, setEnvRows] = useState<EnvRow[]>([])
  const [tests, setTests] = useState<Record<string, { ok: boolean; error?: string; tools?: string[]; pending?: boolean }>>({})
  // the server whose «Elimina» waits for the confirmation
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  // E2: the import from Cursor/Claude/ZCode — the scan starts ONLY at the click (the files are read in the main, only then)
  const [importRows, setImportRows] = useState<ImportScanRow[] | null>(null)
  // U7: the entries skipped with the reason (linked to the list)
  const [importSkipped, setImportSkipped] = useState<ImportSkipRow[]>([])
  const [importPicks, setImportPicks] = useState<Record<string, boolean>>({})

  const refresh = async () => {
    setServers(await api.mcpList())
  }
  useEffect(() => { void refresh() }, [])

  /**
   * U5: the connection test of a server — it starts by itself after every import/add/change and also from «Prova»; the row shows «test in corso…» until it answers.
   */
  const latest = useRef(new Map<string, symbol>())
  const clearTest = (id: string) => {
    latest.current.delete(id)
    setTests((prev) => {
      const next = { ...prev }
      delete next[id]
      return next
    })
  }
  const runTest = async (id: string, origin?: 'save') => {
    const token = Symbol()
    latest.current.set(id, token)
    setTests((p) => ({ ...p, [id]: { ok: true, pending: true } }))
    const r = await api.mcpTest(id, origin).catch((e: unknown) => ({ ok: false, error: e instanceof Error ? e.message : String(e) }))
    if (latest.current.get(id) !== token) return
    setTests((p) => ({ ...p, [id]: r as { ok: boolean; error?: string; tools?: string[] } }))
  }

  /**
   * U2: the confirmation of the import — the spied entries become manual servers (the doubles are not overwritten, the secrets are encrypted in the main).
   * U5: every server CREATED receives the connection test at once.
   */
  const applyImport = async (): Promise<Array<{ name: string; outcome: string }>> => {
    if (!importRows) return []
    const groups = groupImportRows(importRows, servers.map((s) => s.name))
    const picks = groups
      .flatMap((g) => g.rows)
      .filter((r) => !r.existing && importPicks[importRowKey(r)] === true)
      .map((r) => ({ source: r.source, name: r.name }))
    const outcomes = await api.mcpImportApply(picks).catch(() => [] as Array<{ name: string; outcome: string }>)
    setImportRows(null)
    setImportPicks({})
    const list = await api.mcpList().catch(() => servers)
    setServers(list)
    for (const o of outcomes) {
      if (o.outcome !== 'created') continue
      const created = list.find((s) => s.name === o.name)
      // U7: the servers «da compilare» (needsAuth) are not tested: they wait for the values of the person
      if (created && !created.needsAuth) void runTest(created.id, 'save')
    }
    return outcomes
  }

  const emptyForm = (): void => { setEdit(null); setEditBearer(''); setEnvRows([]) }
  const setForm = (next: McpServerInfo): void => setEdit(next)
  const botsOf = (s: McpServerInfo): string | null => {
    if (!s.enabledFor) return null
    return s.enabledFor.includes('*')
      ? t`usato da tutti i bot`
      : t`usato da ${s.enabledFor.map((id) => agents.find((a) => a.id === id)?.name ?? id).join(', ')}`
  }
  return (
    <Stack gap="none" className="gap-5" testId="mcp-servers">
      <Text tone="muted"><Trans>Per chi sa cos’è un server MCP. Le chiavi si salvano cifrate.</Trans></Text>

      <ListGroup
        titolo={<Trans>I tuoi server</Trans>}
        // the import from the other apps: the action of the list (the scan only at the click)
        azione={(
          <Button
            variant="ghost"
            size="sm"
            data-testid="mcp-import-button"
            onClick={async () => {
              const scan = await api.mcpImportScan().catch(() => ({ rows: [] as ImportScanRow[], skipped: [] as ImportSkipRow[] }))
              setImportRows(scan.rows as ImportScanRow[])
              setImportSkipped((scan.skipped ?? []) as ImportSkipRow[])
              setImportPicks({})
            }}
          >
            <Trans>Importa da altre app</Trans>
          </Button>
        )}
      >
        {servers.length === 0 && (
          <Text size="small" tone="muted" shrink={false}><Trans>Nessun server. Aggiungine uno qui sotto, o importalo dalle altre app.</Trans></Text>
        )}
        {servers.map((s) => (
          <ListRow
            key={s.id}
            testId="mcp-server-row"
            segno={logoUrlForName(s.name)
              // K4: the logo of the app when there is one (by name: «Mattermost»); otherwise the initial on the muted tile
              ? <img src={logoUrlForName(s.name)!} alt="" data-testid="mcp-server-logo" className={`${LOGO_CLASS} size-8`} />
              : <AppLogo logo={null} name={s.name} className="size-8 text-body" />}
            titolo={s.name}
            sottotitolo={`${s.transport === 'stdio' ? t`Comando locale` : t`Indirizzo`}${botsOf(s) ? `, ${botsOf(s)}` : ''}${s.needsAuth ? `, ${t`da compilare`}` : ''}${s.enabled === false ? `, ${t`spento`}` : ''}`}
            below={(serverCommandLine(s) || (s.envSpec?.length ?? 0) > 0) ? (
              <Stack gap="none">
                {serverCommandLine(s) && <Text as="span" size="small" tone="muted" truncate className="block" data-testid="mcp-row-command">{serverCommandLine(s)}</Text>}
                {/* E1: the NAMES of the stdio server's variables — the secret values never, only •••• */}
                {(s.envSpec?.length ?? 0) > 0 && (
                  <Text as="span" size="small" tone="muted" truncate className="block" data-testid="mcp-env-names">
                    {s.envSpec!.map((v) => `${v.name} = ${v.secret ? '••••' : (s.envValues?.[v.name] ?? '')}`).join(', ')}
                  </Text>
                )}
              </Stack>
            ) : undefined}
            // U7: the variables imported «da compilare»
            azione={(
              <Row gap="tight">
                {s.needsAuth && <Tag testId="mcp-needs-fill"><Trans>da compilare</Trans></Tag>}
                {tests[s.id] && <RowTestStatus test={tests[s.id]!} />}
                <Button variant="secondary" size="sm" disabled={!!s.needsAuth} data-testid="mcp-test-button" onClick={() => { void runTest(s.id) }}>
                  <Trans>Prova</Trans>
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  data-testid="mcp-edit-button"
                  onClick={() => { setEdit(s); setEditBearer(''); setEnvRows(envRowsFromServer(s)); setConfirmDelete(null) }}
                >
                  <Trans>Modifica</Trans>
                </Button>
                {confirmDelete === s.id ? (
                  <>
                    <Button
                      variant="destructive"
                      size="sm"
                      data-testid="mcp-delete-confirm"
                      onClick={async () => { await api.mcpDelete(s.id); clearTest(s.id); setConfirmDelete(null); if (editing.current === s.id) emptyForm(); await refresh() }}
                    >
                      <Trans>Elimina davvero</Trans>
                    </Button>
                    <Button variant="ghost" size="sm" data-testid="mcp-delete-cancel" onClick={() => setConfirmDelete(null)}>
                      <Trans>Annulla</Trans>
                    </Button>
                  </>
                ) : (
                  // the red word; the first click asks, the second takes the server away
                  <Button variant="destructive" size="sm" data-testid="mcp-delete-button" onClick={() => setConfirmDelete(s.id)}>
                    <Trans>Elimina</Trans>
                  </Button>
                )}
              </Row>
            )}
          />
        ))}
      </ListGroup>

      {importRows && (
        importRows.length === 0 ? (
          <Text size="small" tone="muted" shrink={false} data-testid="mcp-import-list"><Trans>Nessun server trovato nelle altre app.</Trans></Text>
        ) : (
          <ImportList
            groups={groupImportRows(importRows, servers.map((s) => s.name))}
            skipped={importSkipped}
            picks={importPicks}
            onPicks={setImportPicks}
            onCancel={() => { setImportRows(null); setImportPicks({}) }}
            onImport={() => { void applyImport() }}
          />
        )
      )}

      {/* the card: it adds a server, or edits the one chosen («Modifica») — the key fields start empty */}
      <Card testId="mcp-server-form">
        <Stack gap="block">
          <Text weight="semibold">{form.id ? t`Modifica ${form.name}` : <Trans>Aggiungi un server</Trans>}</Text>
          <Field label={t`Nome`}>
            <Input placeholder={t`Es. meteo`} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Row><Segmented<'cmd' | 'url'>
            label={t`Tipo`}
            value={form.transport === 'stdio' ? 'cmd' : 'url'}
            onChange={(v) => setForm({ ...form, transport: v === 'cmd' ? 'stdio' : 'http' })}
            options={[
              { value: 'cmd', label: t`Comando locale`, testId: 'mcp-type-cmd' },
              { value: 'url', label: t`Indirizzo`, testId: 'mcp-type-url' }
            ]}
          /></Row>
          {form.transport === 'stdio' ? (
            <>
              <Row gap="item" wrap>
                <Field label={t`Comando`} className="min-w-0 flex-1">
                  <Input placeholder={t`Es. node`} value={form.command ?? ''} onChange={(e) => setForm({ ...form, command: e.target.value })} />
                </Field>
                <Field label={t`Argomenti`} className="min-w-0 flex-1">
                  <Input placeholder={t`Separati da uno spazio`} value={(form.args ?? []).join(' ')} onChange={(e) => setForm({ ...form, args: e.target.value ? e.target.value.split(/\s+/) : [] })} />
                </Field>
              </Row>
              {/* E1: the VARIABLES of the server — rows name = value with the «segreto» checkbox; the secrets are saved ENCRYPTED and in the edit they are replaced, not read */}
              {envRows.length > 0 && (
                <Stack gap="tight" testId="mcp-env-rows">
                  {envRows.map((row, i) => (
                    <Row key={i} gap="tight" wrap>
                      <Input
                        className="min-w-0 flex-1"
                        placeholder={t`Nome (es. MATTERMOST_URL)`}
                        aria-label={t`Nome della variabile`}
                        value={row.name}
                        onChange={(e) => {
                          const name = e.target.value
                          setEnvRows((rows) => rows.map((r, j) => j === i ? { ...r, name, secret: name ? envNameLooksSecret(name) : r.secret } : r))
                        }}
                      />
                      <Text as="span" tone="muted" shrink={false}>=</Text>
                      <Input
                        className="min-w-0 flex-1"
                        type={row.secret ? 'password' : 'text'}
                        aria-label={t`Valore della variabile`}
                        placeholder={row.secret && row.saved ? t`salvato cifrato — scrivi per sostituire` : t`Valore`}
                        value={row.value}
                        onChange={(e) => setEnvRows((rows) => rows.map((r, j) => j === i ? { ...r, value: e.target.value } : r))}
                      />
                      <label className="flex shrink-0 items-center gap-1" title={t`Segreto (salvato cifrato)`}>
                        <Checkbox
                          data-testid="mcp-env-secret"
                          checked={row.secret}
                          onChange={(e) => setEnvRows((rows) => rows.map((r, j) => j === i ? { ...r, secret: e.target.checked } : r))}
                        />
                        <Text as="span" size="small" tone="muted" shrink={false}><Trans>segreto</Trans></Text>
                      </label>
                      <Button
                        variant="ghost"
                        size="sm"
                        icon
                        className="hover:text-destructive"
                        aria-label={t`Togli la variabile`}
                        title={t`Togli la variabile`}
                        data-testid="mcp-env-remove"
                        onClick={() => setEnvRows((rows) => rows.filter((_, j) => j !== i))}
                      >
                        <Icon icon={X} />
                      </Button>
                    </Row>
                  ))}
                </Stack>
              )}
              <Row>
                <Button variant="secondary" size="sm" data-testid="mcp-env-add" onClick={() => setEnvRows((rows) => [...rows, newEnvRow()])}>
                  <Trans>Aggiungi una variabile</Trans>
                </Button>
              </Row>
              {envRows.length > 0 && <Text size="small" tone="muted" shrink={false}>
                <Trans>Arrivano al comando come variabili d’ambiente. Quelle segrete si salvano cifrate: nell’elenco si vedono solo i nomi.</Trans>
              </Text>}
            </>
          ) : (
            <>
              <Field label={t`Indirizzo`}>
                <Input placeholder={t`Es. http://localhost:3001/mcp`} value={form.url ?? ''} onChange={(e) => setForm({ ...form, url: e.target.value })} />
              </Field>
              <Field label={t`Chiave, facoltativa`} aiuto={t`Salvata cifrata`}>
                <Input
                  type="password"
                  autoComplete="new-password"
                  placeholder={t`Incolla la chiave`}
                  value={editBearer}
                  onChange={(e) => setEditBearer(e.target.value)}
                />
              </Field>
            </>
          )}
          <Row gap="tight" className="justify-end">
            {/* «Annulla»: it leaves the edit (or empties the form of a new server); the way back to the plugins is the arrow of the header */}
            <Button variant="ghost" data-testid="mcp-cancel" onClick={emptyForm}>
              <Trans>Annulla</Trans>
            </Button>
            <Button
              data-testid="mcp-save"
              disabled={!form.name.trim()}
              onClick={async () => {
                // E1: the variables — the declaration and the non-secret values in the config, the SECRETS only in the encrypted parameter
                const env = saveEnvPayload(envRows)
                const withEnv = form.transport === 'stdio' && env.envSpec.length ? { ...form, envSpec: env.envSpec, envValues: env.envValues } : { ...form, envSpec: undefined, envValues: undefined }
                const secret: McpServerSecret | undefined = form.transport === 'http' && editBearer.trim()
                  ? { bearerToken: editBearer.trim() }
                  : form.transport === 'stdio' && Object.keys(env.envSecrets).length ? { env: env.envSecrets } : undefined
                const id = form.id || 'mcp_' + Date.now()
                const list = await api.mcpSave({ ...withEnv, id }, secret)
                const saved = list.find((server) => server.id === id)
                clearTest(id)
                setServers(list)
                emptyForm()
                // The daemon recomputes needsAuth and starts the check on save.
                if (saved?.enabled && !saved.needsAuth) void runTest(id, 'save')
              }}
            >
              <Trans>Salva</Trans>
            </Button>
          </Row>
        </Stack>
      </Card>
    </Stack>
  )
}
