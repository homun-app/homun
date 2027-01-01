// Le RPC del computer del bot (box): docker, disco, motore, preparazione.
import * as store from '../../main/store/db'
import { dataDir } from '../../main/store/db'
// fase 17c (C2/C3): testi del catalogo UI — errori RPC nella lingua
// dell'interfaccia, meta.ui sui messaggi [sistema] (il testo per il modello
// resta inglese) e sulle notice
import { uiText } from '../../main/ui-language'
import { UI } from '../../shared/ui-messages'
// fase rilascio (A7): lo stato di docker per la UI (percorso risolto, senza spawn)
import { invalidateToolCache } from '../../main/tool-paths'
// M10 (fase 0.3.1001): prefisso dei nomi del box di prova non valido → riga nella UI
import { INVALID_TEST_BOX_PREFIX } from '../../main/sandbox/docker-argv'
// BX1: la risoluzione del percorso di docker vive nel modulo del motore
import { dockerToolStatusInfo } from '../../main/sandbox/docker-engine'
// OBR1: osascript col PERCORSO ASSOLUTO, mai per nome nel PATH
import { SYSTEM_OSASCRIPT } from '../../main/sandbox/system-tools'
import type { ApiContext } from './context'

/**
 * Fase box-container (BX1): lo stato del motore DOCKER per la RPC storica
 * box:docker-status — la risoluzione del percorso vive nel modulo del motore
 * (dockerToolStatusInfo); M10: il prefisso dei nomi del box di prova, se
 * PRESENTE e non valido, compare come riga nella UI (la sandbox non parte).
 */
function dockerToolStatus(): { installed: boolean; running: boolean; path: string; testPrefixInvalid: boolean } {
  return { ...dockerToolStatusInfo(), testPrefixInvalid: INVALID_TEST_BOX_PREFIX !== null }
}

/**
 * Fase avviso-motore (AM2): lo stato del MOTORE per la UI (BX4) — quale è
 * in uso, come sta il motore Apple in parole (BX1.4) e cosa risponde Docker.
 * La sonda aggiorna la memoria dell'auto. È l'UNICA lettura del pannello del
 * bot, che prima guardava Docker da solo (box:docker-status e il suo
 * «Riprova», box:docker-retry). Per questo:
 *   · la lettura è FRESCA — la cache dei percorsi si azzera ad ogni lettura
 *     (prima lo faceva solo box:docker-retry): un Docker Desktop installato
 *     dopo la prima sonda si vede anche dal «Riprova» del pannello;
 *   · M10: porta il prefisso di prova non valido (testPrefixInvalid), così il
 *     pannello legge con UNA chiamata sola.
 */
async function engineStatus() {
  const e = await import('../../main/sandbox/engine')
  invalidateToolCache()
  const { facts, chosen } = await e.refreshAutoEngine()
  return {
    setting: e.sandboxEngineSetting(),
    chosen,
    appleState: e.appleContainerState(facts),
    ...(facts.platform === 'win32' ? { wslcState: e.wslcState(facts) } : {}),
    dockerRunning: dockerToolStatusInfo().running,
    facts,
    testPrefixInvalid: INVALID_TEST_BOX_PREFIX !== null
  }
}

export function boxMethods(ctx: ApiContext): Record<string, (params: unknown[]) => unknown> {
  const { opts } = ctx
  return {
    // ---- fase rilascio (A7): docker c'è? si è avviato? ----
    // Lo stato del tool per la UI: installed = trovato su disco (PATH o i
    // posti noti di Docker Desktop); running = c'è un socket/context a cui
    // parlare (NIENTE spawn: il controllo è a costo zero e senza rete).
    'box:docker-status': () => dockerToolStatus(),
    // «Riprova»: la cache dei percorsi si azzera e si rilegge lo stato
    'box:docker-retry': () => {
      invalidateToolCache()
      return dockerToolStatus()
    },

    // ---- fase box-container (BX3): lo spazio su disco ----
    'box:disk-space': async () => {
      const { runDockerRaw, boxImage } = await import('../../main/sandbox')
      const { activeBoxEngine } = await import('../../main/sandbox/engine')
      const { parseDfJson, diskSpaceRows, freeDiskBytesOf, DISK_MARGIN_BYTES } = await import('../../main/sandbox/disk-space')
      // B1 (fase box-motore-auto): senza motore (auto) le righe restano senza
      // dimensione — MAI numeri inventati, e la RPC non cade
      const engine = activeBoxEngine()
      const dfRaw = engine ? await runDockerRaw(engine.argv.df(), { timeoutMs: 15_000 }).catch(() => null) : null
      const df = dfRaw && dfRaw.exitCode === 0 ? parseDfJson(dfRaw.stdout) : null
      let reclaimable: number | undefined, boxFilesBytes: number | null | undefined
      if (engine?.id === 'apple-container') {
        const { applePsArgv, appleBuilderFromLsJson, appleSystemStatusJsonArgv, parseSystemStatusJson } = await import('../../main/sandbox/apple-container-argv')
        const { appleReclaimableBytes, appleVolumeBytes } = await import('../../main/sandbox/disk-space')
        const { BOX_VOLUME } = await import('../../main/sandbox/docker-argv')
        const read = async (argv: string[]): Promise<string> => runDockerRaw(argv, { timeoutMs: 15_000 }).then(r => r.exitCode === 0 ? r.stdout : '', () => '')
        const [ls, status] = await Promise.all([read(applePsArgv()), read(appleSystemStatusJsonArgv())])
        const root = parseSystemStatusJson(status)?.appRoot ?? null
        reclaimable = await appleReclaimableBytes(root, appleBuilderFromLsJson(ls))
        boxFilesBytes = await appleVolumeBytes(root, BOX_VOLUME)
      }
      let boxImageBytes: number | null = null
      if (engine && (df || engine.id === 'wslc')) { // wslc has no total, but it knows the image
        // BAV2 (fase box-apple-cli-vera): la dimensione la legge il MOTORE —
        // Apple dal JSON dell'image inspect (variants[].size), Docker dal
        // numero in USCITA del suo --format {{.Size}}
        const sz = await runDockerRaw(engine.reads ? engine.reads.imageSizeArgv(boxImage()) : engine.argv.imageSize(boxImage()), { timeoutMs: 15_000 }).catch(() => null)
        if (sz && sz.exitCode === 0) {
          boxImageBytes = engine.reads
            ? engine.reads.imageSizeBytes(sz.stdout)
            : (() => { const n = Number(sz.stdout.trim()); return Number.isFinite(n) ? n : null })()
        }
      }
      // il modello locale: la dimensione del file installato, se c'è
      let modelBytes: number | null = null
      try {
        const { stat } = await import('node:fs/promises')
        const lm = await import('../local-model')
        const path = lm.localModelInstalledPathOf()
        modelBytes = path ? await stat(path).then((s) => s.size).catch(() => null) : null
      } catch { /* nessun modello: la riga resta senza dimensione */ }
      // il modello della memoria: lo dice il motore
      let memoryModelBytes: number | null = null
      try {
        const m = await import('../../main/memory/engine')
        const st = await m.memoryEngineStatus()
        memoryModelBytes = st.model.present ? st.model.bytes ?? null : null
      } catch { /* memoria non disponibile */ }
      return {
        engine: engine?.id ?? 'none',
        rows: diskSpaceRows({ df, boxImageBytes, modelBytes, memoryModelBytes, reclaimable, boxFilesBytes }),
        freeBytes: freeDiskBytesOf(dataDir()),
        marginBytes: DISK_MARGIN_BYTES
      }
    },
    /** «Rimuovi» l'immagine del box: il box si FERMA, l'immagine si elimina. */
    'box:image-remove': async () => {
      const { runDockerRaw, boxImage } = await import('../../main/sandbox')
      const { resolveBoxEngine } = await import('../../main/sandbox/engine')
      const { BOX_CONTAINER } = await import('../../main/sandbox/docker-argv')
      const { setBoxRuntime } = await import('../../main/sandbox/box-runtime')
      const engine = await resolveBoxEngine()
      const stop = await runDockerRaw(engine.argv.stop(BOX_CONTAINER), { timeoutMs: 30_000 }).catch(() => null)
      void stop
      const rm = await runDockerRaw(engine.argv.removeImage(boxImage()), { timeoutMs: 60_000 })
      if (rm.exitCode !== 0) return { ok: false, error: rm.stderr || `exit ${rm.exitCode}` }
      // CC2 (fase computer-card): stop esplicito riuscito — il computer del
      // bot non gira più (il container c'è ancora, fermo)
      setBoxRuntime('stopped')
      return { ok: true }
    },
    /** «Elimina i file dei bot»: IRREVERSIBILE (la UI chiede la conferma). */
    'box:box-files-remove': async () => {
      const { runDockerRaw } = await import('../../main/sandbox')
      const { resolveBoxEngine } = await import('../../main/sandbox/engine')
      const { BOX_CONTAINER, BOX_VOLUME } = await import('../../main/sandbox/docker-argv')
      const { setBoxRuntime } = await import('../../main/sandbox/box-runtime')
      const engine = await resolveBoxEngine()
      // il container va via prima: il volume è in suo uso finché esiste
      await runDockerRaw(engine.argv.stop(BOX_CONTAINER), { timeoutMs: 30_000 }).catch(() => null)
      await runDockerRaw(engine.argv.boxRm(BOX_CONTAINER), { timeoutMs: 30_000 }).catch(() => null)
      const rm = await runDockerRaw(engine.argv.removeVolumes([BOX_VOLUME]), { timeoutMs: 60_000 })
      if (rm.exitCode !== 0) return { ok: false, error: rm.stderr || `exit ${rm.exitCode}` }
      // CC2 (fase computer-card): il box non c'è PIÙ (container e volume tolti)
      setBoxRuntime('missing')
      return { ok: true }
    },
    /**
     * CC2 (fase computer-card): lo stato del BOX — il computer del bot — per
     * la card «Computer». La RPC RILEGGE (le reads del motore) e risponde;
     * l'evento `box` arriva poi SOLO se lo stato è cambiato.
     */
    'box:runtime': async () => {
      const m = await import('../../main/sandbox/box-runtime')
      await m.refreshBoxRuntime()
      return m.boxRuntime()
    },
    /**
     * «Libera spazio» (U4, fase prima-release): la pulizia SICURA del motore
     * con la MISURA dei byte liberati DAVVERO (spazio libero del disco dopo
     * meno prima). Apple: il builder FERMO si cancella e poi le immagini
     * orfane SENZA --all; a builder ACCESO una build è in corso → nessuna
     * pulizia e l'errore 'build-in-progress' (la UI lo dice a parole). Mai
     * l'immagine in uso, mai i file dei bot.
     */
    'box:space-prune': async () => {
      const { runDockerRaw } = await import('../../main/sandbox')
      const { resolveBoxEngine } = await import('../../main/sandbox/engine')
      const { freeDiskBytesOf } = await import('../../main/sandbox/disk-space')
      const engine = await resolveBoxEngine()
      const before = freeDiskBytesOf(dataDir())
      let argvs = engine.argv.pruneSafe()
      if (engine.id === 'apple-container') {
        const { applePsArgv, appleBuilderRunningFromLsJson, appleCleanupArgv } = await import('../../main/sandbox/apple-container-argv')
        const ls = await runDockerRaw(applePsArgv(), { timeoutMs: 15_000 }).catch(() => null)
        const running = ls && ls.exitCode === 0 ? appleBuilderRunningFromLsJson(ls.stdout) : null
        if (running === true) return { ok: false, error: 'build-in-progress' }
        argvs = appleCleanupArgv(running)
      }
      for (const argv of argvs) {
        const r = await runDockerRaw(argv, { timeoutMs: 120_000 }).catch(() => null)
        if (r && r.exitCode !== 0) return { ok: false, error: r.stderr || `exit ${r.exitCode}` }
      }
      const after = freeDiskBytesOf(dataDir())
      const freedBytes = before !== null && after !== null ? Math.max(0, after - before) : null
      return { ok: true, freedBytes }
    },
    // ---- fase box-container (BX4): il motore nelle Impostazioni ----
    // (e, da fase avviso-motore, l'avviso del pannello del bot: engineStatus)
    'box:engine-status': () => engineStatus(),
    /** Il selettore Automatico / Apple container / Docker. */
    'box:engine-set': async ([v]) => {
      const value = String(v ?? '')
      if (value !== 'auto' && value !== 'apple-container' && value !== 'docker' && value !== 'wslc') {
        throw new Error(`invalid sandbox.engine "${value}": auto | apple-container | docker | wslc`)
      }
      store.setSetting('sandbox.engine', value)
      return engineStatus()
    },
    /**
     * «Ripristina»: answers at once, the outcome arrives with the `box` event.
     * The names are the containers the person saw and agreed to stop.
     */
    'box:network-repair': async ([names]) => {
      const { repairBoxNetwork } = await import('../../main/sandbox/box-network')
      const consented = Array.isArray(names) ? names.filter((n): n is string => typeof n === 'string') : undefined
      void repairBoxNetwork({ manual: true, ...(consented ? { consented } : {}) })
        .catch((e) => console.error('[box-network] repair:', e))
      return { ok: true }
    },
    /**
     * «Accendi» il servizio del motore Apple: `container system start
     * --disable-kernel-install` — il kernel NON si scarica mai di nascosto.
     */
    'box:engine-start': async () => {
      const { startAppleService } = await import('../../main/sandbox/engine')
      const r = await startAppleService()
      if (r?.exitCode === 0) return { ok: true }
      const reason = r?.stderr.split('\n').find(line => line.trim())?.trim().replace(/^Error:\s*/, '') || `exit ${r?.exitCode ?? '?'}`
      return { ok: false, error: uiText(UI.boxEngineStartFailed, { reason }) }
    },
    /**
     * Il consenso ESPPLICITO all'installazione del kernel raccomandato (la UI
     * lo chiede solo quando lo stato è kernel-missing): `container system
     * kernel set --recommended`.
     */
    'box:engine-kernel-install': async () => {
      const { appleContainerEngine, engineProbeDeps } = await import('../../main/sandbox/engine')
      const { appleKernelSetRecommendedArgv } = await import('../../main/sandbox/apple-container-argv')
      const r = await engineProbeDeps
        .runCli(appleContainerEngine.command(), appleKernelSetRecommendedArgv(), 300_000)
        .catch(() => ({ stdout: '', stderr: 'spawn failed', exitCode: null }))
      if (r.exitCode !== 0) return { ok: false, error: r.stderr || `exit ${r.exitCode}` }
      return { ok: true }
    },
    // ---- OB1 (fase onboarding-b): la preparazione del computer del bot ----
    /** Lo stato della preparazione (setting box.setup, evento box-setup). */
    'box:setup-state': async () => opts.boxSetup?.state() ?? null,
    /**
     * OBD2 (fase onboarding-b-dettagli): il piano — i passi che la
     * preparazione FARÀ, dagli stessi fatti della partenza (boxSetupPlan).
     * Il consenso del passo Computer elenca solo questi.
     */
    'box:setup-plan': async () => ({ steps: await opts.boxSetup?.plan() ?? [] }),
    /** «Prepara il computer»: la partenza intelligente (dallo stato del motore). */
    'box:setup-start': async () => (await opts.boxSetup?.start()) ?? null,
    /**
     * MB3 (fase modalita-box): la SCELTA dell'utente dalle Impostazioni —
     * dove girano i comandi del bot. Scrive sandbox.mode E sandbox.modeSet
     * INSIEME: una scelta esplicita non si ribalta MAI (né dalla partenza
     * della preparazione di MB1, né dalla migrazione di MB2).
     */
    'box:mode-set': async ([v]) => {
      const value = String(v ?? '')
      if (value !== 'box' && value !== 'host') {
        throw new Error(`invalid sandbox.mode "${value}": box | host`)
      }
      store.setSetting('sandbox.mode', value)
      store.setSetting('sandbox.modeSet', true)
      return { mode: value, modeSet: true }
    },
    /** «Annulla» (mentre il download o l'immagine corrono). */
    'box:setup-cancel': async () => (await opts.boxSetup?.cancel()) ?? null,
    /** «Riprova» (dall'errore o dall'annullato). */
    'box:setup-retry': async () => (await opts.boxSetup?.retry()) ?? null,
    /** «Apri l'installazione» / «Riapri l'installazione» (su awaiting-installer). */
    'box:setup-open-installer': async () => (await opts.boxSetup?.openInstallerNow()) ?? null,
    /**
     * OB5 (fase onboarding-b) + OBR2: «Disinstalla lo strumento di Apple» —
     * stop best-effort, poi osascript con l'UNICO comando FISSO, e SOLO se la
     * guardia di apple-uninstall.ts passa: lo script è un FILE REGOLARE di
     * root:wheel senza scrittura per gruppo o altri, e anche le cartelle
     * /usr/local/bin e /usr/local sono di root e non scrivibili. Se una
     * condizione non vale, NESSUN osascript: l'errore in parole dice di
     * disinstallare a mano, col comando di Apple come TESTO da copiare (mai
     * eseguito da Homun). Alla fine la sonda dello stato del motore.
     */
    'box:engine-uninstall': async () => {
      const { appleContainerEngine, engineProbeDeps, refreshAutoEngine } = await import('../../main/sandbox/engine')
      const u = await import('../../main/sandbox/apple-uninstall')
      const { setBoxRuntime } = await import('../../main/sandbox/box-runtime')
      // 1. il servizio si spegne, best-effort
      await engineProbeDeps.runCli(appleContainerEngine.command(), ['system', 'stop'], 30_000).catch(() => null)
      // CC2 (fase computer-card): il motore è SPENTO — qualunque cosa faccia
      // la guardia dopo, il computer del bot non gira più
      setBoxRuntime('stopped')
      // 2. la guardia su script E cartelle: senza, NIENTE osascript
      const guard = u.uninstallScriptGuardOk(u.uninstallGuardFacts())
      if (!guard.ok) {
        if (guard.reason === 'missing') return { ok: false, error: uiText(UI.boxUninstallNoScript) }
        return { ok: false, error: uiText(UI.boxUninstallUnsafe, { command: u.UNINSTALL_MANUAL_COMMAND }) }
      }
      // 3. l'UNICO comando privilegiato: una COSTANTE, mai composto con dati
      // (OBR1: osascript col suo percorso di sistema, mai per nome)
      const r = await engineProbeDeps
        .runCli(SYSTEM_OSASCRIPT, [...u.UNINSTALL_OSASCRIPT_ARGV], 600_000)
        .catch(() => null)
      if (!r || r.exitCode !== 0) {
        if (r?.stderr) console.error(`[box-uninstall] osascript stderr: ${r.stderr.split('\n')[0]?.slice(0, 200) ?? ''}`)
        return { ok: false, error: uiText(UI.boxUninstallFailed) }
      }
      // 4. lo stato del motore si riguarda
      await refreshAutoEngine().catch(() => undefined)
      return { ok: true }
    }
  }
}
