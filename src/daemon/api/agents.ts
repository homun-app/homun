// Le RPC dei bot: elenco, creazione (anche da template), modifica, archivio,
// eliminazione con ripristino e cartelle del Mac collegate.
import { approvalsMode } from '../../main/agent/auto-review'
import { cancelAgentJobs } from '../../main/store/jobs'
import * as store from '../../main/store/db'
import { db } from '../../main/store/db'
import * as loop from '../../main/agent/loop'
import * as providers from '../../main/agent/providers'
import { avatarValidationError } from '../../shared/avatar'
import { enqueueJob } from '../../main/store/jobs'
import { currentUserLanguage } from '../../main/agent/user-language'
import { loadTemplates, templateById, buildKickstartMessage } from '../../main/templates'
// B2 (fase beta.4): il turno di presentazione del bot creato dal dialogo
import { maybeEnqueueBotIntro } from '../../main/agent/bot-intro'
import type { MainModel } from '../../shared/types'
// fase 17c (C2/C3): testi del catalogo UI — errori RPC nella lingua
// dell'interfaccia, meta.ui sui messaggi [sistema] (il testo per il modello
// resta inglese) e sulle notice
import { uiLanguage, uiText, formatUi, uiError } from '../../main/ui-language'
import { UI } from '../../shared/ui-messages'
// fase cartelle-mac (CM1): le cartelle del Mac collegate al bot
import { linkedFolders, linkFolder, unlinkFolder, setLinkedFolderMode } from '../../main/agent/linked-folders'
import type { ApiContext } from './context'

/** K2: il bot principale non si archivia né si elimina — rifiuto dal daemon. */
function refuseMainAgent(id: string): void {
  if (store.getSetting<string | null>('mainAgentId', null) === id) throw uiError(UI.rpcAgentIsMain)
}

export function agentsMethods(ctx: ApiContext): Record<string, (params: unknown[]) => unknown> {
  const { emit, worker } = ctx
  return {
    // ---- agenti ----
    // X1 (fase sicurezza-beta16): la UI ha bisogno ANCHE dei rimossi (la
    // sezione «Archiviati» e il ripristino): la strada esplicita completa
    'agents:list': () => {
      const defaultApprovalMode = approvalsMode(store)
      return store.listAgentsIncludingRemoved().map(agent => ({ ...agent, defaultApprovalMode }))
    },
    'agents:create': ([name, description]) => {
      // B2 (fase beta.4): il dialogo «Nuovo» passa di qui — il nome scritto
      // resta (birthName: update_self potrà cambiarlo solo finché è ancora
      // questo) e il bot SI PRESENTA da solo (un turno BOT_INTRO, solo se c'è
      // un modello utilizzabile). create_agent e i modelli NON passano di qui.
      const a = store.createAgent(name as string, (description as string) ?? '', { birthName: String(name ?? '') })
      const intro = maybeEnqueueBotIntro(a.id, {
        getAgent: (id) => store.getAgent(id) ?? undefined,
        getEntries: store.getEntries,
        listProviders: store.listProviders,
        getSetting: store.getSetting,
        enqueue: (job) => enqueueJob(db(), job),
        now: () => Date.now()
      })
      if (intro) worker.poke()
      emit({ type: 'agents' })
      return a
    },
    'agents:update': async ([id, patch]) => {
      const p = patch as { approvalMode?: unknown; providerId?: string | null; model?: string | null; avatar?: unknown }
      // fase 16 (U2): l'aspetto si valida qui (famiglia tra le 5, colore
      // c1–c7, null = predefinito) — la UI non è fonte di verità
      if (p.avatar !== undefined) {
        // fase 18a (E0): UiText del catalogo, formato nella lingua dell'interfaccia
        const err = avatarValidationError(p.avatar)
        if (err) throw new Error(formatUi(err, uiLanguage()))
      }
      // fase 9 (punto 1): prima di assegnare provider+modello verifica che il
      // modello supporti i tool (Ollama: /api/show → capabilities "tools");
      // senza → errore leggibile e nessuna assegnazione
      if (p.model !== undefined || p.providerId !== undefined) {
        const a = store.getAgent(id as string)
        const providerId = p.providerId !== undefined ? p.providerId : a?.providerId ?? null
        const model = p.model !== undefined ? p.model : a?.model ?? null
        const provider = providerId ? providers.getProvider(providerId) : undefined
        if (providerId && model && provider) {
          const check = await providers.modelSupportsTools(provider, model)
          if (!check.ok) throw new Error(check.error)
        }
      }
      if (p.approvalMode !== undefined) {
        const agent = store.getAgent(id as string)
        if (!agent || agent.parentId || ![null, 'ask', 'auto', 'never'].some(m => p.approvalMode === m)) throw Error('Invalid approval mode')
      }
      store.updateAgent(id as string, patch as Parameters<typeof store.updateAgent>[1])
      if (p.approvalMode !== undefined) {
        const key = 'approvals.bot.' + id
        if (p.approvalMode === null) store.deleteSetting(key)
        else store.setSetting(key, p.approvalMode)
      }
      emit({ type: 'agents' })
    },
    // K2 (fase team-bot): eliminazione MORBIA — il turno si ferma, i job
    // escono dalla coda, le routine si fermano e il bot prende deleted_at.
    // Chat, memoria e routine restano TUTTE al loro posto: recuperabile in
    // «Archiviati › Eliminati» per 30 giorni, poi purgeRemoved chiama il
    // percorso duro (hardDeleteAgent). Mai sul bot principale.
    'agents:delete': async ([id]) => {
      refuseMainAgent(id as string)
      loop.interrupt(id as string)
      cancelAgentJobs(db(), id as string)
      store.pauseRoutinesOfAgent(id as string)
      store.setAgentDeleted(id as string, Date.now())
      emit({ type: 'agents' })
    },
    // K2: archivia — stesso fermo (turni e routine) ma NIENTE si perde e il
    // bot torna com'era col Ripristina (le routine restano in pausa: decide
    // l'utente se riaccenderle)
    'agents:archive': ([id]) => {
      refuseMainAgent(id as string)
      loop.interrupt(id as string)
      cancelAgentJobs(db(), id as string)
      store.pauseRoutinesOfAgent(id as string)
      store.setAgentArchived(id as string, Date.now())
      emit({ type: 'agents' })
      return { ok: true }
    },
    'agents:unarchive': ([id]) => {
      store.setAgentArchived(id as string, null)
      emit({ type: 'agents' })
      return { ok: true }
    },
    'agents:restore': ([id]) => {
      store.setAgentDeleted(id as string, null)
      emit({ type: 'agents' })
      return { ok: true }
    },
    // fase 7: il bot principale è UNO (setting mainAgentId) — si cambia dalle
    // impostazioni dell'agente ("Rendi principale")
    'agents:set-main': ([id]) => {
      const a = store.getAgent(id as string)
      if (!a) throw uiError(UI.rpcAgentNotFound)
      store.setSetting('mainAgentId', a.id)
      emit({ type: 'agents' })
      return { ok: true }
    },

    // ---- fase 7: template dei bot + kickstart ----
    'templates:list': () => loadTemplates(),
    'agents:create-from-template': async ([templateId]) => {
      const t = templateById(String(templateId))
      if (!t) throw uiError(UI.rpcTemplateUnknown, { id: String(templateId) })
      // fase 17c (C4/C5): nome/descrizione e kickstart nella lingua dell'utente
      const { pickLang } = await import('../../shared/localized')
      const kickLang = currentUserLanguage()
      const a = store.createAgent(pickLang(t.name, kickLang), pickLang(t.description, kickLang))
      // fase 16c (C3.3/C7): con models.main il bot da template nasce «Come gli
      // altri» (null/null: seguirà il principale); senza, il turno di sempre —
      // provider attivo e modello PREDEFINITO (capability "tools" verificata)
      const { assignDefaultModel, newAgentModel } = await import('../../main/agent/model-defaults')
      type ModelDefaultsMap = import('../../main/agent/model-defaults').ModelDefaultsMap
      if (newAgentModel(store.getSetting<MainModel | null>('models.main', null)) === 'assign-default') {
        const assignment = await assignDefaultModel({
          listProviders: () => store.listProviders(),
          getOverrides: () => store.getSetting<ModelDefaultsMap>('providers.modelDefaults', {}),
          supportsTools: (p, model) => {
            const full = providers.getProvider(p.id)
            return full ? providers.modelSupportsTools(full, model) : Promise.resolve({ ok: false, checked: false, error: uiText(UI.rpcProviderNotFoundLower) })
          }
        })
        if (assignment) store.updateAgent(a.id, { providerId: assignment.providerId, model: assignment.model })
      }
      // il kickstart parte come job della coda: un riavvio a metà lo riprende
      // come gli altri turni (payload.entryId, fase 2)
      const now = Date.now()
      enqueueJob(db(), {
        agentId: a.id,
        kind: 'user-message',
        payload: {
          text: buildKickstartMessage(t, kickLang),
          initiator: 'TEMPLATE_IMPORT',
          extraMeta: { templateName: pickLang(t.name, kickLang) }
        },
        runAt: now,
        now
      })
      worker.poke()
      emit({ type: 'agents' })
      return a
    },

    // ---- transcript ----
    'agents:entries': ([agentId, afterId]) => store.getEntries(agentId as string, (afterId as number) ?? 0),
    // ---- fase cartelle-mac (CM1): le cartelle del Mac collegate al bot ----
    // elenco, aggiungi (il confine rifiuta la casa intera, la radice e le zone
    // segrete, in parole), togli, cambia il permesso. Il percorso lo sceglie
    // l'utente nella finestra di sistema (dialog:pick-folder del main)
    'agent-folders:list': ([agentId]) => linkedFolders(String(agentId)),
    'agent-folders:add': ([agentId, path]) => linkFolder(String(agentId), path),
    'agent-folders:remove': ([agentId, path]) => { unlinkFolder(String(agentId), path); return { ok: true as const } },
    'agent-folders:set-mode': ([agentId, path, mode]) => setLinkedFolderMode(String(agentId), path, mode)
  }
}
