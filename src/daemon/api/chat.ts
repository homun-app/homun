// Le RPC della sessione di chat e della finestra: invio e interruzione del turno,
// schermo, terminale, file, attività e widget.
import * as store from '../../main/store/db'
import { db } from '../../main/store/db'
import * as loop from '../../main/agent/loop'
import { enqueueUserMessage, enqueueWidgetResponse } from '../enqueue'
// fase pagine · ritocchi (P1): la pagina letta si risolve sul daemon, sulla
// voce della libreria (il renderer manda solo l'identità)
import { resolveReadingPage } from '../../main/agent/reading-page'
import { getLibraryItem } from '../../main/store/library'
import { answerableOnboardingFocus } from '../onboarding-focus'
import type { ReadingPageMeta } from '../../shared/types'
// fase 17c (C2/C3): testi del catalogo UI — errori RPC nella lingua
// dell'interfaccia, meta.ui sui messaggi [sistema] (il testo per il modello
// resta inglese) e sulle notice
import { ui } from '../../main/ui-language'
import { UI } from '../../shared/ui-messages'
import type { ApiContext } from './context'

/**
 * Fase pagine · ritocchi (P1): la riga «stai leggendo la pagina» la costruisce
 * il DAEMON — il renderer manda solo l'identità (id, version) e comunque il
 * titolo del renderer NON conta: si risolve tutto sulla voce della libreria
 * (titolo ripulito: una riga sola, tetto 120; versione valida o la corrente).
 * L'id che non è un documento della libreria non produce NESSUNA riga.
 */
function resolveReadingPageForChat(raw: unknown): ReadingPageMeta | undefined {
  return resolveReadingPage(raw, (id) => getLibraryItem(id))
}

export function chatMethods(ctx: ApiContext): Record<string, (params: unknown[]) => unknown> {
  const { emit, worker, presence, opts, appendLocalNotice } = ctx
  return {
    'chat:send': ([agentId, text, images, readingPage]) => {
      // fase pagine (G2/G6): la pagina aperta mentre l'utente scrive.
      // Ritocchi (P1): il meta lo risolve il daemon sulla libreria (fonte di
      // verità) — quello risolto è il meta salvato nell'entry, così la storia
      // ricostruisce sempre la stessa riga
      const page = resolveReadingPageForChat(readingPage)
      // OA4 (fase onboarding-a): un messaggio scritto mentre la card del focus
      // è APERTA diventa la sua RISPOSTA LIBERA (come BC3 per le ask_user):
      // la card si chiude e il messaggio è il primo turno vero del bot
      if (!(images as string[] | undefined)?.length) {
        const focusCard = answerableOnboardingFocus(store.getEntries(agentId as string))
        if (focusCard) {
          const job = enqueueWidgetResponse(db(), agentId as string, focusCard.id, text as string, emit)
          if (job) worker.poke()
          return
        }
      }
      enqueueUserMessage(db(), agentId as string, text as string, images as string[] | undefined, emit, undefined, undefined, undefined, page)
      worker.poke()
    },
    'chat:interrupt': ([agentId]) => {
      loop.interrupt(agentId as string)
    },

    // ---- fase 19a (V3): lo schermo del bot ----
    'screen:open': async ([agentId, mode, opts]) => {
      const { screenOpen } = await import('../../main/agent/screen')
      return screenOpen(
        String(agentId ?? ''),
        mode === 'control' ? 'control' : 'view',
        opts && typeof opts === 'object' && (opts as { peek?: unknown }).peek === true ? { peek: true } : undefined
      )
    },
    'screen:release': async ([agentId, note]) => {
      const { screenRelease } = await import('../../main/agent/screen')
      return screenRelease(String(agentId ?? ''), typeof note === 'string' ? note : undefined)
    },
    'screen:status': async ([agentId]) => {
      const { screenStatus } = await import('../../main/agent/screen')
      return screenStatus(String(agentId ?? ''))
    },

    // ---- fase 19b (T2/T3/T4): terminale, file e attività del computer ----
    /** terminal:open — capability monouso per l'endpoint /term/<cap> (solo docker) */
    'terminal:open': async ([agentId]) => {
      const { terminalOpen } = await import('../../main/agent/terminal')
      return terminalOpen(String(agentId ?? ''))
    },
    'files:list': async ([agentId, path]) => {
      const { listBotFiles } = await import('../../main/agent/computer-files')
      return listBotFiles(String(agentId ?? ''), path)
    },
    'files:read': async ([agentId, path]) => {
      const { readBotFile } = await import('../../main/agent/computer-files')
      return readBotFile(String(agentId ?? ''), path)
    },
    // files:export e files:import NON sono canali della UI: li chiama SOLO il
    // main dopo il dialog del Mac (il renderer non vede né sceglie mai un
    // path del Mac se non da quei dialog o dal trascinamento)
    'files:export': async ([agentId, path, macPath]) => {
      const { exportBotFile } = await import('../../main/agent/computer-files')
      return exportBotFile(String(agentId ?? ''), path, macPath)
    },
    'files:import': async ([agentId, dirPath, macPath, overwrite]) => {
      const { importMacFile } = await import('../../main/agent/computer-files')
      return importMacFile(String(agentId ?? ''), dirPath, macPath, overwrite === true ? true : undefined)
    },
    'activity:list': async ([agentId, limit]) => {
      const { listComputerActivity } = await import('../../main/agent/computer-activity')
      return listComputerActivity(String(agentId ?? ''), Number(limit) || undefined)
    },
    'activity:output': async ([agentId, id]) => {
      const { computerActivityOutput } = await import('../../main/agent/computer-activity')
      return { text: await computerActivityOutput(String(agentId ?? ''), String(id ?? '')) }
    },

    // ---- fase 16c (C5): l'Attività globale ----
    /**
     * I dati del feed Attività: task di tutti i bot, esecuzioni delle routine
     * (routine_runs) e i bot che aspettano te. L'ordine, i filtri e la ricerca
     * li fa la funzione pura activityRows del renderer — qui solo i dati.
     */
    'activity:global': async ([limit]) => {
      const { listRoutineRuns } = await import('../../main/store/routine-runs')
      const cap = typeof limit === 'number' && limit > 0 ? Math.min(Math.floor(limit), 500) : 200
      const tasks = store.listTasks().slice(0, cap).map((t) => ({
        id: t.id,
        agentId: t.agent_id,
        title: t.title,
        status: t.status as 'working' | 'needs_input' | 'done' | 'failed' | 'cancelled',
        automatic: (t.automatic ?? 0) === 1 ? (1 as const) : (0 as const),
        createdAt: t.created_at,
        updatedAt: t.updated_at,
        summary: t.summary ?? null
      }))
      const runs = listRoutineRuns(db(), Date.now() - 90 * 86_400_000, cap).map((r) => ({
        id: r.id,
        routineId: r.routine_id,
        agentId: r.agent_id,
        title: r.title,
        startedAt: r.started_at,
        endedAt: r.ended_at,
        outcome: r.outcome,
        reason: r.reason
      }))
      // i bot che aspettano te: approvazione o card in sospeso
      const waiting = store.listAgents().filter((a) => a.status === 'paused-for-approval').map((a) => a.id)
      return { tasks, runs, waiting }
    },

    // ---- fase 3: risposta ai widget ask_user ----
    'widget:respond': async ([agentId, entryId, value]) => {
      const widget = store.getEntries(agentId as string).find((e) => e.id === (entryId as number))
      // fase 6: risposta alla domanda sulle routine in pausa per assenza —
      // "Riattiva tutte" riprende SOLO quelle con pausedForAway, in modo
      // deterministico (non quelle fermate a mano dall'utente)
      if (widget?.meta?.awayResume && presence) {
        const chosen = Array.isArray(value) ? value : [value]
        if (chosen.includes('resume-away')) {
          const resumed = presence.resumeAwayPaused()
          appendLocalNotice(agentId as string, resumed > 0 ? ui(UI.routinesResumed, { count: resumed }) : ui(UI.noRoutinesToResume))
        }
      }
      // OA4 (fase onboarding-a): la card del focus è DETERMINISTICA — il clic
      // su una delle 4 opzioni non apre alcun turno del modello (zero token);
      // il testo libero (da «Scrivi tu…») passa dalla strada delle risposte ai
      // widget: la card si chiude come risposta libera e il messaggio diventa
      // il primo turno vero del bot
      // OAC3 (fase guida): IDEMPOTENTE nel daemon — una card già risolta o
      // chiusa risponde { ok: false }, nessun effetto e nessun job (il
      // controllo e la marcatura stanno in transazione in answerOnboardingFocus);
      // il testo libero sulla card APERTA sveglia il worker come gli altri widget
      if (widget?.meta?.onboardingFocus && opts.onboarding) {
        const meta = widget.meta as { respondedValue?: unknown; widgetDismissed?: boolean }
        if (meta.respondedValue !== undefined || meta.widgetDismissed) return { ok: false }
        const v = Array.isArray(value) ? String(value[0] ?? '') : String(value ?? '')
        if (await opts.onboarding.answerFocus(entryId as number, v)) return { ok: true }
        const freeJob = enqueueWidgetResponse(db(), agentId as string, entryId as number, value as string | string[], emit)
        if (freeJob) worker.poke()
        return { ok: freeJob !== null }
      }
      const job = enqueueWidgetResponse(db(), agentId as string, entryId as number, value as string | string[], emit)
      if (job) worker.poke()
      return { ok: !!job }
    }
  }
}
