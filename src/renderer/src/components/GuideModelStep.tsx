// Il passo «Modello»: si collega e si prova DENTRO la guida, mai nelle
// Impostazioni. L'elenco dei servizi (Ollama solo se trovato, Integrato solo se
// la macchina lo consente), poi il pannello di quello scelto, che PRENDE il
// posto dell'elenco: la chiave con la prova PRIMA di salvare (useProviderSetup
// condiviso col foglio Impostazioni) e la tendina dei modelli, col consigliato
// già scelto; Ollama con i modelli adatti letti dalle capability; il modello
// integrato con la dimensione VERA del catalogo e la barra di avanzamento.
// La chiave non si logga mai e non torna alla UI.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { Check, ChevronRight } from 'lucide-react'
import { api, useStore } from '../store'
import type { ModelInfo, OnboardingProviderPath, ProviderKind, ProviderPublic } from '../../../shared/types'
import { KIND_LABELS, useProviderSetup, probeButtonDisabled, suggestedNameOf } from '../lib/use-provider-setup'
import { guideProviderCards, GUIDE_OTHER_KINDS, type GuideProviderCardId } from '../lib/guide-provider-cards'
import { providerKeyUrl } from '../lib/provider-key-urls'
import { recommendedModel } from '../lib/recommended-model'
import { openAiCompatBase } from '../../../main/agent/live-models'
import { runLocalModelPolling, type LocalModelUiState } from '../lib/guide-local-model'
import { GuideModelSelect } from './guide-model-select'
import { GuideStep, ServiceMark } from './ui/step-row'
import { Button } from './ui/button'
import { Card } from './ui/card'
import { Field } from './ui/field'
import { Icon } from './ui/icon'
import { Input } from './ui/input'
import { ListRow } from './ui/list-row'
import { Select } from './ui/select'

/** I fatti del passo modello per la scena (umore e nuvoletta). */
export interface ModelStepFacts {
  providerPath: 'cloud' | 'ollama' | 'local' | null
  probe: 'idle' | 'testing' | 'ok' | 'bad'
  ollamaChosen: boolean
  download: 'idle' | 'running' | 'done'
}

export interface GuideModelStepProps {
  /** le strade per questa macchina (RPC onboarding:state) */
  paths: OnboardingProviderPath[] | undefined
  /** i fatti del passo aggiorno la scena (umore e nuvoletta) */
  onFactsChange(f: ModelStepFacts): void
  /** «Continua» è attivo quando il modello del passo è pronto */
  onReadyChange(ready: boolean): void
  /** registra la Continua del passo: salva provider e models.main */
  registerContinue(fn: (() => Promise<boolean>) | null): void
}

/** La riga di un servizio: la lettera, nome e frase, la nota verde e la freccia. */
function ServiceRow({ testId, lettera, nome, frase, nota, onPick }: {
  testId: string
  lettera: string
  nome: string
  frase?: string
  nota?: string
  onPick(): void
}) {
  return (
    <ListRow
      testId={testId}
      segno={<ServiceMark lettera={lettera} />}
      titolo={nome}
      sottotitolo={frase}
      metadato={nota === undefined ? undefined : <span className="text-primary">{nota}</span>}
      azione={<ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />}
      onClick={onPick}
    />
  )
}

/** La cornice di ogni pannello del passo: il titolo e, dentro un servizio, il ritorno all'elenco. */
function ModelPanelFrame({ onBack, children }: { onBack?(): void; children: React.ReactNode }) {
  const { t } = useLingui()
  return (
    <GuideStep testId="guide-step-model" titolo={t`Collega un modello`} frase={t`È quello che fa pensare il tuo bot. Si prova subito, prima di salvare.`}>
      {onBack && <div className="flex"><Button variant="secondary" data-testid="guide-back-providers" onClick={onBack}><Trans>Altri servizi</Trans></Button></div>}
      {children}
    </GuideStep>
  )
}

export function GuideModelStep({ paths, onFactsChange, onReadyChange, registerContinue }: GuideModelStepProps) {
  const { t } = useLingui()
  const providers = useStore((s) => s.providers)
  // che pannello è aperto: la griglia, l'elenco «Altri…», il pannello Integrato
  // ('local', che NON è un kind: il kind del provider integrato è homun-local),
  // Ollama, o un tipo con chiave
  type ModelPanel = 'grid' | 'others' | 'local' | ProviderKind
  const [panel, setPanel] = useState<ModelPanel>('grid')
  // la prova/salvataggio della chiave: l'hook condiviso col foglio Impostazioni
  const setup = useProviderSetup(panel !== 'grid' && panel !== 'others' && panel !== 'ollama' && panel !== 'local' ? panel : null)
  const [selectedModel, setSelectedModel] = useState<string | null>(null)
  // Ollama: il provider scoperto e i suoi modelli (con i tool)
  const [ollamaModels, setOllamaModels] = useState<ModelInfo[] | null>(null)
  const [ollamaModel, setOllamaModel] = useState<string | null>(null)
  // Integrato: lo stato VERO del download (poll come la scheda Impostazioni)
  const [localState, setLocalState] = useState<LocalModelUiState>('idle')
  const [localPct, setLocalPct] = useState(0)
  const [localSizeGb, setLocalSizeGb] = useState<number | null>(null)
  const [localInstallError, setLocalInstallError] = useState<string | null>(null)
  const [pollEpoch, setPollEpoch] = useState(0)
  const expectingDownload = useRef(false)
  const continueBusy = useRef(false)

  // il tipo con chiave del pannello aperto (Ollama e Integrato sono a parte)
  const cloudKind: ProviderKind | null =
    panel !== 'grid' && panel !== 'others' && panel !== 'ollama' && panel !== 'local' ? panel : null
  const kind = cloudKind
  const isCloudPanel = cloudKind !== null
  // l'hook cambia identità a ogni render: la Continua registrata legge SEMPRE
  // l'ultima chiave/indirizzo attraverso il ref
  const setupRef = useRef(setup)
  setupRef.current = setup
  const needsAddress = kind === 'openai-compatible'

  // la griglia: le strade di questa macchina (Ollama trovato, Integrato idoneo)
  const cards = useMemo(
    () => guideProviderCards({ ollamaFound: paths?.includes('ollama') ?? false, localAllowed: paths?.includes('local') ?? false }),
    [paths]
  )

  // ---- i fatti per la scena (memo: l'identità cambia solo quando cambiano) ----
  const facts = useMemo<ModelStepFacts>(() => ({
    providerPath: panel === 'grid' || panel === 'others' ? null : panel === 'ollama' ? 'ollama' : panel === 'local' ? 'local' : 'cloud',
    probe: setup.probe.probing ? 'testing' : setup.probe.ok === true ? 'ok' : setup.probe.ok === false ? 'bad' : 'idle',
    ollamaChosen: ollamaModel !== null,
    download: localState === 'downloading' ? 'running' : localState === 'ready' ? 'done' : 'idle'
  }), [panel, setup.probe.probing, setup.probe.ok, ollamaModel, localState])
  useEffect(() => { onFactsChange(facts) }, [facts, onFactsChange])

  // quando la prova riesce, il consigliato è GIÀ scelto (recommendedModel)
  useEffect(() => {
    if (setup.probe.ok && setup.probe.models.length > 0) {
      setSelectedModel((cur) => (cur && setup.probe.models.includes(cur) ? cur : recommendedModel(kind ?? '', setup.probe.models)))
    }
    if (setup.probe.ok !== true) setSelectedModel(null)
  }, [setup.probe.ok, setup.probe.models, kind])

  // «Continua» del pannello con chiave: salva la chiave (Portachiavi) e poi
  // models.main — il passo si chiude da solo (modelBecameReady, OA3)
  const cloudContinue = useCallback(async (): Promise<boolean> => {
    if (!kind || !selectedModel || continueBusy.current) return false
    continueBusy.current = true
    try {
      const providerId = await setupRef.current.save()
      if (!providerId) return false
      await api.settingsSet('models.main', { providerId, model: selectedModel, thinking: null })
      return true
    } finally {
      continueBusy.current = false
    }
  }, [kind, selectedModel])

  // Ollama: all'apertura si scopre il provider e si elencano i modelli coi tool
  useEffect(() => {
    if (panel !== 'ollama') return
    let alive = true
    void api.discoverProviders()
      .then(async (list) => {
        const disc = list.find((p) => p.kind === 'ollama')
        if (!disc || !alive) return
        const models = await api.listModels(disc.id)
        if (alive) setOllamaModels(models)
      })
      .catch(() => { if (alive) setOllamaModels([]) })
    return () => { alive = false }
  }, [panel])

  // il consigliato di Ollama: il primo che usa i tool
  useEffect(() => {
    if (panel !== 'ollama' || !ollamaModels) return
    const firstWithTools = ollamaModels.find((m) => m.tools !== false)
    setOllamaModel(firstWithTools ? firstWithTools.id : null)
  }, [panel, ollamaModels])

  const ollamaContinue = useCallback(async (): Promise<boolean> => {
    if (!ollamaModel || continueBusy.current) return false
    continueBusy.current = true
    try {
      // il provider scoperto si salva SOLO se non c'è già
      if (!providers.some((p) => p.kind === 'ollama' && p.enabled)) {
        await api.saveProvider({ id: 'ollama', name: 'Ollama', kind: 'ollama', baseUrl: 'http://localhost:11434', enabled: true })
      }
      const providerId = providers.find((p) => p.kind === 'ollama' && p.enabled)?.id ?? 'ollama'
      await api.settingsSet('models.main', { providerId, model: ollamaModel, thinking: null })
      return true
    } finally {
      continueBusy.current = false
    }
  }, [ollamaModel, providers])

  // OBV4: la Continua del pannello Integrato col modello PRONTO — dal vivo
  // non faceva nulla (continueFn nullo) e il passo era un vicolo cieco. La
  // RPC del daemon scrive models.main se manca (l'id dal catalogo, mai
  // scritto a mano qui) e chiude il passo (modelBecameReady): la finestra
  // avanza con l'evento onboarding, come gli altri pannelli.
  const localContinue = useCallback(async (): Promise<boolean> => {
    if (localState !== 'ready' || continueBusy.current) return false
    continueBusy.current = true
    try {
      const main = await api.localModelEnsureMain().catch(() => null)
      return !!main && main.providerId === 'homun-local'
    } finally {
      continueBusy.current = false
    }
  }, [localState])

  // Integrato: lo stato si polla col driver condiviso (lib/guide-local-model,
  // 1 s durante il download come la scheda Impostazioni); al modello pronto
  // il passo si chiude da solo (daemon). GC6.2: il loop riparte anche DOPO
  // «Scarica» (pollEpoch) — prima partiva solo all'apertura del pannello e
  // continuava solo se lo stato era già downloading: dopo localModelInstall()
  // nessuno lo riavviava e la finestra restava ferma su «Pronto a scaricare.»
  useEffect(() => {
    if (panel !== 'local') return
    let alive = true
    void runLocalModelPolling({
      status: () => api.localModelStatus(),
      onUi: (u) => {
        if (!alive) return
        // finché il download è ATTESO, le letture ancora precedenti allo
        // stato downloading del daemon non riportano il pannello indietro
        if (u.state === 'idle' && expectingDownload.current) return
        if (u.sizeGb !== null) setLocalSizeGb(u.sizeGb)
        expectingDownload.current = false
        setLocalState(u.state)
        setLocalPct(u.pct)
      },
      delay: (ms) => new Promise<void>((r) => setTimeout(r, ms)),
      isAlive: () => alive,
      expecting: () => expectingDownload.current
    })
    return () => { alive = false }
  }, [panel, pollEpoch])

  const localInstall = async (): Promise<void> => {
    setLocalInstallError(null)
    const r = await api.localModelInstall().catch(() => null)
    if (!r?.started) {
      // Install refusals are localized by the daemon and include the space needed.
      if (r?.error) setLocalInstallError(r.error)
      else setLocalState('error')
      return
    }
    // GC6.2: «Scarico…» SUBITO, con la barra e «Annulla», e il polling
    // riparte: le prime letture possono non essere ancora downloading
    expectingDownload.current = true
    setLocalPct((p) => Math.max(p, 1))
    setLocalState('downloading')
    setPollEpoch((e) => e + 1)
  }

  // la Continua attiva e la sua funzione, secondo il pannello
  const ready = isCloudPanel
    ? setup.probe.ok === true && selectedModel !== null
    : panel === 'ollama'
      ? ollamaModel !== null
      : panel === 'local'
        ? localState === 'ready'
        : false
  useEffect(() => { onReadyChange(ready) }, [ready, onReadyChange])
  const continueFn = isCloudPanel ? cloudContinue : panel === 'ollama' ? ollamaContinue : panel === 'local' ? localContinue : null
  useEffect(() => { registerContinue(continueFn) }, [continueFn, registerContinue])

  // ---- il pannello con chiave ----
  if (isCloudPanel) {
    const providerLabel = KIND_LABELS[kind!] ?? kind!
    const keyUrl = providerKeyUrl(kind!)
    const probeErrorText =
      setup.probe.error === 'invalid-key'
        ? t`Questa chiave non funziona: ${providerLabel} risponde «non autorizzata». Controlla di averla copiata intera.`
        : setup.probe.error === 'unreachable'
          ? t`Non riesco a raggiungere ${providerLabel}. Controlla la connessione e riprova.`
          : t`La prova non è riuscita. Controlla la chiave e riprova.`
    return (
      <ModelPanelFrame
        key={panel}
        onBack={() => { setPanel(GUIDE_OTHER_KINDS.some((k) => k === kind) ? 'others' : 'grid'); setup.reset(); setSelectedModel(null) }}
      >
        {needsAddress && (
          <>
            {/* U6: il Nome — precompilato con l'host dell'indirizzo, modificabile */}
            <Field label={t`Il nome del servizio`} htmlFor="guide-service-name">
              <Input
                id="guide-service-name"
                data-testid="guide-name-input"
                placeholder={setup.suggestedName || t`es. Il mio gateway`}
                value={setup.name}
                onChange={(e) => setup.setName(e.target.value)}
              />
            </Field>
            <Field
              label={t`L'indirizzo del servizio`}
              htmlFor="guide-service-url"
              // U6: l'URL che la prova chiama DAVVERO — si vede se manca /v1, niente correzioni silenziose
              aiuto={<span data-testid="guide-probe-url"><Trans>La prova chiama {openAiCompatBase({ baseUrl: setup.baseUrl || 'http://…' }) + '/models'}</Trans></span>}
            >
              <Input
                id="guide-service-url"
                data-testid="guide-baseurl-input"
                placeholder={t`Indirizzo (es. http://127.0.0.1:8000/v1)`}
                value={setup.baseUrl}
                onChange={(e) => setup.setBaseUrl(e.target.value)}
              />
            </Field>
          </>
        )}
        <div className="flex items-end gap-2">
          <Field label={needsAddress ? t`La chiave (facoltativa)` : t`La chiave di ${providerLabel}`} htmlFor="guide-key" className="min-w-0 flex-1">
            <Input
              id="guide-key"
              data-testid="guide-key-input"
              type="password"
              autoComplete="off"
              placeholder={needsAddress ? t`lasciala vuota se il server non la chiede` : t`Incolla qui la chiave`}
              value={setup.apiKey}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setup.probeNow() } }}
              onChange={(e) => setup.setApiKey(e.target.value)}
            />
          </Field>
          <Button
            variant="secondary"
            className="h-field"
            data-testid="guide-key-probe"
            disabled={probeButtonDisabled({ probing: setup.probe.probing, apiKey: setup.apiKey, baseUrl: needsAddress ? setup.effectiveBaseUrl : setup.apiKey, needsAddress })}
            onClick={() => setup.probeNow()}
          >
            {setup.probe.probing ? t`Provo…` : t`Prova`}
          </Button>
        </div>
        {keyUrl && (
          <Button asChild variant="secondary" className="self-start">
            <a href={keyUrl} target="_blank" rel="noreferrer"><Trans>Dove la trovo?</Trans></a>
          </Button>
        )}
        {setup.probe.ok === true && (
          <>
            <div role="status" className="flex gap-2 text-primary" data-testid="guide-probe-ok">
              <Icon icon={Check} size="sm" className="shrink-0" />
              <Trans>Funziona. La chiave resta nel Portachiavi del Mac.</Trans>
            </div>
            <GuideModelSelect kind={kind!} models={setup.probe.models} selected={selectedModel} onSelect={setSelectedModel} />
          </>
        )}
        {setup.probe.ok === false && (
          <div role="alert" className="rounded-menu bg-destructive-soft px-4 py-btn-inset text-destructive" data-testid="guide-probe-error">
            {probeErrorText}
          </div>
        )}
      </ModelPanelFrame>
    )
  }

  // ---- il pannello di Ollama ----
  if (panel === 'ollama') {
    const firstWithTools = ollamaModels?.find((m) => m.tools !== false)?.id
    return (
      <ModelPanelFrame key="ollama" onBack={() => { setPanel('grid'); setOllamaModels(null); setOllamaModel(null) }}>
        {!ollamaModels?.length ? (
          <p className="m-0 text-muted-foreground" role="status">
            {ollamaModels === null ? t`Cerco…` : t`Ollama non ha ancora modelli. Scaricane uno da Ollama, oppure torna indietro e scegli un’altra strada.`}
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            <label htmlFor="guide-ollama" className="flex h-5.5 items-center text-body font-medium">{t`Quale modello usa?`}</label>
            <Select id="guide-ollama" data-testid="guide-ollama-list" value={ollamaModel ?? ''} onChange={(e) => setOllamaModel(e.target.value)}>
              {!ollamaModel && <option value="" disabled>{t`Nessuno adatto ai lavori`}</option>}
              {ollamaModels.map((m) => (
                <option key={m.id} value={m.id} disabled={m.tools === false}>
                  {m.tools === false ? t`${m.id}, non adatto ai lavori` : m.id === firstWithTools ? t`${m.id}, adatto ai lavori, consigliato` : t`${m.id}, adatto ai lavori`}
                </option>
              ))}
            </Select>
          </div>
        )}
      </ModelPanelFrame>
    )
  }

  // ---- il pannello del modello Integrato ----
  if (panel === 'local') {
    return (
      <ModelPanelFrame key="local" onBack={() => setPanel('grid')}>
        <LocalDownloadControls
          state={localState}
          pct={localState === 'ready' ? 100 : localPct}
          sizeGb={localSizeGb}
          installError={localInstallError}
          onInstall={() => { void localInstall() }}
          onCancel={() => { void api.localModelCancel().catch(() => undefined) }}
        />
        <p className="m-0 text-muted-foreground">{t`Gira tutto qui: niente costi, ma è più lento dei modelli online.`}</p>
      </ModelPanelFrame>
    )
  }

  // ---- l'elenco «Altri» ----
  if (panel === 'others') {
    return (
      <ModelPanelFrame key="others" onBack={() => setPanel('grid')}>
        <div className="flex flex-col gap-1">
          {GUIDE_OTHER_KINDS.map((k) => {
            const nome = KIND_LABELS[k] ?? k
            return (
              <ServiceRow
                key={k}
                testId={`guide-other-${k}`}
                lettera={nome.charAt(0).toUpperCase()}
                nome={nome}
                frase={k === 'openai-compatible' ? t`Chiede anche l'indirizzo.` : undefined}
                onPick={() => setPanel(k)}
              />
            )
          })}
        </div>
      </ModelPanelFrame>
    )
  }

  // ---- l'elenco dei servizi ----
  const services: Record<GuideProviderCardId, { lettera: string; nome: string; frase: string; nota?: string }> = {
    anthropic: { lettera: 'A', nome: 'Anthropic', frase: t`Claude. Il più affidabile nei lavori.`, nota: t`Consigliato` },
    openai: { lettera: 'O', nome: 'OpenAI', frase: t`ChatGPT, con la tua chiave.` },
    openrouter: { lettera: 'R', nome: 'OpenRouter', frase: t`Molti modelli, una chiave.` },
    ollama: { lettera: 'L', nome: 'Ollama', frase: t`Già sul tuo Mac. Gratis, nessun dato esce.`, nota: t`Trovato` },
    local: { lettera: 'I', nome: t`Integrato`, frase: t`Gira tutto qui, senza costi. Più lento.` },
    others: { lettera: '…', nome: t`Altri`, frase: t`xAI, Mistral, DeepSeek, Groq, Z.ai e i compatibili OpenAI.` }
  }
  return (
    <ModelPanelFrame key="grid">
      <div className="flex flex-col gap-1">
        {cards.map((c) => (
          <ServiceRow key={c} testId={`guide-provider-${c}`} {...services[c]} onPick={() => setPanel(c)} />
        ))}
      </div>
    </ModelPanelFrame>
  )
}

/** Il download del modello integrato: che cosa scarico, la barra, i numeri e il comando. */
export function LocalDownloadControls({ state, pct, sizeGb, installError, onInstall, onCancel }: {
  state: LocalModelUiState
  pct: number
  /** la dimensione vera del catalogo; null finché non è arrivata */
  sizeGb: number | null
  installError: string | null
  onInstall(): void
  onCancel(): void
}) {
  const { t, i18n } = useLingui()
  const localDownloadError = state === 'error'
  const paused = state === 'paused' || (localDownloadError && pct > 0)
  const num = (n: number): string => new Intl.NumberFormat(i18n.locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(n)
  const size = sizeGb === null ? null : num(sizeGb)
  const got = sizeGb === null ? null : num((sizeGb * pct) / 100)
  return (
    <Card>
      <div className="flex flex-col gap-nav-inset" data-testid="guide-local-panel">
        <div>{size === null ? t`Scarico un modello adatto a questo Mac.` : t`Scarico un modello adatto a questo Mac, ${size} GB.`}</div>
        <div role="progressbar" aria-label={t`Download`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="h-1.5 overflow-hidden rounded-full bg-border">
          <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${pct}%` }} />
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-body text-muted-foreground" data-testid="guide-local-label">
            {state === 'ready' ? t`Scaricato e provato.`
              : state === 'downloading' ? (got === null ? `${pct}%` : t`${got} GB di ${size}`)
                : paused ? <Trans>Download in pausa, {pct}%</Trans>
                  : !localDownloadError && !installError ? t`Pronto a scaricare.` : null}
          </span>
          {state === 'downloading' ? (
            <Button variant="secondary" data-testid="guide-local-cancel" onClick={onCancel}><Trans>Annulla</Trans></Button>
          ) : state !== 'ready' ? (
            <Button data-testid="guide-local-install" onClick={onInstall}>
              {paused ? t`Riprendi` : localDownloadError || installError ? t`Riprova` : t`Scarica`}
            </Button>
          ) : null}
        </div>
        {installError ? <div className="text-body text-destructive" role="alert">{installError}</div> : localDownloadError && (
          <div className="text-body text-destructive" role="alert" data-testid="guide-local-download-error">
            <Trans>Il download del modello non è riuscito. Controlla la connessione e lo spazio libero sul Mac, poi riprova.</Trans>
          </div>
        )}
      </div>
    </Card>
  )
}
