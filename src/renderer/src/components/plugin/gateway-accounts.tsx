// CA2 (fase composio-account): the accounts of a connected Composio app in
// the column of the plugin — one row per account (the alias, the email in
// grey, «Da ricollegare» for the inactive ones) with «Rinomina» and «Togli»
// (with a confirmation), and under them «Aggiungi un altro account».
import { useState, type ReactNode } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { api } from '../../store'
import { i18n } from '../../lib/i18n'
import type { ComposioGatewayAppInfo } from '../../../../shared/types'
import { gatewayAccountRows, accountLimitMessage } from '../../lib/apps-view'
import { Plus } from '../ui/glyphs'
import { Icon } from '../ui/icon'
import { Input } from '../ui/input'
import { PanelButton, PanelItem, PanelSection } from '../ui/side-panel'
import { Stack } from '../ui/stack'
import { Text } from '../ui/text'

/** The active language. */
function uiLang(): 'it' | 'en' {
  return i18n.locale === 'en' ? 'en' : 'it'
}

export function GatewayAccountsSection({ app, appName, onChanged }: {
  app: ComposioGatewayAppInfo
  appName: string
  onChanged(): void
}): ReactNode {
  const { t } = useLingui()
  const rows = gatewayAccountRows(app)
  const [renaming, setRenaming] = useState<{ key: string; value: string } | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [limitCount, setLimitCount] = useState<number | null>(null)
  const [adding, setAdding] = useState(false)
  const [addAlias, setAddAlias] = useState('')

  if (rows.length === 0) return null

  const run = async (fn: () => Promise<{ ok: boolean; error?: string; accountCount?: number }>): Promise<void> => {
    setBusy(true)
    setError('')
    setLimitCount(null)
    try {
      const r = await fn()
      if (!r.ok) {
        if (r.error === 'account-limit') setLimitCount(r.accountCount ?? 5)
        else setError(r.error ?? 'error')
      } else {
        onChanged()
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  /** The name written on the spot (rename, add): the field of a row, 32 px high. */
  const nameField = 'h-control-sm w-40'

  return (
    <Stack gap="block" testId="app-accounts">
      <PanelSection title={<Trans>Account</Trans>}>
        {rows.map((row) => (
          <PanelItem
            key={row.key}
            testId={`app-account-${row.key}`}
            name={row.alias}
            note={row.reconnect
              ? <>{row.email ? <>{row.email}{' · '}</> : null}<Text as="span" size="inherit" tone="waiting"><Trans>Da ricollegare</Trans></Text></>
              : row.email}
            end={renaming?.key === row.key ? (
              <>
                <Input
                  autoFocus
                  className={nameField}
                  value={renaming.value}
                  onChange={(e) => setRenaming({ key: row.key, value: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && renaming.value.trim() && !busy) {
                      void run(() => api.composioGatewayRenameAccount(app.slug, row.key, renaming.value))
                      setRenaming(null)
                    }
                    if (e.key === 'Escape') setRenaming(null)
                  }}
                />
                <PanelButton primary
                  disabled={busy || !renaming.value.trim()}
                  onClick={() => {
                    void run(() => api.composioGatewayRenameAccount(app.slug, row.key, renaming.value))
                    setRenaming(null)
                  }}
                >
                  <Trans>Salva</Trans>
                </PanelButton>
                <PanelButton onClick={() => setRenaming(null)}>
                  <Trans>Annulla</Trans>
                </PanelButton>
              </>
            ) : removing === row.key ? (
              <>
                <PanelButton danger
                  disabled={busy}
                  onClick={() => {
                    void run(() => api.composioGatewayRemoveAccount(app.slug, row.key))
                    setRemoving(null)
                  }}
                >
                  <Trans>Togli davvero</Trans>
                </PanelButton>
                <PanelButton onClick={() => setRemoving(null)}>
                  <Trans>Annulla</Trans>
                </PanelButton>
              </>
            ) : (
              <>
                <PanelButton disabled={busy} onClick={() => setRenaming({ key: row.key, value: row.alias })}>
                  <Trans>Rinomina</Trans>
                </PanelButton>
                <PanelButton danger disabled={busy} onClick={() => setRemoving(row.key)}>
                  <Trans>Togli</Trans>
                </PanelButton>
              </>
            )}
          />
        ))}
        {/* CA2: «Aggiungi un altro account» — an optional name, the login as today */}
        {adding ? (
          <PanelItem
            name={(
              <Input
                autoFocus
                className={nameField}
                placeholder={t`lavoro, personale…`}
                value={addAlias}
                onChange={(e) => setAddAlias(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') { setAdding(false); setAddAlias('') }
                }}
              />
            )}
            end={(
              <>
                <PanelButton primary
                  disabled={busy}
                  onClick={() => {
                    void run(() => api.composioGatewayConnect(app.slug, appName, { another: true, alias: addAlias }))
                    setAdding(false)
                    setAddAlias('')
                  }}
                >
                  <Trans>Collega</Trans>
                </PanelButton>
                <PanelButton onClick={() => { setAdding(false); setAddAlias('') }}>
                  <Trans>Annulla</Trans>
                </PanelButton>
              </>
            )}
          />
        ) : (
          <PanelItem name={(
            <PanelButton data-testid="app-add-account" disabled={busy} onClick={() => setAdding(true)}><Icon icon={Plus} /><Trans>Aggiungi un altro account</Trans></PanelButton>
          )} />
        )}
      </PanelSection>
      {limitCount !== null && (
        <Text size="small" tone="muted" shrink={false} data-testid="app-account-limit">{accountLimitMessage(limitCount, appName, uiLang())}</Text>
      )}
      {error && <Text size="small" tone="destructive" shrink={false}>{error}</Text>}
    </Stack>
  )
}
