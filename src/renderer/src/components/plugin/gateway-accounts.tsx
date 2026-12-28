// CA2 (fase composio-account): the accounts of a connected Composio app in
// the column of the plugin — one row per account (the alias, the email in
// grey, «Da ricollegare» for the inactive ones) with «Rinomina» and «Togli»
// (with a confirmation), and under them «Aggiungi un altro account».
// Approved mockups (27 December 2026): the rows of ListGroup, the actions as
// secondary buttons.
import { useState, type ReactNode } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { Plus } from 'lucide-react'
import { api } from '../../store'
import { i18n } from '../../lib/i18n'
import type { ComposioGatewayAppInfo } from '../../../../shared/types'
import { gatewayAccountRows, accountLimitMessage } from '../../lib/apps-view'
import { Button } from '../ui/button'
import { Icon } from '../ui/icon'
import { Input } from '../ui/input'
import { ListGroup } from '../ui/list-group'
import { ListRow } from '../ui/list-row'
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
      <ListGroup titolo={<Trans>Account</Trans>}>
        {rows.map((row) => (
          <ListRow
            key={row.key}
            testId={`app-account-${row.key}`}
            titolo={row.alias}
            sottotitolo={row.reconnect
              ? <>{row.email ? <>{row.email}{' · '}</> : null}<Text as="span" size="inherit" tone="waiting"><Trans>Da ricollegare</Trans></Text></>
              : row.email}
            azione={renaming?.key === row.key ? (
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
                <Button
                  size="sm"
                  disabled={busy || !renaming.value.trim()}
                  onClick={() => {
                    void run(() => api.composioGatewayRenameAccount(app.slug, row.key, renaming.value))
                    setRenaming(null)
                  }}
                >
                  <Trans>Salva</Trans>
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setRenaming(null)}>
                  <Trans>Annulla</Trans>
                </Button>
              </>
            ) : removing === row.key ? (
              <>
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    void run(() => api.composioGatewayRemoveAccount(app.slug, row.key))
                    setRemoving(null)
                  }}
                >
                  <Trans>Togli davvero</Trans>
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setRemoving(null)}>
                  <Trans>Annulla</Trans>
                </Button>
              </>
            ) : (
              <>
                <Button variant="secondary" size="sm" disabled={busy} onClick={() => setRenaming({ key: row.key, value: row.alias })}>
                  <Trans>Rinomina</Trans>
                </Button>
                <Button variant="destructive" size="sm" disabled={busy} onClick={() => setRemoving(row.key)}>
                  <Trans>Togli</Trans>
                </Button>
              </>
            )}
          />
        ))}
        {/* CA2: «Aggiungi un altro account» — an optional name, the login as today */}
        {adding ? (
          <ListRow
            titolo={(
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
            azione={(
              <>
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    void run(() => api.composioGatewayConnect(app.slug, appName, { another: true, alias: addAlias }))
                    setAdding(false)
                    setAddAlias('')
                  }}
                >
                  <Trans>Collega</Trans>
                </Button>
                <Button variant="ghost" size="sm" onClick={() => { setAdding(false); setAddAlias('') }}>
                  <Trans>Annulla</Trans>
                </Button>
              </>
            )}
          />
        ) : (
          <ListRow
            clickable
            onClick={() => { if (!busy) setAdding(true) }}
            testId="app-add-account"
            segno={<Icon icon={Plus} className="text-muted-foreground" />}
            titolo={<Text as="span" size="inherit" tone="muted"><Trans>Aggiungi un altro account</Trans></Text>}
          />
        )}
      </ListGroup>
      {limitCount !== null && (
        <Text size="small" tone="muted" shrink={false} data-testid="app-account-limit">{accountLimitMessage(limitCount, appName, uiLang())}</Text>
      )}
      {error && <Text size="small" tone="destructive" shrink={false}>{error}</Text>}
    </Stack>
  )
}
