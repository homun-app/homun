// Settings → Vault (mockups approved on 27 December 2026): one sentence, five tabs of rows, and the
// protection of the chats at the foot. Values are never read back: they can only be replaced, and
// replacing keeps the id, so the item stays one and its "always on this site" consents with it.
// "From plugins" is read only: a credential is managed in the card of its plugin.
import { useEffect, useState, type ReactNode } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { sendForm, useGone } from '../lib/send-form'
import { api, useStore } from '../store'
import type { ServerSecretNames } from '../lib/plugin-secret'
import { Button } from './ui/button'
import { Field } from './ui/field'
import { Input } from './ui/input'
import { UnderlineTabs } from './ui/underline-tabs'
import { SettingsGroup } from './settings/SettingsGroup'
import { SettingsPage } from './settings/SettingsPage'
import { ROSSA_QUIETA, SettingsNote, SettingsRow } from './settings/SettingsRow'
import type { VaultItemInfoUi, FillGrantInfo } from '../../../shared/types'
import { Text } from './ui/text'
import { ChatProtection } from './ChatProtection'

type Scheda = 'login' | 'segreti' | 'plugins' | 'contatti' | 'concessioni'
type Contact = Awaited<ReturnType<typeof api.vaultGetContact>>

/** What a tab starts from (tests without effects; in the product the api loads it). */
export interface VaultTabInitial {
  tab?: Scheda
  items?: VaultItemInfoUi[]
  contacts?: Record<string, Contact>
  grants?: FillGrantInfo[]
  /** the key of the item whose form is open, or 'new' */
  editing?: string
  plugins?: { names: ServerSecretNames[]; servers: Array<{ id: string; name: string }> }
}

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e))
const split = (text: string): string[] => text.split(/[\n,;]/).map((x) => x.trim()).filter(Boolean)

export function VaultTab({ initial }: { initial?: VaultTabInitial }) {
  const { t } = useLingui()
  const [scheda, setScheda] = useState<Scheda>(initial?.tab ?? 'login')
  return (
    <SettingsPage>
      <p className="text-chat"><Trans>Password e chiavi restano cifrate sul tuo Mac. Non si possono rileggere, solo sostituire. I bot vedono i nomi, mai i valori, e per usarli ti chiedono il consenso.</Trans></p>
      <section className="flex flex-col gap-3">
        <UnderlineTabs<Scheda>
          testId="vault-tabs"
          label={t`Cassaforte`}
          value={scheda}
          onChange={setScheda}
          tabs={[['login', t`Login`], ['segreti', t`Segreti`], ['plugins', t`Dei plugin`], ['contatti', t`Contatti`], ['concessioni', t`Concessioni`]]}
        />
        {scheda === 'login' && <ItemsScheda key="login" kind="login" initial={initial} />}
        {scheda === 'segreti' && <ItemsScheda key="secret" kind="secret" initial={initial} />}
        {scheda === 'plugins' && <PluginsScheda initial={initial?.plugins} />}
        {scheda === 'contatti' && <ItemsScheda key="contact" kind="contact" initial={initial} />}
        {scheda === 'concessioni' && <GrantsScheda initial={initial?.grants} />}
      </section>
      <ChatProtection />
    </SettingsPage>
  )
}

/** Logins, secrets and contacts: the same rows, the form under the row it changes, one button to add. */
function ItemsScheda({ kind, initial }: { kind: VaultItemInfoUi['kind']; initial?: VaultTabInitial }) {
  const [items, setItems] = useState<VaultItemInfoUi[]>(initial?.items ?? [])
  const [contacts, setContacts] = useState<Record<string, Contact>>(initial?.contacts ?? {})
  const [editing, setEditing] = useState<string | null>(initial?.editing ?? null)
  const [error, setError] = useState('')

  const refresh = async (): Promise<void> => {
    try {
      const mine = (await api.vaultItems()).filter((i) => i.kind === kind)
      // the list carries names only: the address under a contact comes from the contact itself
      if (kind === 'contact') setContacts(Object.fromEntries(await Promise.all(mine.map(async (c) => [c.key, await api.vaultGetContact(c.key).catch(() => null)] as const))))
      setItems(mine)
      setError('')
    } catch (e) { setError(messageOf(e)) }
  }
  useEffect(() => { if (!initial) void refresh() }, [])

  const remove = async (key: string): Promise<void> => {
    try {
      await api.vaultDeleteItem(kind, key)
      setEditing((now) => now === key ? null : now)
    } catch (e) { setError(messageOf(e)); return }
    await refresh()
  }
  const form = (item?: VaultItemInfoUi): ReactNode => {
    const props = { onClose: () => setEditing(null), onSaved: refresh, onLost: (e: unknown) => setError(messageOf(e)) }
    if (kind === 'login') return <LoginForm item={item} {...props} />
    if (kind === 'secret') return <SecretForm item={item} names={items.map((i) => i.key)} {...props} />
    return <ContactForm item={item} contact={item && contacts[item.key]} {...props} />
  }
  const describe = (i: VaultItemInfoUi): ReactNode => {
    if (kind === 'secret') return <Trans>Salvata</Trans>
    if (kind === 'contact') return contacts[i.key]?.emails[0] ?? contacts[i.key]?.phones[0]
    const sites = (i.origins ?? []).join(', ')
    return i.hasTotp ? <Trans>{sites}, con i codici temporanei</Trans> : sites
  }

  return (
    <div>
      {kind === 'secret' && <Text size="small" tone="muted"><Trans>Servono ai comandi dei bot. Il valore non compare mai nella chat.</Trans></Text>}
      {kind === 'contact' && <Text size="small" tone="muted"><Trans>I bot li vedono, perché servono a scrivere le bozze. Sul Mac sono cifrati.</Trans></Text>}
      {error !== '' && <SettingsNote tone="destructive">{error}</SettingsNote>}
      <SettingsGroup
        action={editing === 'new' ? undefined : (
          <Button variant="secondary" data-testid={`vault-add-${kind}`} onClick={() => setEditing('new')}>
            {kind === 'login' ? <Trans>Aggiungi un login</Trans> : kind === 'secret' ? <Trans>Aggiungi un segreto</Trans> : <Trans>Aggiungi un contatto</Trans>}
          </Button>
        )}
      >
        {items.flatMap((i) => [
          <SettingsRow
            key={i.key}
            testId={`vault-item-${i.key}`}
            title={i.label}
            description={describe(i)}
            control={<>
              <Button variant="secondary" size="sm" disabled={kind === 'contact' && !contacts[i.key]} onClick={() => setEditing(i.key)}>
                {kind === 'contact' ? <Trans>Modifica</Trans> : <Trans>Sostituisci</Trans>}
              </Button>
              <Button variant="secondary" size="sm" className={ROSSA_QUIETA} onClick={() => void remove(i.key)}><Trans>Elimina</Trans></Button>
            </>}
          />,
          ...(editing === i.key ? [<div key={`${i.key}-form`}>{form(i)}</div>] : [])
        ])}
        {editing === 'new' && form()}
      </SettingsGroup>
    </div>
  )
}

interface FormProps {
  /** the item being replaced: its id goes back to the engine, so it does not become a second one */
  item?: VaultItemInfoUi
  onClose(): void
  onSaved(): Promise<void>
  /** it was not saved, and the form is no longer there to say it */
  onLost(error: unknown): void
}

/** The fields, what went wrong, and the two answers. */
function VaultForm({ children, ready, save, onClose, onSaved, onLost }: { children: ReactNode; ready: boolean; save(): Promise<unknown> } & Omit<FormProps, 'item'>) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const gone = useGone()
  const submit = (): Promise<void> => {
    setBusy(true); setError('')
    return sendForm(gone, save, { close: onClose, saved: onSaved, lost: onLost, failed: (e) => { setError(messageOf(e)); setBusy(false) } })
  }
  return (
    <div className="flex flex-col gap-row-gap py-row-pad" data-testid="vault-form">
      {children}
      {error !== '' && <Text size="small" tone="destructive" role="alert">{error}</Text>}
      <div className="flex items-center gap-2">
        <Button variant="secondary" disabled={!ready || busy} onClick={() => void submit()}><Trans>Salva</Trans></Button>
        <Button variant="ghost" disabled={busy} onClick={onClose}><Trans>Annulla</Trans></Button>
      </div>
    </div>
  )
}

function LoginForm({ item, ...rest }: FormProps) {
  const { t } = useLingui()
  const [label, setLabel] = useState(item?.label ?? '')
  const [origins, setOrigins] = useState((item?.origins ?? []).join(', '))
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [totp, setTotp] = useState('')
  return (
    <VaultForm
      {...rest}
      ready={!!label.trim() && !!origins.trim() && !!username && !!password}
      save={() => api.vaultSaveLogin({ ...(item ? { id: item.key } : {}), label, origins: split(origins), username, password, ...(totp ? { totp } : {}) })}
    >
      <Field label={<Trans>Nome</Trans>} htmlFor="vault-login-name">
        <Input id="vault-login-name" autoFocus={!item} value={label} onChange={(e) => setLabel(e.target.value)} />
      </Field>
      <Field label={<Trans>Siti</Trans>} htmlFor="vault-login-sites" aiuto={<Trans>L’indirizzo esatto, con https. Se sono più di uno, separali con una virgola.</Trans>}>
        <Input id="vault-login-sites" placeholder={t`https://rossi.example`} value={origins} onChange={(e) => setOrigins(e.target.value)} />
      </Field>
      <Field label={<Trans>Nome utente</Trans>} htmlFor="vault-login-user">
        <Input id="vault-login-user" type="password" autoComplete="off" autoFocus={!!item} value={username} onChange={(e) => setUsername(e.target.value)} />
      </Field>
      <Field label={<Trans>Password</Trans>} htmlFor="vault-login-password" aiuto={item ? <Trans>Se cambiano, i bot tornano a chiedere anche dove avevi scelto «sempre».</Trans> : undefined}>
        <Input id="vault-login-password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <Field
        label={<Trans>Chiave dei codici temporanei, facoltativa</Trans>}
        htmlFor="vault-login-totp"
        // the engine seals the whole login again: a code key left out is gone
        aiuto={item?.hasTotp ? <Trans>Questo login ne ha una. Scrivila di nuovo, altrimenti si perde.</Trans> : undefined}
      >
        <Input id="vault-login-totp" type="password" autoComplete="off" value={totp} onChange={(e) => setTotp(e.target.value)} />
      </Field>
    </VaultForm>
  )
}

function SecretForm({ item, names, ...rest }: FormProps & { names: string[] }) {
  const { t } = useLingui()
  const [name, setName] = useState(item?.key ?? '')
  const [value, setValue] = useState('')
  const taken = !item && names.includes(name.trim())
  return (
    <VaultForm {...rest} ready={!!name.trim() && !!value} save={() => api.vaultStore(name.trim(), value)}>
      {!item && (
        <Field label={<Trans>Nome</Trans>} htmlFor="vault-secret-name" aiuto={taken ? <Trans>Esiste già: salvando la sostituisci.</Trans> : undefined}>
          <Input id="vault-secret-name" autoFocus placeholder={t`CHIAVE_MAGAZZINO`} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
      )}
      <Field label={<Trans>Valore</Trans>} htmlFor="vault-secret-value">
        <Input id="vault-secret-value" type="password" autoComplete="off" autoFocus={!!item} value={value} onChange={(e) => setValue(e.target.value)} />
      </Field>
    </VaultForm>
  )
}

function ContactForm({ item, contact, ...rest }: FormProps & { contact?: Contact }) {
  const [name, setName] = useState(contact?.name ?? '')
  const [emails, setEmails] = useState((contact?.emails ?? []).join(', '))
  const [phones, setPhones] = useState((contact?.phones ?? []).join(', '))
  const [address, setAddress] = useState(contact?.address ?? '')
  const [notes, setNotes] = useState(contact?.notes ?? '')
  return (
    <VaultForm
      {...rest}
      ready={!!name.trim()}
      save={() => api.vaultSaveContact({ ...(item ? { id: item.key } : {}), name, emails: split(emails), phones: split(phones), ...(address ? { address } : {}), ...(notes ? { notes } : {}) })}
    >
      <Field label={<Trans>Nome</Trans>} htmlFor="vault-contact-name">
        <Input id="vault-contact-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label={<Trans>Email</Trans>} htmlFor="vault-contact-emails" aiuto={<Trans>Se sono più di una, separale con una virgola.</Trans>}>
        <Input id="vault-contact-emails" value={emails} onChange={(e) => setEmails(e.target.value)} />
      </Field>
      <Field label={<Trans>Telefoni</Trans>} htmlFor="vault-contact-phones">
        <Input id="vault-contact-phones" value={phones} onChange={(e) => setPhones(e.target.value)} />
      </Field>
      <Field label={<Trans>Indirizzo</Trans>} htmlFor="vault-contact-address">
        <Input id="vault-contact-address" value={address} onChange={(e) => setAddress(e.target.value)} />
      </Field>
      <Field label={<Trans>Note</Trans>} htmlFor="vault-contact-notes">
        <Input id="vault-contact-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
    </VaultForm>
  )
}

/** The "always on this site" consents: one login on one site, revoked one by one. */
function GrantsScheda({ initial }: { initial?: FillGrantInfo[] }) {
  const { t, i18n } = useLingui()
  const agents = useStore((s) => s.agents)
  const [grants, setGrants] = useState<FillGrantInfo[] | null>(initial ?? null)
  const [error, setError] = useState('')
  const refresh = async (): Promise<void> => {
    try { setGrants(await api.fillGrants()); setError('') } catch (e) { setError(messageOf(e)) }
  }
  useEffect(() => { if (!initial) void refresh() }, [])
  const revoke = async (id: number): Promise<void> => {
    try { await api.fillGrantRevoke(id) } catch (e) { setError(messageOf(e)); return }
    await refresh()
  }
  return (
    <div>
      <Text size="small" tone="muted"><Trans>Il bot compila quel login su quel sito senza chiedere ogni volta.</Trans></Text>
      {error !== '' && <SettingsNote tone="destructive">{error}</SettingsNote>}
      {grants?.length === 0 && <Text size="small" tone="muted"><Trans>Nessuna concessione: per compilare un login i bot chiedono ogni volta.</Trans></Text>}
      <SettingsGroup>
        {grants?.map((g) => {
          const { label } = g
          const site = g.origin.replace(/^https:\/\//, '')
          const who = g.agentId === null ? t`Tutti i bot` : agents.find((a) => a.id === g.agentId)?.name ?? t`Un bot eliminato`
          const since = new Date(g.createdAt)
          const day = since.toLocaleDateString(i18n.locale, { day: 'numeric', month: 'long', ...(since.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) })
          return (
            <SettingsRow
              key={g.id}
              title={<Trans>{label} su {site}</Trans>}
              description={/^(8|11) /.test(day) ? <Trans>{who}, dall’{day}</Trans> : <Trans>{who}, dal {day}</Trans>}
              control={<Button variant="secondary" size="sm" onClick={() => void revoke(g.id)}><Trans>Revoca</Trans></Button>}
            />
          )
        })}
      </SettingsGroup>
    </div>
  )
}

/** Read only: which plugins keep a secret and of what kind, never a name or a value. */
function PluginsScheda({ initial }: { initial?: VaultTabInitial['plugins'] }) {
  const { t } = useLingui()
  const setSettingsOpen = useStore((s) => s.setSettingsOpen)
  const openPlugin = useStore((s) => s.openPlugin)
  const [names, setNames] = useState<ServerSecretNames[] | null>(initial?.names ?? null)
  const [servers, setServers] = useState<Array<{ id: string; name: string }>>(initial?.servers ?? [])
  const [error, setError] = useState('')
  useEffect(() => {
    if (initial) return
    // names and servers arrive together: a row never shows a technical id in place of the name
    void Promise.all([api.mcpSecretNames(), api.mcpList().catch(() => [])])
      .then(([list, all]) => {
        setServers(all.map((s) => ({ id: s.id, name: s.name })))
        setNames(list)
      })
      .catch((e) => setError(messageOf(e)))
  }, [])
  const typeOf = (n: ServerSecretNames): string => {
    const parts: string[] = []
    if (n.bearer) parts.push(t`Chiave di accesso`)
    if (n.headers.length > 0) parts.push(t`Intestazioni: ${n.headers.length}`)
    if (n.env.length > 0) parts.push(t`Variabili segrete: ${n.env.length}`)
    return parts.join(', ')
  }
  return (
    <div data-testid="vault-plugins">
      <Text size="small" tone="muted"><Trans>Si cambiano nella scheda di ogni plugin. Qui vedi solo quali sono, mai i valori.</Trans></Text>
      {error !== '' && <SettingsNote tone="destructive">{error}</SettingsNote>}
      {names?.length === 0 && <Text size="small" tone="muted"><Trans>Nessun plugin con un segreto salvato.</Trans></Text>}
      <SettingsGroup>
        {names?.map((n) => (
          <SettingsRow
            key={n.id}
            testId={`vault-plugin-row-${n.id}`}
            title={<span data-testid={`vault-plugin-name-${n.id}`}>{servers.find((s) => s.id === n.id)?.name ?? n.id}</span>}
            description={<span data-testid={`vault-plugin-type-${n.id}`}>{typeOf(n)}</span>}
            control={(
              <Button
                variant="secondary"
                size="sm"
                data-testid={`vault-plugin-open-${n.id}`}
                onClick={() => { setSettingsOpen(false); openPlugin({ kind: 'server', serverId: n.id, tab: 'accounts' }) }}
              >
                <Trans>Apri la scheda</Trans>
              </Button>
            )}
          />
        ))}
      </SettingsGroup>
    </div>
  )
}
