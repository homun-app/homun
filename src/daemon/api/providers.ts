// Le RPC dei provider (con la chiave di ricerca web) e del modello integrato.
import * as store from '../../main/store/db'
import { db } from '../../main/store/db'
import * as providers from '../../main/agent/providers'
import { releaseJobsHeldForModel } from '../../main/store/jobs'
import { releaseWaitingRequests } from '../model-waiting'
import type { AutoReviewSettings, MainModel, ProviderKind } from '../../shared/types'
import { DEFAULT_AUTO_REVIEW } from '../../shared/types'
// fase 17c (C2/C3): testi del catalogo UI — errori RPC nella lingua
// dell'interfaccia, meta.ui sui messaggi [sistema] (il testo per il modello
// resta inglese) e sulle notice
import { uiText, uiError } from '../../main/ui-language'
import { UI } from '../../shared/ui-messages'
import type { ApiContext } from './context'

export function providersMethods(ctx: ApiContext): Record<string, (params: unknown[]) => unknown> {
  const { emit, worker, opts } = ctx

  /**
   * Fase locale correzioni 2 (LD1): il provider «Integrato» esiste — crea è
   * IDEMPOTENTE (lo chiama la fine del download E la riparazione di
   * local-model:status). Il nome passa dal catalogo UI (it/en), non più
   * scritto a mano. Torna true se lo ha CREATO (con l'evento agents).
   * OBV4 (fase onboarding-b-dal-vivo): il modello integrato PRONTO diventa
   * anche il modello PRINCIPALE se models.main è vuoto — l'id dal catalogo
   * (localModelMain, pura), mai scritto a mano; una scelta dell'utente non
   * si tocca. Vale da fine download, dalla riparazione dello status e da
   * Impostazioni (chi chiama questa funzione sa che il modello c'è).
   */
  const ensureLocalModelProvider = async (): Promise<boolean> => {
    const created = !providers.getProvider('homun-local')
    if (created) {
      await providers.saveProvider({
        id: 'homun-local', name: uiText(UI.localModelProviderName), kind: 'homun-local',
        baseUrl: '', enabled: true
      })
      emit({ type: 'agents' })
    }
    // OBV4: models.main vuoto → il modello del provider integrato
    const lm = await import('../local-model')
    const main = lm.localModelMain(store.getSetting<MainModel | null>('models.main', null), lm.localModelCatalogEntry())
    if (main) {
      store.setSetting('models.main', main)
      // GC6.1: il modello principale è cambiato → la finestra si ricarica
      emit({ type: 'models' })
    }
    if (created) {
      // GC6.1 (fase guida-correzioni): i provider sono cambiati → la finestra
      // si ricarica l'elenco (e il modello principale se è questo il caso)
      emit({ type: 'models' })
    }
    return created
  }

  // LD1: il lavoro di fine download (provider + agents + onboarding) sta in
  // UN SOLO posto — lo registra qui il demone, una volta; a notificare è
  // startLocalModelDownload (l'unico punto di partenza di OGNI download:
  // Riprendi, Ricomincia e le strade future)
  void import('../local-model').then((lm) => {
    lm.onLocalModelReady(async () => {
      // Save the model first: the last step of the guide reads it.
      await ensureLocalModelProvider()
      // OA3 (fase onboarding-a): il modello integrato pronto chiude il passo
      // model della guida da solo. OA5: e i messaggi in attesa ripartono
      opts.onboarding?.modelBecameReady()
      if (releaseWaitingRequests() > 0) worker.poke()
    })
  }).catch(() => undefined) // senza il modulo locale il demone parte lo stesso

  return {
    // ---- provider ----
    // fase 16c (C1): la chiave NON torna mai al renderer — apiKey sempre '',
    // hasKey e keyHint (ultimi 4) al posto
    'providers:list': () => providers.publicProviders(),
    'providers:save': async ([p]) => {
      await providers.saveProvider(p as import('../../main/agent/providers').ProviderSaveInput)
      emit({ type: 'agents' })
      // fase 16c (C3.3): il PRIMO provider collegato diventa il modello
      // principale («Come gli altri») se models.main non c'è ancora.
      // Fase impostazioni (I3): insieme al principale si scrivono anche la
      // RISERVA del tipo (prima voce di models.fallbackChain) e il REVISORE
      // del tipo (autoReview), così la pagina mostra la catena vera
      const { assignFirstMainModel } = await import('../../main/agent/model-defaults')
      await assignFirstMainModel({
        getMain: () => store.getSetting<MainModel | null>('models.main', null),
        setMain: (m) => store.setSetting('models.main', m),
        savedProvider: () => providers.getProvider((p as { id: string }).id) ?? null,
        getOverrides: () => store.getSetting<import('../../main/agent/model-defaults').ModelDefaultsMap>('providers.modelDefaults', {}),
        supportsTools: (prov, model) => {
          const full = providers.getProvider(prov.id)
          return full ? providers.modelSupportsTools(full, model) : Promise.resolve({ ok: false, checked: false })
        },
        getChain: () => store.getSetting<import('../../shared/types').FallbackRoute[]>('models.fallbackChain', []),
        setChain: (chain) => store.setSetting('models.fallbackChain', chain),
        getReviewer: () => ({ ...DEFAULT_AUTO_REVIEW, ...store.getSetting<AutoReviewSettings>('autoReview', DEFAULT_AUTO_REVIEW) }),
        setReviewer: (cfg) => store.setSetting('autoReview', cfg)
      })
      // OA3 (fase onboarding-a): se la guida è al passo model, il passo si
      // chiude da solo — il provider col modello valido è appena arrivato.
      // OA5: e i messaggi rimasti in attesa partono, una volta sola
      if (opts.onboarding?.modelBecameReady() || store.getSetting<import('../../shared/types').MainModel | null>('models.main', null)) {
        const released = releaseJobsHeldForModel(db(), Date.now())
        if (released > 0) {
          console.log(`[sandbotd] ${released} messaggi in attesa ripartono col nuovo modello`)
          worker.poke()
        }
      }
      // GC6.1 (fase guida-correzioni): provider nuovo (e forse principale
      // assegnato) → la finestra si ricarica elenco e modello
      emit({ type: 'models' })
    },
    'providers:delete': ([id]) => {
      // fase 16c (C3.3): se era il provider del modello principale, models.main si azzera
      providers.deleteProvider(id as string)
      emit({ type: 'agents' })
      // GC6.1: come sopra — anche TOGLIERE un provider cambia elenco e modello
      emit({ type: 'models' })
    },
    'providers:discover': () => providers.discoverProviders(),
    // ---- fase locale (L3): il modello integrato (download, stato, rimozione) ----
    // Lo stato si POLLa dalla scheda Integrato (nessun evento push nuovo); il
    // download parte SOLO qui, dal consenso esplicito mostrato dalla UI.
    'local-model:status': async () => {
      const lm = await import('../local-model')
      const { localModelStatus } = await import('../../main/agent/local-model')
      const entry = lm.localModelCatalogEntry()
      // LC2: il .part da solo non basta — lo stato fonde disco (pure) e
      // processo (download attivo? ultimo errore in memoria nel demone)
      const st = localModelStatus({
        modelsDir: lm.localModelsDir(), entry,
        downloading: lm.localModelDownloading(),
        lastError: lm.localModelDownloadError()
      })
      // LD1: riparazione idempotente — modello ready su disco e provider
      // mancante (per esempio un download finito PRIMA di questa correzione):
      // lo status lo crea, così anche gli stati già rotti si sistemano
      if (st.state === 'ready') await ensureLocalModelProvider()
      const srv = lm.getLocalModelServer().status()
      const gb = (n: number): number => Math.round((n / 1024 ** 3) * 10) / 10
      return {
        state: st.state === 'ready' ? (srv.running ? 'running' : 'ready') : st.state,
        ...(st.state !== 'not-installed' && st.state !== 'ready'
          ? { progress: { bytes: st.bytes, total: st.total } }
          : {}),
        ...(st.state === 'error' ? { error: st.error } : {}),
        model: {
          id: entry.id, label: entry.label, sizeGb: gb(entry.sizeBytes),
          license: entry.license, source: `Hugging Face · ${entry.repo}`,
          ramUseGb: entry.ramUseGb, minRamGb: entry.minRamGb
        },
        // Only the isolated gallery displays a fixed machine. Install and restart
        // still check the real disk independently of this read-only status.
        eligibility: process.env.SANDBOT_TEST_USER_DATA && process.env.SANDBOT_TEST_GALLERIA === '1'
          ? (await import('../../main/agent/local-catalog')).localEligibility(
              { arch: 'arm64', ramGb: 24, freeDiskBytes: 32 * 1024 ** 3 }, entry)
          : lm.localEligibilityOfMachine(entry),
        server: srv
      }
    },
    'local-model:install': async () => {
      const lm = await import('../local-model')
      // LC2: l'idoneità si ricontrolla LATO DEMONE prima di partire — la UI
      // può essere vecchia, manipolata o semplicemente non aggiornata
      const refusal = lm.localModelInstallRefusal()
      if (refusal !== null) return { started: false, error: refusal }
      // il consenso lo ha dato l'utente nella UI: qui parte (o riprende) il
      // download; la fine si vede da local-model:status (poll). LD1: il lavoro
      // di fine download (provider, agents, onboarding) NON sta più qui — lo
      // notifica startLocalModelDownload ai listener registrati dal demone
      void lm.startLocalModelDownload()
      return { started: true }
    },
    'local-model:cancel': async () => {
      const lm = await import('../local-model')
      return { cancelled: lm.cancelLocalModelDownload() }
    },
    /**
     * OBV4 (fase onboarding-b-dal-vivo): la «Continua» del pannello
     * Integrato della guida — il modello è pronto: models.main si scrive se
     * manca (ensureLocalModelProvider: l'id dal catalogo) e il passo si
     * CHIUDE (modelBecameReady). Torna il models.main di adesso.
     */
    'local-model:ensure-main': async () => {
      // OBD4b (fase onboarding-b-dettagli): la protezione non sta solo nella
      // UI — il daemon LEGGE lo stato (come local-model:status): senza
      // modello pronto NESSUNA scrittura (prima creava il provider e
      // assegnava models.main col modello che non c'è) e niente modelBecameReady
      const lmStatus = await import('../local-model')
      const { localModelStatus } = await import('../../main/agent/local-model')
      const stNow = localModelStatus({
        modelsDir: lmStatus.localModelsDir(),
        entry: lmStatus.localModelCatalogEntry(),
        downloading: lmStatus.localModelDownloading(),
        lastError: lmStatus.localModelDownloadError()
      })
      if (stNow.state !== 'ready') return store.getSetting<MainModel | null>('models.main', null)
      await ensureLocalModelProvider()
      opts.onboarding?.modelBecameReady()
      // OA5: e i messaggi rimasti in attesa ripartono, una volta sola
      const released = releaseJobsHeldForModel(db(), Date.now())
      if (released > 0) {
        console.log(`[sandbotd] ${released} messaggi in attesa ripartono col modello integrato`)
        worker.poke()
      }
      return store.getSetting<MainModel | null>('models.main', null)
    },
    // LC2: «Ricomincia» — cancella il .part e riparte da zero (con paused o
    // error: un .part che non si sa se è buono non si riprende, si ricomincia)
    'local-model:restart': async () => {
      const lm = await import('../local-model')
      const refusal = lm.localModelInstallRefusal()
      if (refusal !== null) return { started: false, error: refusal }
      return await lm.restartLocalModelDownload()
    },
    'local-model:remove': async () => {
      const lm = await import('../local-model')
      const r = await lm.removeLocalModelFromDisk()
      providers.deleteProvider('homun-local')
      emit({ type: 'agents' })
      return { freedGb: r.freedGb }
    },
    'providers:test': ([id]) => {
      const p = providers.getProvider(id as string)
      return p ? providers.testProvider(p) : { ok: false, error: uiText(UI.rpcProviderNotFoundLower) }
    },
    // fase 16c (C3.4): prova una configurazione NON salvata. La chiave va
    // SOLO in questa direzione: non si salva, non si logga, non torna indietro.
    // Fase 16c correzioni (R2.3): accetta anche { providerId } — per provare
    // un provider GIÀ salvato (per esempio dopo averne cambiato l'indirizzo)
    // senza ridigitare la chiave: si usa quella in memoria nel daemon, che
    // non torna mai indietro
    'providers:probe': ([config]) => {
      const c = (config ?? {}) as { kind?: string; baseUrl?: string; apiKey?: string; providerId?: string }
      const kind = (typeof c.kind === 'string' && c.kind ? c.kind : 'openai-compatible') as ProviderKind
      const baseUrl = String(c.baseUrl ?? '').trim()
      if (!/^https?:\/\//.test(baseUrl)) return { ok: false, error: 'error' }
      let apiKey = String(c.apiKey ?? '')
      if (!apiKey && typeof c.providerId === 'string') {
        apiKey = providers.getProvider(c.providerId)?.apiKey ?? ''
      }
      return providers.probeProvider({ kind, baseUrl, apiKey })
    },
    // fase 11 (punto 2): chiave per la ricerca web del provider Ollama — vive
    // SOLO nel vault sigillato (mai nei settings in chiaro, mai nel contesto
    // del modello, nei log o in argv); la UI riceve solo un booleano
    'providers:set-web-search-key': async ([providerId, key]) => {
      const p = providers.getProvider(providerId as string)
      if (!p || p.kind !== 'ollama') throw uiError(UI.rpcWebKeyOllama)
      const { setWebSearchKey, clearWebSearchKey } = await import('../../main/agent/web-tools')
      const { getConnectorsKey } = await import('../keychain')
      const deps = { getKey: () => getConnectorsKey() }
      if (key === null || key === '') await clearWebSearchKey(deps)
      else await setWebSearchKey(String(key), deps)
    },
    'providers:web-search-key-set': async ([providerId]) => {
      const p = providers.getProvider(providerId as string)
      if (!p || p.kind !== 'ollama') return false
      const { isWebSearchKeySet } = await import('../../main/agent/web-tools')
      const { getConnectorsKey } = await import('../keychain')
      return isWebSearchKeySet({ getKey: () => getConnectorsKey() })
    },
    // fase 15 (S5): stato di sola lettura dei provider di ricerca per la UI —
    // disponibile, in raffreddamento fino a quando, ultimo errore (tipo e
    // status, MAI la query)
    'websearch:status': async () => {
      const { webSearchStatus } = await import('../../main/agent/web-tools')
      return webSearchStatus()
    }
  }
}
