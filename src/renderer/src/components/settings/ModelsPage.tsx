// Models (mockups approved on 27 December 2026): the bots' model with its backups, the models for
// special tasks, the connected sources (each opens in place), the ChatGPT subscription, the built-in
// model. «Aggiungi una fonte» opens at the top of the page.
import { CodexSubscription } from '../CodexQuick'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLingui, Trans, Plural } from '@lingui/react/macro'
import { plural } from '@lingui/core/macro'
import { ChevronDown } from 'lucide-react'
import { api, useStore } from '../../store'
import type {
  ApprovalsMode, AutoReviewSettings, FallbackRoute,
  LocalModelStatusRpc, ModelInfo, ProviderPublic, WebSearchStatusRpc, WebSearchProviderStatusRpc
} from '../../../../shared/types'
import { DEFAULT_AUTO_REVIEW, approvalsModeOf } from '../../../../shared/types'
import type { QuickReply } from '../../../../shared/codex-quick'
import { providerPlace } from '../../../../shared/network-host'
import { isLocalModel } from '../../../../main/agent/live-models'
import { nextModelProbe, EMPTY_MODEL_PROBE, type ModelProbeState } from '../../lib/model-probe'
import { moveFallback, removeFallback, reviewerMissing, localModelCardActions } from '../../lib/models-page'
import { cn } from '../../lib/utils'
import { ModelSelect } from '../ui/ModelSelect'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu'
import { Button, buttonVariants } from '../ui/button'
import { Card } from '../ui/card'
import { Ellipsis, X } from '../ui/glyphs'
import { Icon } from '../ui/icon'
import { Input } from '../ui/input'
import { ScreenModels } from './ScreenModels'
import { ModelLimitsEditor } from './ModelLimits'
import { SettingsPage } from './SettingsPage'
import { SettingsGroup } from './SettingsGroup'
import { AddProviderSheet, ProviderMark } from './AddProviderSheet'
import { FIELD_PAGE_CLS, FIELD_ROW_CLS, FOCUS_RING, ROSSA_QUIETA, SettingsNote, SettingsRow } from './SettingsRow'
// K4: il tetto della catena delle riserve, lo stesso del daemon
import { MAX_CHAIN_ENTRIES } from '../../../../main/agent/model-fallback'
import { Text } from '../ui/text'

/** I dati di partenza (per i test senza effect; nel prodotto si caricano dall'api). */
export interface ModelsPageInitial {
  chain?: FallbackRoute[] | null
  reviewer?: AutoReviewSettings | null
  mode?: ApprovalsMode
  /** C0 (fase linguaggio): il provider aperto in partenza — la cucitura di
   *  test per la scheda del provider (ProviderDetail non è esportato) */
  expanded?: string
  /** «Aggiungi una fonte» aperta in partenza */
  adding?: boolean
  /** what each source answered */
  tests?: Record<string, { ok: boolean; models?: ModelInfo[] }>
  local?: LocalModelStatusRpc
  subscription?: QuickReply
}

/**
 * R12 (fase ritocchi-beta31): variante della mezza riga del provider (PURA).
 * Un provider Ollama sul Mac con almeno un modello cloud (`:cloud`/`-cloud`,
 * tramite `isLocalModel` di R7) non è «gratis e privato» ma «alcuni nel cloud
 * di Ollama, a consumo».
 */
export type ProviderPlaceLineSpec =
  | { kind: 'mac-local'; count: number | undefined }
  | { kind: 'mac-ollama-cloud'; count: number; cloud: number }
  | { kind: 'network'; count: number | undefined }
  | { kind: 'api-key'; count: number | undefined }
  | { kind: 'external'; count: number | undefined }

export function providerPlaceLineSpec(
  p: Pick<ProviderPublic, 'kind' | 'baseUrl' | 'discovered' | 'hasKey'>,
  models?: ReadonlyArray<Pick<ModelInfo, 'id'>>
): ProviderPlaceLineSpec {
  const count = models?.length
  const place = providerPlace(p)
  if (place === 'mac') {
    const cloud = p.kind === 'ollama' ? (models ?? []).filter((m) => !isLocalModel(p.kind, m.id)).length : 0
    if (cloud > 0) return { kind: 'mac-ollama-cloud', count: count!, cloud }
    return { kind: 'mac-local', count }
  }
  if (place === 'rete') return { kind: 'network', count }
  return { kind: p.hasKey ? 'api-key' : 'external', count }
}

export function ModelsPage({ initial }: { initial?: ModelsPageInitial }) {
  const { t } = useLingui()
  const providers = useStore((s) => s.providers)
  const refreshProviders = useStore((s) => s.refreshProviders)
  const setSettingsTab = useStore((s) => s.setSettingsTab)
  const setSettingsOpen = useStore((s) => s.setSettingsOpen)
  const mainModel = useStore((s) => s.mainModel)
  const setMainModel = useStore((s) => s.setMainModel)
  const [chain, setChain] = useState<FallbackRoute[] | null>(initial?.chain ?? null)
  const [reviewer, setReviewer] = useState<AutoReviewSettings | null>(initial?.reviewer ?? null)
  const [mode, setMode] = useState<ApprovalsMode | undefined>(initial?.mode)
  // lo stato dei provider (providers:test), come oggi
  const [tests, setTests] = useState<Record<string, { ok: boolean; models?: ModelInfo[] }>>(initial?.tests ?? {})
  const [testing, setTesting] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<string | null>(initial?.expanded ?? null)
  const [addOpen, setAddOpen] = useState(initial?.adding ?? false)

  useEffect(() => {
    void api.settingsGet<FallbackRoute[]>('models.fallbackChain', []).then(setChain).catch(() => setChain([]))
    void api.settingsGet<AutoReviewSettings>('autoReview', DEFAULT_AUTO_REVIEW).then(setReviewer).catch(() => setReviewer({ ...DEFAULT_AUTO_REVIEW }))
    void api.settingsGet<ApprovalsMode | undefined>('approvals.mode', undefined).then(setMode).catch(() => setMode(undefined))
  }, [])
  const runTests = (): void => {
    for (const p of providers) {
      if (!p.enabled) continue
      void api.testProvider(p.id)
        .then((r) => setTests((prev) => ({ ...prev, [p.id]: r })))
        .catch(() => setTests((prev) => ({ ...prev, [p.id]: { ok: false } })))
    }
  }
  useEffect(() => {
    runTests()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [providers.length])
  const retry = (id: string): void => {
    setTesting(id)
    void api.testProvider(id)
      .then((r) => setTests((prev) => ({ ...prev, [id]: r })))
      .catch(() => setTests((prev) => ({ ...prev, [id]: { ok: false } })))
      .finally(() => setTesting(null))
  }

  const persistChain = (next: FallbackRoute[]): void => {
    setChain(next)
    void api.settingsSet('models.fallbackChain', next)
  }
  const effectiveMode = reviewer ? approvalsModeOf(reviewer, mode) : 'ask'
  const missingReviewer = reviewer ? reviewerMissing(effectiveMode, reviewer) : false

  /** where a source is and what it costs («Sul tuo Mac, 3 modelli») */
  const placeLine = (p: ProviderPublic): ReactNode => {
    const spec = providerPlaceLineSpec(p, tests[p.id]?.models)
    const count = spec.count === undefined ? '' : plural(spec.count, { one: ', # modello', other: ', # modelli' })
    switch (spec.kind) {
      case 'mac-ollama-cloud': return <><Trans>Sul tuo Mac{count}.</Trans>{' '}<Plural value={spec.cloud} one="Uno è nel cloud di Ollama, a consumo" other="# sono nel cloud di Ollama, a consumo" /></>
      case 'mac-local': return <Trans>Sul tuo Mac{count}</Trans>
      case 'network': return <Trans>Sulla tua rete{count}</Trans>
      case 'api-key': return <Trans>Online, a consumo{count}</Trans>
      case 'external': return <Trans>Online{count}</Trans>
    }
  }

  return (
    <SettingsPage>
      {addOpen && (
        <AddProviderSheet
          inline
          onClose={() => setAddOpen(false)}
          onSaved={() => { setAddOpen(false); runTests() }}
        />
      )}

      <SettingsGroup
        label={<Trans>Modello dei bot</Trans>}
        action={<>
          {chain !== null && chain.length < MAX_CHAIN_ENTRIES && (
            <Button variant="secondary" onClick={() => persistChain([...chain, { providerId: '', model: '' }])}><Trans>Aggiungi riserva</Trans></Button>
          )}
          <ModelLimitsEditor initial={mainModel?.model ? mainModel : null} />
        </>}
        footer={<Trans>Se il modello non risponde, i bot passano alla riserva.</Trans>}
      >
        <SettingsRow
          title={<Trans>Principale</Trans>}
          control={<ModelSelect
            className="w-65" popoverClassName="left-auto right-0"
            value={mainModel && mainModel.model ? { providerId: mainModel.providerId, model: mainModel.model } : null}
            onChange={(r) =>
              void setMainModel(r ? { providerId: r.providerId, model: r.model, thinking: null } : null)}
            thinking={mainModel?.thinking ?? 'default'}
            onThinking={(level) => mainModel && void setMainModel({ ...mainModel, thinking: level })}
            ariaLabel={t`Modello principale`}
          />}
        />
        {chain?.map((r, i) => {
          const p = providers.find((x) => x.id === r.providerId)
          const off = !!p && !p.enabled
          return (
            <SettingsRow
              key={`${r.providerId}|${r.model}|${i}`}
              muted={off}
              title={chain.length > 1 ? t`Riserva ${i + 1}` : t`Riserva`}
              description={off ? <Trans>Questa fonte è spenta.</Trans> : undefined}
              control={<>
                <ModelSelect
                  className="w-65" popoverClassName="left-auto right-0"
                  value={r.model ? r : null}
                  onChange={(next) => persistChain(chain.map((x, j) => (j === i ? (next ?? { providerId: '', model: '' }) : x)))}
                  ariaLabel={t`Riserva ${i + 1}`}
                />
                {chain.length > 1 && (
                  <DropdownMenu>
                    <DropdownMenuTrigger className={buttonVariants({ variant: 'ghost', size: 'sm', icon: true })} aria-label={t`Altre azioni`}>
                      <Icon icon={Ellipsis} />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem disabled={i === 0} onClick={() => persistChain(moveFallback(chain, i, -1))}>
                        <Trans>Sposta su</Trans>
                      </DropdownMenuItem>
                      <DropdownMenuItem disabled={i === chain.length - 1} onClick={() => persistChain(moveFallback(chain, i, 1))}>
                        <Trans>Sposta giù</Trans>
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
                <Button variant="ghost" size="sm" icon aria-label={t`Togli la riserva`} onClick={() => persistChain(removeFallback(chain, i))}>
                  <Icon icon={X} />
                </Button>
              </>}
            />
          )
        })}
        {chain === null && <SettingsNote>…</SettingsNote>}
      </SettingsGroup>

      <SettingsGroup label={<Trans>Per compiti speciali</Trans>}>
        <ScreenModels />
        {reviewer !== null && (
          <div>
            <SettingsRow
              title={<Trans>Per le approvazioni</Trans>}
              description={<Trans>Valuta le azioni dei bot con «Approva per me». Senza, le azioni dubbie chiedono a te.</Trans>}
              control={<ModelSelect
                className="w-55" popoverClassName="left-auto right-0"
                value={reviewer.providerId && reviewer.model ? { providerId: reviewer.providerId, model: reviewer.model } : null}
                onChange={(r) => {
                  const next = { ...reviewer, providerId: r?.providerId ?? null, model: r?.model ?? null }
                  setReviewer(next)
                  void api.settingsSet('autoReview', next)
                }}
                allowNone
                ariaLabel={t`Per le approvazioni`}
              />}
            />
            {missingReviewer && (
              <Text size="small" tone="waiting" shrink={false} className="pb-row-pad">
                <Trans>Nessun revisore. Le azioni non verificabili richiedono conferma.</Trans>{' '}
                <Button variant="link" onClick={() => { setSettingsTab('approvazioni'); setSettingsOpen(true) }}><Trans>Vai ad Approvazioni</Trans></Button>
              </Text>
            )}
          </div>
        )}
      </SettingsGroup>

      <SettingsGroup
        label={<Trans>Fonti collegate</Trans>}
        action={addOpen ? undefined : <Button variant="secondary" onClick={() => setAddOpen(true)}><Trans>Aggiungi una fonte</Trans></Button>}
      >
        {providers.map((p) =>
          expanded === p.id ? (
            <ProviderDetail
              key={p.id}
              provider={p}
              onDone={() => { setExpanded(null); void refreshProviders().then(runTests) }}
            />
          ) : (
            <SettingsRow
              key={p.id}
              testId="source-row"
              leading={<ProviderMark kind={p.kind} name={p.name} size="sm" tile />}
              title={<span className="font-medium" title={p.name}>{p.name}</span>}
              description={placeLine(p)}
              control={<span className="flex flex-wrap items-center gap-3">
                {tests[p.id] === undefined ? (
                  <Text as="span" tone="muted" shrink={false}>{p.enabled ? '…' : <Trans>Spenta</Trans>}</Text>
                ) : tests[p.id]!.ok ? (
                  <Text as="span" tone="ok" shrink={false}><Trans>Collegato</Trans></Text>
                ) : (
                  <>
                    <Text as="span" tone="destructive" shrink={false}><Trans>Non risponde</Trans></Text>
                    <Button variant="secondary" size="sm" disabled={testing === p.id} onClick={() => retry(p.id)}>
                      {testing === p.id ? <Trans>Provo…</Trans> : <Trans>Riprova</Trans>}
                    </Button>
                  </>
                )}
                <Button variant="secondary" size="sm" aria-label={t`Apri ${p.name}`} onClick={() => setExpanded(p.id)}><Trans>Apri</Trans></Button>
              </span>}
            />
          )
        )}
      </SettingsGroup>

      <CodexSubscription initial={initial?.subscription} />
      <LocalModelCard initial={initial?.local} />
    </SettingsPage>
  )
}

/**
 * Fase locale (L4.2): la scheda «Integrato» — stato (non installato /
 * download x% / pronto / in esecuzione; LC2: anche in pausa ed errore, con
 * Riprendi e Ricomincia), RAM usata, i pulsanti Installa, Annulla e Rimuovi,
 * e l'avviso onesto. Il download parte SOLO dal consenso esplicito (modello,
 * dimensione, sorgente e licenza mostrati prima del click).
 */
function LocalModelCard({ initial }: { initial?: LocalModelStatusRpc }) {
  const { t, i18n } = useLingui()
  const [st, setSt] = useState<LocalModelStatusRpc | null>(initial ?? null)
  const [confirm, setConfirm] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [freed, setFreed] = useState<number | null>(null)
  // LC2: il rifiuto lato demone (idoneità ricontrollata a install/restart)
  const [installError, setInstallError] = useState<string | null>(null)

  const refresh = (): void => {
    void api.localModelStatus().then(setSt).catch(() => setSt(null))
  }
  useEffect(refresh, [])
  // durante il download si polla più stretto (il progresso è il .part su disco)
  useEffect(() => {
    const ms = st?.state === 'downloading' ? 1000 : 8000
    const t = setInterval(refresh, ms)
    return () => clearInterval(t)
  }, [st?.state])

  if (st === null) {
    return <SettingsGroup label={<Trans>Integrato</Trans>}><SettingsNote>…</SettingsNote></SettingsGroup>
  }
  const m = st.model
  const size = m.sizeGb.toLocaleString(i18n.locale)
  const ram = m.ramUseGb.toLocaleString(i18n.locale)
  const inProgress = st.state === 'downloading' || st.state === 'paused' || st.state === 'error'
  const pct = inProgress && st.progress && st.progress.total > 0
    ? Math.floor((st.progress.bytes / st.progress.total) * 100)
    : 0
  // LC2: Annulla SOLO col download attivo; Riprendi (Range) e Ricomincia
  // (cancella il .part) con paused e con error
  const actions = localModelCardActions(st.state)
  const { status, neededGb, freeGb } = st.eligibility
  const installed = st.state === 'ready' || st.state === 'running'
  const start = (call: () => Promise<{ error?: string }>): void => {
    setInstallError(null)
    void call().then((r) => { if (r.error) setInstallError(r.error); refresh() })
  }

  return (
    <SettingsGroup label={<Trans>Integrato</Trans>}>
      <div>
        <SettingsRow
          title={<Trans>Modello integrato</Trans>}
          description={<Trans>{size} GB. Gira sul tuo Mac: niente costi e i dati restano qui. È più lento e sbaglia più spesso.</Trans>}
          control={installed ? <>
            {st.state === 'running'
              ? <Text as="span" tone="ok" shrink={false}><Trans>In esecuzione</Trans></Text>
              : <Text as="span" tone="muted" shrink={false}><Trans>Pronto</Trans></Text>}
            {!removing && freed === null && <Button variant="destructive" size="sm" onClick={() => setRemoving(true)}><Trans>Rimuovi</Trans></Button>}
          </> : st.state === 'not-installed' && status !== 'unsupported' && !confirm
            ? <Button variant="secondary" size="sm" onClick={() => setConfirm(true)}><Trans>Installa</Trans></Button>
            : inProgress ? <>
              {actions.cancel && <Button variant="secondary" size="sm" onClick={() => { void api.localModelCancel().then(refresh) }}><Trans>Annulla</Trans></Button>}
              {actions.resume && <Button variant="secondary" size="sm" onClick={() => start(api.localModelInstall)}><Trans>Riprendi</Trans></Button>}
              {actions.restart && <Button variant="ghost" size="sm" onClick={() => start(api.localModelRestart)}><Trans>Ricomincia</Trans></Button>}
            </> : undefined}
        />
        {inProgress && <>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={t`Modello integrato`}>
            <div className="h-full rounded-full bg-foreground transition-all" style={{ width: `${pct}%` }} />
          </div>
          <SettingsNote tone={st.state === 'error' ? 'destructive' : 'muted'}>
            {st.state === 'downloading' && <Trans>Download {pct}%</Trans>}
            {st.state === 'paused' && <Trans>Download in pausa, {pct}%</Trans>}
            {st.state === 'error' && <Trans>Il download del modello non è riuscito. Controlla la connessione e lo spazio libero sul Mac, poi riprova.</Trans>}
          </SettingsNote>
        </>}
        {status === 'unsupported' && <SettingsNote tone="destructive"><Trans>Non disponibile su questa macchina.</Trans></SettingsNote>}
        {status === 'discouraged' && <SettingsNote className="text-waiting">
          <Trans>Attenzione: con meno di {m.minRamGb} GB di RAM sarà lento e potrebbe bloccare il Mac.</Trans>
        </SettingsNote>}
        {status === 'no-space' && <SettingsNote className="text-waiting">
          {neededGb !== undefined
            ? <Trans>Servono {neededGb} GB di spazio libero (liberi: {freeGb ?? '—'}).</Trans>
            : <Trans>Spazio su disco insufficiente.</Trans>}
        </SettingsNote>}
        {st.state === 'not-installed' && status !== 'unsupported' && confirm && (
          <SettingsConfirm
            question={<Trans>Installare {m.label} da {m.source}, licenza {m.license}? Occupa {size} GB e usa circa {ram} GB di memoria.</Trans>}
            onCancel={() => setConfirm(false)}
          >
            <Button size="sm" onClick={() => { setConfirm(false); start(api.localModelInstall) }}><Trans>Installa</Trans></Button>
          </SettingsConfirm>
        )}
        {installed && removing && (
          <SettingsConfirm question={<Trans>Rimuovere il modello e liberare {size} GB?</Trans>} onCancel={() => setRemoving(false)}>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => {
                void api.localModelRemove()
                  .then((r) => { setFreed(r.freedGb); setRemoving(false); refresh() })
                  .catch(() => setRemoving(false))
              }}
            >
              <Trans>Rimuovi</Trans>
            </Button>
          </SettingsConfirm>
        )}
        {installed && freed !== null && <SettingsNote><Trans>Liberati {freed} GB.</Trans></SettingsNote>}
        {installError && <SettingsNote tone="destructive">{installError}</SettingsNote>}
        {st.server.lastError && <SettingsNote tone="destructive">{st.server.lastError}</SettingsNote>}
      </div>
    </SettingsGroup>
  )
}

/** A question under a row, with its answer and the way back. */
function SettingsConfirm({ question, children, onCancel }: { question: ReactNode; children: ReactNode; onCancel(): void }): ReactNode {
  return (
    <div className="flex flex-wrap items-center gap-2 pb-row-pad">
      <Text size="small" className="flex-1">{question}</Text>
      {children}
      <Button variant="ghost" size="sm" onClick={onCancel}><Trans>Annulla</Trans></Button>
    </div>
  )
}

/** I2.3: il provider aperto SUL POSTO (niente più foglio EditProviderSheet). */
/**
 * La scheda del provider aperto sul posto. LOCALE dal C0 della fase
 * linguaggio (l'export serviva solo ai test: la pagina lo apre con
 * initial.expanded).
 */
function ProviderDetail({ provider, onDone }: { provider: ProviderPublic; onDone(): void }) {
  const { t } = useLingui()
  const [name, setName] = useState(provider.name)
  const [baseUrl, setBaseUrl] = useState(provider.baseUrl)
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [confirmDisconnect, setConfirmDisconnect] = useState(false)
  // la prova automatica di oggi, con la chiave GIÀ SALVATA quando non se ne
  // digita una nuova (R2.3): si prova l'indirizzo così com'è
  const [probe, setProbe] = useState<ModelProbeState>(EMPTY_MODEL_PROBE)
  const probeRevision = useRef(0)
  const probeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (probeTimer.current) clearTimeout(probeTimer.current)
    const url = baseUrl.trim()
    if (!/^https?:\/\//.test(url)) { setProbe(EMPTY_MODEL_PROBE); return }
    probeTimer.current = setTimeout(() => {
      const revision = ++probeRevision.current
      setProbe((s) => nextModelProbe(s, { type: 'start', revision }, probeRevision.current))
      void api.probeProvider({
        kind: provider.kind,
        baseUrl: url,
        providerId: provider.id,
        ...(key.trim() ? { apiKey: key.trim() } : {})
      })
        .then((r) => setProbe((s) => nextModelProbe(
          s,
          r.ok
            ? { type: 'result', revision, ok: true, models: r.models ?? [] }
            : { type: 'result', revision, ok: false, error: r.error ?? 'error' },
          probeRevision.current
        )))
        .catch(() => setProbe((s) => nextModelProbe(s, { type: 'result', revision, ok: false, error: 'unreachable' }, probeRevision.current)))
    }, 400)
    return () => { if (probeTimer.current) clearTimeout(probeTimer.current) }
  }, [baseUrl, key, provider.id, provider.kind])

  const probeErrorText = (code: string): string =>
    code === 'invalid-key' ? t`La chiave non è valida`
      : code === 'unreachable' ? t`Il servizio non risponde`
        : t`La prova non è riuscita`

  return (
    <div className="py-row-pad"><Card>
      {/* la testata della scheda: il logo da 40 e il nome — lo stesso di prima (il titolo di riga), così si capisce che la riga si è aperta */}
      <div className="flex items-center gap-row-gap">
        <ProviderMark kind={provider.kind} name={name || provider.name} />
        <Text as="strong" weight="medium" truncate className="flex-1">{name || provider.name}</Text>
        <Button variant="ghost" icon size="sm" aria-label={t`Chiudi`} onClick={onDone}>
          <Icon icon={X} />
        </Button>
      </div>

      <div className="mt-3 flex flex-col gap-2">
        <Input
          className={cn(FIELD_PAGE_CLS, 'w-full')}
          placeholder={t`Nome`}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <div>
          <button type="button" className={cn('rounded-control px-2 py-1 text-small text-muted-foreground transition hover:text-foreground', FOCUS_RING)} onClick={() => setShowAdvanced((v) => !v)}>
            <Trans>Avanzate</Trans>{' '}
            {/* a girare è l'involucro: la misura dell'icona resta scritta fissa su di lei (la guarda la guardia) */}
            <span className={cn('inline-flex align-middle transition-transform', showAdvanced && 'rotate-180')}>
              <ChevronDown className="size-4" />
            </span>
          </button>
          {showAdvanced && (
            <Input
              className={cn(FIELD_PAGE_CLS, 'mt-2 w-full')}
              placeholder={t`Indirizzo`}
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
            />
          )}
        </div>

        {/* la chiave non si rilegge MAI: «•••• a1b2 · cambia» (C1) */}
        {provider.hasKey ? (
          <div className="flex flex-col gap-2">
            <Text size="small" tone="muted" shrink={false}>
              {key ? <Trans>Chiave nuova</Trans> : <Trans>•••• {provider.keyHint ?? ''}</Trans>}{' '}
              {!key && (
                <button type="button" className={cn('rounded-control px-1 text-primary transition hover:underline', FOCUS_RING)} onClick={() => setKey(' ')}>
                  <Trans>cambia</Trans>
                </button>
              )}
            </Text>
            {key && (
              <Input
                className={cn(FIELD_PAGE_CLS, 'w-full')}
                type="password"
                placeholder={t`Nuova chiave API`}
                value={key.trim() ? key : ''}
                onChange={(e) => setKey(e.target.value)}
              />
            )}
          </div>
        ) : (
          <Input
            className={cn(FIELD_PAGE_CLS, 'w-full')}
            type="password"
            placeholder={t`Chiave API (opzionale)`}
            value={key}
            onChange={(e) => setKey(e.target.value)}
          />
        )}

        {/* la prova automatica */}
        {probe.probing && <Text size="small" tone="muted" shrink={false}><Trans>Provo l’indirizzo…</Trans></Text>}
        {probe.ok === true && (
          <div>
            <Text tone="ok" shrink={false}><Trans>✓ Funziona · {probe.models.length} modelli disponibili</Trans></Text>
            {probe.models.length > 0 && (
              <p className="mt-1 line-clamp-3 break-all font-mono text-small text-muted-foreground">
                {probe.models.slice(0, 12).join(' · ')}{probe.models.length > 12 ? ` …` : ''}
              </p>
            )}
          </div>
        )}
        {probe.ok === false && <Text tone="destructive" shrink={false}>{probeErrorText(probe.error ?? 'error')}</Text>}

        {/* per Ollama: la chiave della ricerca web (fase 11, punto 2) */}
        {provider.kind === 'ollama' && <WebSearchKeyFields providerId={provider.id} />}

        {err && <Text size="small" tone="destructive" shrink={false}>{err}</Text>}

        <div className="flex items-center justify-between gap-2 pt-1">
          {confirmDisconnect ? (
            <Text as="span" size="small" tone="destructive" shrink={false} className="flex flex-wrap items-center gap-2">
              <Trans>Scollegare {provider.name}? I bot che lo usano vanno spostati.</Trans>
              {/* la CONFERMA di un'azione distruttiva: il bottone distruttivo, pieno */}
              <Button
                variant="destructive"
                size="sm"
                disabled={busy}
                onClick={() => {
                  setBusy(true)
                  api.deleteProvider(provider.id)
                    .then(onDone)
                    .catch((e: unknown) => setErr(e instanceof Error ? e.message : String(e)))
                    .finally(() => setBusy(false))
                }}
              >
                <Trans>Scollega</Trans>
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setConfirmDisconnect(false)}>
                <Trans>Annulla</Trans>
              </Button>
            </Text>
          ) : (
            // quieta: rossa solo nel testo — la conferma viene dopo
            <Button variant="ghost" size="sm" className={ROSSA_QUIETA} onClick={() => setConfirmDisconnect(true)}>
              <Trans>Scollega</Trans>
            </Button>
          )}
          <Button
            disabled={busy || !name.trim()}
            onClick={() => {
              setBusy(true)
              setErr('')
              api.saveProvider({
                id: provider.id,
                name: name.trim(),
                kind: provider.kind,
                baseUrl: baseUrl.trim(),
                enabled: provider.enabled,
                ...(key.trim() ? { apiKey: key.trim() } : {})
              })
                .then(onDone)
                .catch((e: unknown) => setErr(e instanceof Error ? e.message : String(e)))
                .finally(() => setBusy(false))
            }}
          >
            <Trans>Salva</Trans>
          </Button>
        </div>
      </div>
    </Card></div>
  )
}

/** La chiave della ricerca web di Ollama (WebSearchKeyRow di oggi, in forma di riga). */
function WebSearchKeyFields({ providerId }: { providerId: string }) {
  const { t } = useLingui()
  const [set, setSet] = useState<boolean | null>(null)
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<WebSearchStatusRpc | null>(null)

  useEffect(() => {
    void api.webSearchKeySet(providerId).then(setSet).catch(() => setSet(null))
  }, [providerId])
  useEffect(() => {
    void api.webSearchStatus().then(setStatus).catch(() => setStatus(null))
  }, [])

  const save = async (key: string | null): Promise<void> => {
    setBusy(true)
    try {
      await api.setWebSearchKey(providerId, key)
      setSet(await api.webSearchKeySet(providerId))
      setValue('')
    } finally {
      setBusy(false)
    }
  }
  const providerState = (p: WebSearchProviderStatusRpc): string =>
    p.cooldownUntil ? t`in raffreddamento` : p.lastError ? t`ultimo errore` : t`disponibile`

  return (
    <div className="flex flex-col gap-2 rounded-surface bg-muted/70 px-3 py-3">
      <Text weight="medium" shrink={false}><Trans>Ricerca web</Trans></Text>
      <Text size="small" tone="muted" shrink={false}>
        {set === null ? '…' : set ? t`chiave salvata (nel vault)` : t`chiave per la ricerca web di Ollama`}
        {status?.providers?.length ? ` · ${status.providers.map((p) => `${p.label}: ${providerState(p)}`).join(' · ')}` : ''}
      </Text>
      <div className="flex gap-2">
        <Input
          className={cn(FIELD_ROW_CLS, 'min-w-0 flex-1')}
          type="password"
          placeholder={set ? t`chiave nuova` : t`chiave`}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <Button
          variant="secondary"
          size="sm"
          disabled={busy || !value.trim()}
          onClick={() => void save(value.trim())}
        >
          <Trans>Salva chiave</Trans>
        </Button>
        {set && (
          // grigia come «Salva chiave» accanto (com'era): toglie la chiave della ricerca, non il provider
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => void save(null)}
          >
            <Trans>Rimuovi</Trans>
          </Button>
        )}
      </div>
    </div>
  )
}
