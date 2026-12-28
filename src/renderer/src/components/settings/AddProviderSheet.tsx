// «Aggiungi una fonte» (mockups approved on 27 December 2026): one card, at the top of Settings ›
// Models or over the page when a model picker opens it. The key is tried and saved by the hook it
// shares with the first-run guide (lib/use-provider-setup). ProviderMark, the logo of a service,
// lives here too.
import { useEffect, useState } from 'react'
import { useLingui, Trans, Plural } from '@lingui/react/macro'
import { Server } from 'lucide-react'
import { api, useStore } from '../../store'
import type { MainModel, ProviderKind, ProviderPublic } from '../../../../shared/types'
import { KNOWN_BASE_URLS } from '../../../../main/agent/live-models'
import { providerLogoUrl, providerLogoSvg } from '../../lib/provider-logos'
import { CONNECTABLE_KINDS } from '../../lib/model-select'
import { KIND_LABELS, probeButtonDisabled, providerForm, suggestedNameOf, useProviderSetup } from '../../lib/use-provider-setup'
import { cn } from '../../lib/utils'
import { Button } from '../ui/button'
import { Card } from '../ui/card'
import { Field } from '../ui/field'
import { X } from '../ui/glyphs'
import { Icon } from '../ui/icon'
import { Input } from '../ui/input'
import { ListGroup } from '../ui/list-group'
import { Segmented } from '../ui/segmented'
import { Select } from '../ui/select'
import { Text } from '../ui/text'
import { SettingsRow } from './SettingsRow'

export { KIND_LABELS }

/**
 * DS1: i loghi delle app sono 40 px nelle testate di scheda e 32 px nelle
 * righe (prima 44 e 28). Il raggio segue la misura — quello delle superfici
 * sul 40, quello dei controlli sul 32 — e l'iniziale (per i tipi senza logo)
 * è la metà della piastrella.
 */
const MISURA = {
  md: 'size-10 rounded-surface text-title',
  sm: 'size-8 rounded-control text-reading',
  xs: 'size-5 rounded-control text-caption'
} as const

/**
 * La piastrella del tipo: il logo vero se c'è, l'iniziale altrimenti (I2.4).
 *  U5 (fase prima-release): i loghi MONOCROMI (Anthropic, OpenAI — Simple
 *  Icons, CC0) si rendono INLINE col colore del testo, SENZA piastrella:
 *  dentro un <img> un SVG non eredita currentColor. Un solo componente per
 *  tutti i loghi: guida, Impostazioni › Modelli, foglio, scelta del modello.
 */
export function ProviderMark({ kind, name, size = 'md', tile }: {
  kind: ProviderKind | string
  name: string
  size?: 'xs' | 'sm' | 'md'
  /** on a quiet tile, as in the list of the sources: marks of any shape line up */
  tile?: boolean
}) {
  const url = providerLogoUrl(kind as ProviderKind)
  const dim = cn(MISURA[size], tile && 'bg-muted', tile && size !== 'xs' && 'border')
  const mono = providerLogoSvg(kind as ProviderKind)
  // U6: il compatibile e il custom non sono un'azienda: icona GENERICA Server, monocroma.
  // La misura dell'icona è scritta FISSA in ciascun ramo (la guarda la guardia: un'espressione no)
  if (kind === 'openai-compatible' || kind === 'custom') {
    return (
      <span className={cn(dim, 'grid shrink-0 place-items-center text-foreground', !tile && 'bg-card')} title={name}>
        {size === 'md' ? <Server className="size-5" aria-hidden="true" /> : <Server className="size-4" aria-hidden="true" />}
      </span>
    )
  }
  if (mono) {
    return (
      <span
        className={cn(dim, 'grid shrink-0 place-items-center text-foreground [&>svg]:size-3/4')}
        title={name}
        dangerouslySetInnerHTML={{ __html: mono }}
      />
    )
  }
  if (url) {
    return (
      <span className={cn(dim, 'grid shrink-0 place-items-center overflow-hidden dark:bg-white', !tile && 'bg-card')} title={name}>
        <img src={url} alt="" className="size-3/4 object-contain" draggable={false} />
      </span>
    )
  }
  return (
    <span className={cn(dim, 'grid shrink-0 place-items-center font-semibold', !tile && 'bg-card')}>
      {name.slice(0, 1).toUpperCase()}
    </span>
  )
}

export interface AddProviderSheetProps {
  /** il tipo già scelto (da «Collega» nel ModelSelect) */
  initialKind?: ProviderKind | null
  /** in the page, as a card at the top, instead of over everything */
  inline?: boolean
  onClose(): void
  /** collegamento riuscito: l'id del provider appena salvato */
  onSaved(providerId: string): void
}

type Group = 'key' | 'mac' | 'server'
const kindsOf = (group: Group): ProviderKind[] => CONNECTABLE_KINDS.filter((c) => c.group === group).map((c) => c.kind)
const LOCAL: ReadonlyArray<{ kind: 'ollama' | 'lmstudio'; site: string; address: string }> = [
  { kind: 'ollama', site: 'ollama.com', address: 'http://127.0.0.1:11434' },
  { kind: 'lmstudio', site: 'lmstudio.ai', address: 'http://127.0.0.1:1234' }
]

/** «Aggiungi una fonte»: with a key, on this Mac, or another server. */
export function AddProviderSheet({ initialKind, inline, onClose, onSaved }: AddProviderSheetProps) {
  const { t } = useLingui()
  const refreshProviders = useStore((s) => s.refreshProviders)
  const connected = useStore((s) => s.providers)
  const firstKey = kindsOf('key').find((k) => !connected.some((p) => p.kind === k)) ?? kindsOf('key')[0]!
  const [kind, setKind] = useState<ProviderKind>(initialKind ?? firstKey)
  const setup = useProviderSetup(kind, { autoProbe: true })
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [serverName, setServerName] = useState('')
  // U6: il modello scritto a mano quando il servizio non elenca i suoi
  const [manualModel, setManualModel] = useState('')
  const [failed, setFailed] = useState(false)
  const { apiKey, baseUrl, probe, busy, effectiveBaseUrl, setApiKey, setBaseUrl, reset, probeNow } = setup
  const group: Group = setup.group ?? 'key'
  // — sul Mac —
  const [scanning, setScanning] = useState(false)
  const [found, setFound] = useState<ProviderPublic[] | null>(null)
  const [scanError, setScanError] = useState(false)
  /** the local app whose address is being written by hand */
  const [byHand, setByHand] = useState(false)

  const scan = (): void => {
    setScanning(true)
    setScanError(false)
    void api.discoverProviders()
      .then((list) => setFound(list.filter((p) => p.discovered)))
      .catch(() => setScanError(true))
      .finally(() => setScanning(false))
  }
  // «Sul tuo Mac»: la ricerca parte da sola
  useEffect(() => { if (group === 'mac') scan() }, [group])

  /** Another service starts from empty fields: a key written for one never goes to another. */
  const choose = (next: ProviderKind): void => {
    setKind(next); reset(); setManualModel(''); setByHand(false); setShowAdvanced(false); setFailed(false)
  }

  const probeErrorText = (code: string): string =>
    code === 'invalid-key' ? t`La chiave non è valida`
      : code === 'unreachable' ? t`Il servizio non risponde`
        : t`La prova non è riuscita`

  const form = providerForm({ group, serverName, baseUrl: effectiveBaseUrl, manualModel, probe })
  const local = found?.find((p) => p.kind === kind) ?? found?.[0]
  const ready = group !== 'mac' ? form.complete : byHand ? !!baseUrl.trim() : !!local
  const connect = async (): Promise<void> => {
    setFailed(false)
    // an app found on this Mac is already among the sources: the search itself adds it
    if (group === 'mac' && !byHand) {
      await refreshProviders()
      if (local) onSaved(local.id)
      return
    }
    const id = await setup.save({ name: group === 'server' ? form.name || 'Server' : undefined })
    if (!id) return
    if (form.model && !(await api.settingsGet<MainModel | null>('models.main', null))) {
      await api.settingsSet('models.main', { providerId: id, model: form.model, thinking: null })
    }
    onSaved(id)
  }

  const keyField = (
    <Field
      label={group === 'server' ? <Trans>Chiave, se il server la chiede</Trans> : <Trans>Chiave</Trans>}
      htmlFor="sandbot-addprovider-key"
    >
      <div className="flex items-center gap-2">
        <Input
          id="sandbot-addprovider-key"
          className="min-w-0 flex-1"
          type="password"
          placeholder={t`Incolla la chiave`}
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
        />
        <Button variant="secondary" disabled={probeButtonDisabled({ probing: probe.probing, apiKey, baseUrl: effectiveBaseUrl, needsAddress: group === 'server' })} onClick={probeNow}>
          <Trans>Prova</Trans>
        </Button>
      </div>
    </Field>
  )

  const card = (
    <Card
      testId="add-source"
      className={cn('flex w-full flex-col gap-block', !inline && 'max-h-[min(640px,calc(100vh-64px))] max-w-lg overflow-y-auto scroll-thin shadow-soft')}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center gap-2">
        <Text as="strong" weight="semibold" className="flex-1"><Trans>Aggiungi una fonte</Trans></Text>
        <Button variant="ghost" icon size="sm" aria-label={t`Chiudi`} onClick={onClose}><Icon icon={X} /></Button>
      </div>
      <Segmented<Group>
        label={t`Tipo di fonte`}
        value={group}
        onChange={(g) => choose(g === 'key' ? firstKey : kindsOf(g)[0]!)}
        wide
        options={[
          { value: 'key', label: <Trans>Con una chiave</Trans> },
          { value: 'mac', label: <Trans>Sul tuo Mac</Trans> },
          { value: 'server', label: <Trans>Un altro server</Trans> }
        ]}
      />

      {group === 'key' && <>
        <Select aria-label={t`Servizio`} value={kind} onChange={(e) => choose(e.target.value as ProviderKind)}>
          {kindsOf('key').map((k) => <option key={k} value={k}>{KIND_LABELS[k]}</option>)}
        </Select>
        {keyField}
        {showAdvanced && (
          <Field label={<Trans>Indirizzo</Trans>} htmlFor="add-source-address">
            <Input id="add-source-address" placeholder={KNOWN_BASE_URLS[kind] ?? ''} value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} />
          </Field>
        )}
      </>}

      {group === 'mac' && (
        <ListGroup>
          {LOCAL.map(({ kind: k, site, address }) => {
            const here = !!found?.some((p) => p.kind === k)
            const missing = found !== null && !here
            return (
              <div key={k}>
                <SettingsRow
                  title={KIND_LABELS[k]}
                  description={missing ? <>
                    <Trans>Non l’ho trovato. Aprilo e riprova.</Trans>{' '}
                    <a className="underline" href={`https://${site}`} target="_blank" rel="noreferrer">{site}</a>
                  </> : k === 'ollama'
                    ? <Trans>Gratis, con i modelli sul tuo Mac i dati non escono</Trans>
                    : <Trans>Gratis, i dati non escono dal tuo Mac</Trans>}
                  control={here
                    ? <Text as="span" tone="ok" shrink={false}><Trans>Trovato</Trans></Text>
                    : missing || scanError ? <>
                      <Button variant="ghost" size="sm" onClick={() => { choose(k); setByHand(true) }}><Trans>Scrivi l’indirizzo</Trans></Button>
                      <Button variant="secondary" size="sm" disabled={scanning} onClick={scan}>{scanning ? <Trans>Cerco…</Trans> : <Trans>Cerca di nuovo</Trans>}</Button>
                    </> : <Text as="span" tone="muted" shrink={false}><Trans>Cerco…</Trans></Text>}
                />
                {byHand && kind === k && !here && (
                  <Field className="pb-row-pad" label={<Trans>Indirizzo</Trans>} htmlFor="add-source-address">
                    <Input id="add-source-address" placeholder={address} value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} />
                  </Field>
                )}
              </div>
            )
          })}
        </ListGroup>
      )}
      {group === 'mac' && scanError && <Text size="small" tone="destructive" role="alert"><Trans>Non riesco a cercare sul Mac: riprova.</Trans></Text>}

      {group === 'server' && <>
        <Field label={<Trans>Nome</Trans>} htmlFor="add-source-name">
          <Input id="add-source-name" placeholder={t`Es. Il mio gateway`} value={serverName || suggestedNameOf(effectiveBaseUrl)} onChange={(e) => setServerName(e.target.value)} />
        </Field>
        <Field label={<Trans>Indirizzo</Trans>} htmlFor="add-source-address" aiuto={<Trans>Qualsiasi servizio compatibile OpenAI.</Trans>}>
          <Input id="add-source-address" placeholder={t`Es. http://127.0.0.1:8000/v1`} value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} />
        </Field>
        {keyField}
      </>}

      {/* l'esito della prova, che parte anche da sola quando si finisce di scrivere */}
      {probe.probing && <Text size="small" tone="muted" role="status"><Trans>Provo…</Trans></Text>}
      {probe.ok === true && probe.models.length > 0 && (
        <Text size="small" tone="ok" role="status"><Plural value={probe.models.length} one="Funziona, # modello disponibile" other="Funziona, # modelli disponibili" /></Text>
      )}
      {probe.ok === true && probe.models.length === 0 && (
        /* U6: il servizio è raggiunto ma non elenca i modelli: si scrive a mano */
        <Field label={<Trans>Nome del modello</Trans>} htmlFor="add-source-model" aiuto={<Trans>Il servizio non elenca i modelli: scrivi il nome del modello</Trans>}>
          <Input id="add-source-model" data-testid="sheet-manual-model" placeholder={t`es. llama-3.2-3b-instruct`} value={manualModel} onChange={(e) => setManualModel(e.target.value)} />
        </Field>
      )}
      {probe.ok === false && <Text size="small" tone="destructive" role="alert">{probeErrorText(probe.error ?? 'error')}</Text>}
      {failed && <Text size="small" tone="destructive" role="alert"><Trans>Collegamento non salvato. Riprova.</Trans></Text>}
      {group !== 'mac' && <Text size="small" tone="muted"><Trans>La chiave resta nel Portachiavi del Mac.</Trans></Text>}

      <div className="flex justify-end gap-2">
        {group === 'key' && <Button variant="ghost" className="mr-auto text-muted-foreground" aria-expanded={showAdvanced} onClick={() => setShowAdvanced(!showAdvanced)}><Trans>Avanzate</Trans></Button>}
        <Button variant="ghost" onClick={onClose}><Trans>Annulla</Trans></Button>
        <Button disabled={busy || !ready} onClick={() => { void connect().catch(() => setFailed(true)) }}><Trans>Collega</Trans></Button>
      </div>
    </Card>
  )
  if (inline) return card
  return <div className="no-drag fixed inset-0 z-50 grid place-items-center bg-foreground/20 p-4" onClick={onClose}>{card}</div>
}
