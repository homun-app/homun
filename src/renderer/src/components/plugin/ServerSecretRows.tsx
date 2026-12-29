// PP2 (fase plugin-pulita): the SECRET rows of a plugin's column — the
// «Account» row of a server and, for a stdio server with secret variables,
// the row that counts them. «Cambia token» opens a password field on the
// spot, «Salva» sends only the secret (mcp:replace-secret) and the row shows
// the outcome of the test; headers and variables have a field for EVERY
// saved name — the names are read, the values never — and only the written
// ones are replaced; OAuth has nothing to change here: «Ricollega» is in the menu of the column.
// The state is the PURE reducer of lib/plugin-secret: the written value does
// not stay after saving.
import { useLingui, Trans } from '@lingui/react/macro'
import { msg } from '@lingui/core/macro'
import { api } from '../../store'
import { i18n } from '../../lib/i18n'
import type { McpServerInfo } from '../../../../shared/types'
import { Button } from '../ui/button'
import { Field } from '../ui/field'
import { Input } from '../ui/input'
import { Row } from '../ui/row'
import { PanelButton, PanelItem, PanelSection } from '../ui/side-panel'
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
  // the names are known only once they have arrived: until then the headers do not open
  const headerNames = names?.headers ?? []
  const envNames = server.transport === 'stdio' ? (names?.env ?? []) : []
  const save = (): void => { void submitSecret({ id: server.id, kind: state.kind, values: state.values, api, dispatch: onAction, onChanged }) }
  const title = accountTitleOf(server, names)
  const result = state.result !== null && state.result.kind !== 'env' ? state.result : null
  return (
    <PanelSection title={<Trans>Account</Trans>} testId="plugin-account-rows">
      <PanelItem
        name={title.charAt(0).toUpperCase() + title.slice(1)}
        note={result !== null ? <ResultText result={result} /> : undefined}
        end={kind === 'bearer' ? (
          <PanelButton data-testid="plugin-token-change" onClick={() => onAction({ type: 'open', kind: 'bearer' })}><Trans>Cambia token</Trans></PanelButton>
        ) : kind === 'headers' ? (
          <PanelButton data-testid="plugin-headers-change" disabled={!names} onClick={() => onAction({ type: 'open', kind: 'headers' })}><Trans>Cambia</Trans></PanelButton>
        ) : undefined}
        below={state.kind === 'bearer'
          ? <SecretFields kind="bearer" names={['token']} state={state} onAction={onAction} onSave={save} />
          : state.kind === 'headers' && headerNames.length > 0
            ? <SecretFields kind="headers" names={headerNames} state={state} onAction={onAction} onSave={save} />
            : undefined}
      />
      {envNames.length > 0 && (
        <PanelItem
          testId="plugin-env-row"
          name={t`Variabili segrete: ${envNames.length}`}
          note={state.result !== null && state.result.kind === 'env' ? <ResultText result={state.result} /> : undefined}
          end={state.kind === 'env' ? undefined : (
            <PanelButton data-testid="plugin-env-change" onClick={() => onAction({ type: 'open', kind: 'env' })}><Trans>Cambia</Trans></PanelButton>
          )}
          below={state.kind === 'env' ? <SecretFields kind="env" names={envNames} state={state} onAction={onAction} onSave={save} /> : undefined}
        />
      )}
    </PanelSection>
  )
}
