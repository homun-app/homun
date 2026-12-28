// PP2 (fase plugin-pulita): the SECRET rows of a plugin's column — the
// «Account» row of a server and, for a stdio server with secret variables,
// the row that counts them. «Cambia token» opens a password field on the
// spot, «Salva» sends only the secret (mcp:replace-secret) and the row shows
// the outcome of the test; headers and variables have a field for EVERY
// saved name — the names are read, the values never — and only the written
// ones are replaced; OAuth has «Ricollega» always, as the action of the row.
// The state is the PURE reducer of lib/plugin-secret: the written value does
// not stay after saving. Approved mockups (27 December 2026): the rows of
// ListGroup, the actions as secondary buttons, the editor under its row.
import { useLingui, Trans } from '@lingui/react/macro'
import { msg } from '@lingui/core/macro'
import { api } from '../../store'
import { i18n } from '../../lib/i18n'
import type { McpServerInfo } from '../../../../shared/types'
import { Button } from '../ui/button'
import { Field } from '../ui/field'
import { Input } from '../ui/input'
import { ListGroup } from '../ui/list-group'
import { ListRow } from '../ui/list-row'
import { Row } from '../ui/row'
import { Stack } from '../ui/stack'
import { Text } from '../ui/text'
import {
  accountKindOf, secretPayloadOf, submitSecret,
  type SecretEditAction, type SecretEditState, type SecretEditResult, type SecretKind, type ServerSecretNames
} from '../../lib/plugin-secret'

/** The outcome of the saving as text (the row colors it: good, bad, neutral). */
function ResultText({ result }: { result: SecretEditResult }): React.ReactNode {
  if (result.outcome === 'ok') return <Text as="span" size="small" tone="ok" shrink={false} data-testid="plugin-secret-result"><Trans>collegato</Trans></Text>
  if (result.outcome === 'fail' || result.outcome === 'error') {
    return <Text as="span" size="small" tone="destructive" shrink={false} data-testid="plugin-secret-result">{result.reason}</Text>
  }
  return <Text as="span" size="small" shrink={false} data-testid="plugin-secret-result"><Trans>salvato</Trans></Text>
}

/**
 * The fields of the editor: one per name (the token is one, «token» in the
 * testids). Password, empty (the old value is never read), with «Salva»
 * (clickable only with something written) and «Annulla». Enter saves, Esc
 * cancels.
 */
function SecretFields({ kind, names, state, onAction, onSave }: {
  kind: SecretKind
  names: string[]
  state: SecretEditState
  onAction(action: SecretEditAction): void
  onSave(): void
}): React.ReactNode {
  const { t } = useLingui()
  const canSave = !state.saving && Object.keys(secretPayloadOf(kind, state.values)).length > 0
  const fieldId = (name: string): string => `plugin-${kind === 'bearer' ? 'token' : kind}-${name}`
  return (
    <Stack gap="tight" className="w-full">
      {names.map((name) => (
        // the token field is named by its placeholder; a variable shows its name above
        <Field key={name} className="max-w-sentence" label={kind === 'bearer' ? t`Nuovo token` : name} htmlFor={fieldId(name)}>
          <Input
            id={fieldId(name)}
            type="password"
            autoComplete="new-password"
            spellCheck={false}
            data-testid={kind === 'bearer' ? 'plugin-token-input' : `plugin-${kind}-input-${name}`}
            aria-label={kind === 'bearer' ? t`Nuovo token` : name}
            placeholder={kind === 'bearer' ? t`Nuovo token — sostituisce quello salvato` : t`Nuovo valore — sostituisce quello salvato`}
            value={state.values[name] ?? ''}
            disabled={state.saving}
            onChange={(e) => onAction({ type: 'type', name, value: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && canSave) onSave()
              if (e.key === 'Escape') onAction({ type: 'cancel' })
            }}
          />
        </Field>
      ))}
      <Row gap="tight">
        <Button
          data-testid={`plugin-${kind === 'bearer' ? 'token' : kind}-save`}
          disabled={!canSave}
          onClick={onSave}
        >
          <Trans>Salva</Trans>
        </Button>
        <Button variant="ghost" data-testid={`plugin-${kind === 'bearer' ? 'token' : kind}-cancel`} disabled={state.saving} onClick={() => onAction({ type: 'cancel' })}>
          <Trans>Annulla</Trans>
        </Button>
      </Row>
    </Stack>
  )
}

/** What account a server has, in words from the data: OAuth, the company token, the headers, or none. */
export function accountTitleOf(server: McpServerInfo, names: ServerSecretNames | null | undefined): string {
  const kind = accountKindOf(server, names)
  const headerNames = names?.headers ?? []
  return kind === 'oauth' ? i18n._(msg`con il tuo account`)
    : kind === 'bearer' ? i18n._(msg`token aziendale`)
      : kind === 'headers' ? (names ? i18n._(msg`intestazioni: ${headerNames.length}`) : i18n._(msg`intestazioni`))
        : i18n._(msg`nessun account`)
}

/**
 * The account rows of a SERVER (the catalog connectors have theirs, in the
 * column): «Account» with its action and, when a stdio server has saved
 * secret variables, «variabili segrete: N» with its own. The editor opens
 * under its row, in the same item.
 */
export function ServerAccountRow({ server, names, state, onAction, onChanged }: {
  server: McpServerInfo
  /** the NAMES of the saved secrets (mcp:secret-names); null until they arrive */
  names?: ServerSecretNames | null
  state: SecretEditState
  onAction(action: SecretEditAction): void
  onChanged(): void
}): React.ReactNode {
  const { t } = useLingui()
  const kind = accountKindOf(server, names)
  // «Ricollega» is the action of OAuth — always, not only with needsReauth — and stays where the daemon asks for it on a non-OAuth server (as it was at the bottom of the card)
  const reconnect = kind === 'oauth' || server.needsReauth === true
  // the names are known only once they have arrived: until then the headers do not open
  const headerNames = names?.headers ?? []
  const envNames = server.transport === 'stdio' ? (names?.env ?? []) : []
  const save = (): void => { void submitSecret({ id: server.id, kind: state.kind, values: state.values, api, dispatch: onAction, onChanged }) }
  const title = accountTitleOf(server, names)
  const result = state.result !== null && state.result.kind !== 'env' ? state.result : null
  return (
    <ListGroup titolo={<Trans>Account</Trans>} testId="plugin-account-rows">
      <ListRow
        titolo={title}
        sottotitolo={result !== null ? <ResultText result={result} /> : undefined}
        azione={reconnect ? (
          <Button variant="secondary" size="sm" data-testid="plugin-reconnect" onClick={() => { void api.connectorsReconnectServer(server.id).then(onChanged).catch(() => undefined) }}>
            <Trans>Ricollega</Trans>
          </Button>
        ) : kind === 'bearer' ? (
          <Button variant="secondary" size="sm" data-testid="plugin-token-change" onClick={() => onAction({ type: 'open', kind: 'bearer' })}>
            <Trans>Cambia token</Trans>
          </Button>
        ) : kind === 'headers' ? (
          <Button variant="secondary" size="sm" data-testid="plugin-headers-change" disabled={!names} onClick={() => onAction({ type: 'open', kind: 'headers' })}>
            <Trans>Cambia</Trans>
          </Button>
        ) : undefined}
        below={state.kind === 'bearer'
          ? <SecretFields kind="bearer" names={['token']} state={state} onAction={onAction} onSave={save} />
          : state.kind === 'headers' && headerNames.length > 0
            ? <SecretFields kind="headers" names={headerNames} state={state} onAction={onAction} onSave={save} />
            : undefined}
      />
      {envNames.length > 0 && (
        <ListRow
          testId="plugin-env-row"
          titolo={t`variabili segrete: ${envNames.length}`}
          sottotitolo={state.result !== null && state.result.kind === 'env' ? <ResultText result={state.result} /> : undefined}
          azione={state.kind === 'env' ? undefined : (
            <Button variant="secondary" size="sm" data-testid="plugin-env-change" onClick={() => onAction({ type: 'open', kind: 'env' })}>
              <Trans>Cambia</Trans>
            </Button>
          )}
          below={state.kind === 'env' ? <SecretFields kind="env" names={envNames} state={state} onAction={onAction} onSave={save} /> : undefined}
        />
      )}
    </ListGroup>
  )
}
