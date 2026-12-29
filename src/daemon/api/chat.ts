import { splitDraft } from '../../shared/chat-draft'
import { acceptChat, chatReceipt, deliveryTransaction } from '../../main/store/delivery'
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
  // Once committed, a disconnected listener or a failed immediate tick must
  // not turn a durable acceptance into an RPC failure. The worker also polls.
  const publish: typeof emit = event => {
    try { emit(event) } catch { console.warn('[sandbotd] Chat event delivery failed') }
  }
  const wakeWorker = () => {
    try { worker.poke() } catch { console.warn('[sandbotd] Immediate queue tick failed') }
  }
  return {
    // User initiated, ephemeral. Never grant a tool access to arbitrary image URLs.
    'chat:load-image': async ([url]) => {
      if (typeof url !== 'string' || url.length > 8192) return null
      const { downloadShowImage } = await import('../../main/agent/show-images')
      const result = await downloadShowImage(url, { sameOriginOnly: true })
      return result.ok ? 'data:' + result.mime + ';base64,' + result.bytes.toString('base64') : null
    },
    'chat:send': ([agentId, text, images, readingPage, nonce]) => {
      const agent = agentId as string
      const events: Parameters<typeof emit>[0][] = []
      const notify: typeof emit = event => { events.push(event) }
      let fresh = false
      const id = acceptChat(db(), agent, nonce, [text, images, readingPage], () => {
        fresh = true
        const page = resolveReadingPageForChat(readingPage)
        if (!(images as string[] | undefined)?.length && typeof text === 'string' && !splitDraft(text)) {
          const card = answerableOnboardingFocus(store.getEntries(agent))
          if (card) return enqueueWidgetResponse(db(), agent, card.id, text as string, notify)
        }
        return enqueueUserMessage(db(), agent, text as string, images as string[] | undefined, notify, undefined, undefined, undefined, page)
      })
      for (const event of events) publish(event)
      if (fresh && id) wakeWorker()
      if (nonce != null) return id
    },
    'chat:receipt': ([agentId, nonce]) => chatReceipt(db(), agentId, nonce),
    'chat:interrupt': ([agentId]) => {
      loop.interrupt(agentId as string, true)
    },

    // ---- fase 19a (V3): lo schermo del bot ----
    'screen:open': async ([agentId, mode, opts]) => {
      const { screenOpen } = await import('../../main/agent/screen')
      const asked = (opts && typeof opts === 'object' ? opts : {}) as { peek?: unknown; noLaunch?: unknown }
      return screenOpen(String(agentId ?? ''), mode === 'control' ? 'control' : 'view', {
        ...(asked.peek === true ? { peek: true } : {}),
        ...(asked.noLaunch === true ? { noLaunch: true } : {})
      })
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
    'activity:global': async ([limit, requests]) => {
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
      if (requests !== true) return { tasks, runs, waiting }
      // what was asked in a chat has no row of its own: the page that shows every job reads it from there
      const teams = await import('../../main/store/groups')
      return {
        tasks, runs, waiting,
        requests: store.listAgents().filter((a) => !a.parentId && !a.archivedAt && !a.deletedAt).flatMap((a) => store.latestRequests(a.id, 600)),
        teams: teams.listGroups().filter((g) => !g.archived_at && !g.deleted_at).map((g) => ({
          id: g.id, name: g.name, coordinatorId: g.coordinator_id, busy: teams.activeGroupTurnCount(g.id) > 0,
          messages: teams.groupMessages(g.id).slice(-200).map((m) => ({ id: m.id, own: m.author_kind === 'user', text: m.text.slice(0, 600), at: m.created_at }))
        }))
      }
    },

    // ---- fase 3: risposta ai widget ask_user ----
    'widget:respond': async ([agentId, entryId, value]) => {
      const widget = store.getEntries(agentId as string).find((e) => e.id === (entryId as number))
      // fase 6: risposta alla domanda sulle routine in pausa per assenza —
      // "Riattiva tutte" riprende SOLO quelle con pausedForAway, in modo
      // deterministico (non quelle fermate a mano dall'utente)
      if (widget?.meta?.awayResume) {
        const choices = Array.isArray(value) ? value : [value]
        const choice = choices[0]
        if (!presence || choices.length !== 1 || (choice !== 'resume-away' && choice !== 'keep-paused')) {
          return { ok: false }
        }
        const events: Parameters<typeof emit>[0][] = []
        const agent = agentId as string
        const result = deliveryTransaction(db(), () => {
          if (store.hasLaterReturnCard(widget.id)) {
            const current = store.getEntries(agent, widget.id - 1).find(e => e.id === widget.id)
            if (current?.meta?.awayResume && current.meta.respondedValue === undefined && !current.meta.widgetDismissed) {
              const meta = { ...current.meta, widgetDismissed: true, widgetDismissalReason: 'newer-return' as const }
              if (!store.updateEntryMeta(current.id, meta)) throw Error('Could not dismiss old return card')
              events.push({ type: 'entries', agentId: agent, entries: [{ ...current, meta }] })
            }
            return { job: null }
          }
          const job = enqueueWidgetResponse(db(), agent, widget.id, value as string | string[], e => events.push(e))
          if (!job || choice !== 'resume-away') return { job }
          const resumed = presence.resumeAwayPaused()
          if (store.listRoutines().some(r => !r.enabled && r.paused_for_away)) {
            throw Error('Could not resume all away routines')
          }
          return { job, resumed }
        })
        for (const event of events) publish(event)
        if (result.resumed !== undefined) {
          try {
            appendLocalNotice(agent, result.resumed > 0
              ? ui(UI.routinesResumed, { count: result.resumed }) : ui(UI.noRoutinesToResume))
          } catch { console.warn('[sandbotd] Away answer notification failed') }
        }
        if (result.job) wakeWorker()
        return { ok: !!result.job }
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
        const freeJob = enqueueWidgetResponse(db(), agentId as string, entryId as number, value as string | string[], publish)
        if (freeJob) wakeWorker()
        return { ok: freeJob !== null }
      }
      const job = enqueueWidgetResponse(db(), agentId as string, entryId as number, value as string | string[], publish)
      if (job) wakeWorker()
      return { ok: !!job }
    }
  }
}
