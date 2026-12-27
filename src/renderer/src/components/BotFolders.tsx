// fase cartelle-mac (CM1): la sezione «Cartelle» del foglio «Impostazioni del
// bot» — le cartelle del Mac collegate al bot, con nome, percorso abbreviato
// e il permesso («Solo lettura» / «Lettura e scrittura») che si cambia lì;
// «Collega una cartella» apre la finestra di sistema (dialog:pick-folder del
// main, solo cartelle); «togli» è un bottone solo icona, con aria-label.
// Composta SOLO con il catalogo ui/ (Section, FlatList, FlatRow, Icon, Select,
// Button, Text): il tetto non sale. I rifiuti del confine (casa intera,
// radice, zone segrete) arrivano come testo dal daemon, nel catalogo UI.
import { useLayoutEffect, useRef, useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { msg } from '@lingui/core/macro'
import { Folder, FolderPlus, X } from 'lucide-react'
import { api } from '../store'
import { ipcErrorMessage } from '../lib/ipc-error'
import type { AgentFolderInfo, AgentFolderMode } from '../../../shared/types'
import { SettingsGroup } from './settings/SettingsGroup'
import { SettingsRow, FIELD_ROW_CLS } from './settings/SettingsRow'
import { cn } from '../lib/utils'
import { Button } from './ui/button'
import { FlatList, FlatRow } from './ui/flat-list'
import { Icon } from './ui/icon'
import { Select } from './ui/select'
import { Section } from './ui/section'
import { Text } from './ui/text'

export interface BotFoldersProps {
  /** null = sta caricando */
  folders: AgentFolderInfo[] | null
  /** il rifiuto del daemon in parole (o null) */
  error?: string | null
  busy?: boolean
  unavailable?: boolean
  onRetry?(): void
  onLink(): void
  onRemove(path: string): void
  onMode(path: string, mode: AgentFolderMode): void
}

/** La sezione, PURA: i dati e le mosse entrano dalle prop. */
export function BotFoldersSection({ folders, error, busy, unavailable, onRetry, onLink, onRemove, onMode }: BotFoldersProps) {
  const { i18n } = useLingui()
  return (
    <Section
      title={<Trans>Cartelle</Trans>}
      testId="bot-sheet-folders"
      action={unavailable ? (
        <Button variant="ghost" size="sm" disabled={busy} onClick={onRetry} data-testid="bot-folders-retry">
          <Trans>Riprova</Trans>
        </Button>
      ) : (
        <Button variant="ghost" size="sm" disabled={busy || folders === null} onClick={onLink} data-testid="bot-folder-add">
          <Icon icon={FolderPlus} /> <Trans>Collega una cartella</Trans>
        </Button>
      )}
    >
      {unavailable ? (
        <Text role="alert" size="small" tone="destructive" shrink={false}>
          <Trans>Impossibile verificare le cartelle collegate.</Trans>
        </Text>
      ) : folders === null ? (
        <Text size="small" tone="muted" shrink={false}><Trans>caricamento…</Trans></Text>
      ) : folders.length === 0 ? (
        <Text size="small" tone="muted" shrink={false} testId="bot-folders-empty">
          <Trans>Nessuna cartella: il bot non cerca né legge i file del Mac.</Trans>
        </Text>
      ) : (
        <FlatList testId="bot-folders">
          {folders.map((f) => (
            <FlatRow
              key={f.path}
              testId="bot-folder"
              leading={<Icon icon={Folder} />}
              title={f.name}
              subtitle={f.shortPath}
              trailing={(
                <>
                  <Select
                    aria-label={i18n.t(msg`Il permesso su ${f.name}`)}
                    disabled={busy}
                    value={f.mode}
                    onChange={(e) => onMode(f.path, e.target.value as AgentFolderMode)}
                    className="w-auto"
                    data-testid="bot-folder-mode"
                  >
                    <option value="read"><Trans>Solo lettura</Trans></option>
                    <option value="write"><Trans>Lettura e scrittura</Trans></option>
                  </Select>
                  <Button
                    variant="ghost"
                    size="sm"
                    icon
                    aria-label={i18n.t(msg`Togli ${f.name}`)}
                    disabled={busy}
                    onClick={() => onRemove(f.path)}
                    data-testid="bot-folder-remove"
                  >
                    <Icon icon={X} />
                  </Button>
                </>
              )}
            />
          ))}
        </FlatList>
      )}
      {error ? (
        <Text role="alert" size="small" tone="destructive" shrink={false} testId="bot-folder-error">{error}</Text>
      ) : null}
    </Section>
  )
}

/** The same folders as a group of Settings. */
export function FolderRows({ folders, error, busy, unavailable, onRetry, onLink, onRemove, onMode }: BotFoldersProps) {
  const { t } = useLingui()
  return <SettingsGroup label={<Trans>Cartelle</Trans>} footer={<Trans>Senza cartelle, il bot non cerca né legge i file del Mac.</Trans>}
    action={unavailable
      ? <Button variant="secondary" size="sm" disabled={busy} onClick={onRetry} data-testid="bot-folders-retry"><Trans>Riprova</Trans></Button>
      : <Button variant="secondary" size="sm" disabled={busy || folders === null} onClick={onLink} data-testid="bot-folder-add"><Trans>Collega una cartella</Trans></Button>}>
    {folders?.map(f => {
      const name = f.name
      return <SettingsRow key={f.path} testId="bot-folder" title={name} description={f.shortPath} control={<>
        <Select className={cn(FIELD_ROW_CLS, 'w-auto')} aria-label={t`Il permesso su ${name}`} disabled={busy} value={f.mode} data-testid="bot-folder-mode"
          onChange={e => onMode(f.path, e.target.value as AgentFolderMode)}>
          <option value="read">{t`Solo lettura`}</option>
          <option value="write">{t`Lettura e scrittura`}</option>
        </Select>
        <Button variant="ghost" size="sm" icon aria-label={t`Togli ${name}`} disabled={busy} onClick={() => onRemove(f.path)} data-testid="bot-folder-remove"><Icon icon={X} /></Button>
      </>} />
    })}
    {unavailable && <Text role="alert" size="small" tone="destructive" shrink={false}><Trans>Impossibile verificare le cartelle collegate.</Trans></Text>}
    {error && <Text role="alert" size="small" tone="destructive" shrink={false} testId="bot-folder-error">{error}</Text>}
  </SettingsGroup>
}

type FolderClient = Pick<typeof api, 'listAgentFolders' | 'pickFolder' | 'addAgentFolder' | 'removeAgentFolder' | 'setAgentFolderMode'>
type FolderState = Pick<BotFoldersProps, 'folders' | 'error' | 'unavailable' | 'busy'>

// One instance per open settings sheet. Closing it invalidates pending
// callbacks, even when the next sheet belongs to the same bot.
export function createFolderSession(agentId: string, client: FolderClient, publish: (state: FolderState) => void) {
  let closed = false
  let state: FolderState = { folders: null }
  const update = (patch: Partial<FolderState>) => {
    if (closed) return
    state = { ...state, ...patch }
    publish(state)
  }
  const read = async () => {
    if (closed) return
    try {
      const folders = await client.listAgentFolders(agentId)
      update({ folders, unavailable: false, busy: false })
    } catch {
      update({ folders: null, unavailable: true, busy: false })
    }
  }
  const change = async (action: () => Promise<unknown>) => {
    if (closed || state.busy || !state.folders) return
    update({ busy: true })
    try {
      if (await action() === null) {
        update({ busy: false })
        return
      }
      update({ error: null })
    } catch (e) {
      update({ error: ipcErrorMessage(e) })
    }
    await read()
  }
  return {
    close: () => { closed = true },
    refresh: async () => {
      if (closed || state.busy) return
      update({ busy: true })
      await read()
    },
    link: () => change(async () => {
      const picked = await client.pickFolder()
      return picked && !closed ? client.addAgentFolder(agentId, picked) : null
    }),
    remove: (path: string) => change(() => client.removeAgentFolder(agentId, path)),
    mode: (path: string, mode: AgentFolderMode) => change(() => client.setAgentFolderMode(agentId, path, mode))
  }
}

export function BotFolders({ agentId, rows }: { agentId: string; rows?: boolean }) {
  const [state, setState] = useState<FolderState>({ folders: null })
  const session = useRef<ReturnType<typeof createFolderSession> | null>(null)
  useLayoutEffect(() => {
    const current = createFolderSession(agentId, api, setState)
    session.current = current
    void current.refresh()
    return current.close
  }, [agentId])
  const View = rows ? FolderRows : BotFoldersSection
  return (
    <View
      {...state}
      onRetry={() => void session.current?.refresh()}
      onLink={() => void session.current?.link()}
      onRemove={(path) => void session.current?.remove(path)}
      onMode={(path, mode) => void session.current?.mode(path, mode)}
    />
  )
}
