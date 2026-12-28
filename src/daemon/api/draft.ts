import { claimDraft, settleManualDraft } from '../../main/store/delivery'
// Le RPC delle bozze di invio: invio, scarto, aggiornamento del testo.
import * as store from '../../main/store/db'
import * as permissions from '../../main/agent/permissions'
import { executeTool } from '../../main/agent/tools'
import {
  isExternalSend, applyDraftBody, DEFAULT_EXTERNAL_SEND_TOOLS, type ExternalSendConfig
} from '../../main/agent/external-send'
import type { SendMessagePayload } from '../../shared/types'
// fase 17c (C2/C3): testi del catalogo UI — errori RPC nella lingua
// dell'interfaccia, meta.ui sui messaggi [sistema] (il testo per il modello
// resta inglese) e sulle notice
import { ui, uiError } from '../../main/ui-language'
import { UI } from '../../shared/ui-messages'
// R2 (fase app — ritocchi): l'esito degli invii si ripulisce come gli errori Composio
import { redactComposioSecrets } from '../../main/connectors/composio-actions'
import type { UiText } from '../../shared/types'
import type { ApiContext } from './context'

/**
 * R2 (fase app — ritocchi): il nome umano dell'app di uno strumento d'invio —
 * il toolkit per Composio (describeTool), il nome del server per MCP — per i
 * testi delle notice delle bozze. MAI l'id dello strumento: se il nome non si
 * conosce si torna '' e il messaggio dice «l'app collegata».
 */
async function sendAppName(tool: string): Promise<string> {
  try {
    if (tool.startsWith('composio__')) {
      const { describeComposioTool } = await import('../../main/connectors/composio')
      return describeComposioTool(tool)?.app ?? tool.split('__')[1] ?? ''
    }
    if (tool.startsWith('mcp__')) {
      const { listServers } = await import('../../main/mcp')
      const { serverOfToolName } = await import('../../main/mcp/slug')
      const servers = listServers()
      return (serverOfToolName(servers, tool) ?? servers.find((s) => s.id === tool.split('__')[1]))?.name ?? ''
    }
  } catch {
    // elenco non disponibile: il messaggio resta generico
  }
  return ''
}

import { bindDraft, readDraftServers, reviewRoute, type DraftRoute } from '../../main/mcp/draft-route'
import { confirmations } from '../confirmations'
import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'

export function draftMethods(ctx: ApiContext): Record<string, (params: unknown[]) => unknown> {
  const challenges = confirmations()
  const { appendLocalNotice, emitUpdatedEntry } = ctx
  const save = (agent: string, id: number, meta: Record<string, unknown>) => {
    if (!store.updateEntryMeta(id, meta)) throw uiError(UI.actionUnverified)
    try { emitUpdatedEntry(agent, id) } catch { /* The edit is already committed. */ }
    return { ok: true }
  }
  return {
    // ---- fase 3: azioni sulle bozze (l'invio vero avviene SOLO qui, al click) ----
    'draft:send': async ([agentId, entryId, body, expectedBody, token]) => {
      const aid = agentId as string
      const entry = store.getEntries(aid).find((x) => x.id === (entryId as number))
      const message = entry?.meta?.message as SendMessagePayload | undefined
      if (!entry || entry.kind !== 'send-message' || message?.type !== 'draft') throw uiError(UI.rpcDraftNotFound)
      if (expectedBody != null && message.body !== expectedBody) throw uiError(UI.actionUnverified)
      const meta = entry.meta ?? {}
      const reviewed = JSON.stringify(meta)
      if (meta.status === 'sent' || meta.status === 'discarded') {
        throw uiError(meta.status === 'sent' ? UI.rpcDraftAlreadySent : UI.rpcDraftAlreadyDiscarded)
      }
      if (meta.dispatchPending) return { ok: false }
      // body modificato inline nella card: persistito prima dell'invio
      // D1: aggiorna anche via.args (l'argomento che verrà davvero inviato)
      if (body != null) {
        if (typeof body !== 'string' || !body.trim() || message.bodyLocked) throw uiError(UI.actionUnverified)
        if (body !== message.body) applyDraftBody(message, body)
      }
      const via = message.via
      const notice = (text: UiText): void => {
        appendLocalNotice(aid, text)
      }
      if (!via) {
        notice(ui(UI.rpcDraftNoVia))
        return { ok: false }
      }
      // D1 (difesa in profondità): si eseguono SOLO tool di invio esterno,
      // anche per le bozze salvate nel DB prima della correzione — il click su
      // Invia non può mai eseguire un tool arbitrario lasciato dal modello.
      // Fase 0.3.1001 (M1): lo STESSO classificatore del loop (annotazioni +
      // nome, cfg come sovrascrittura), non più il solo elenco fisso — una
      // bozza con via mcp__ufficio__send_email si può davvero inviare
      const externalCfg = store.getSetting<ExternalSendConfig>('externalSendTools', DEFAULT_EXTERNAL_SEND_TOOLS)
      // fase Composio OAuth (C7 punto 3): la via di una bozza estratta dal
      // blocco è il blocco stesso con UNA sola voce d'invio — si passa anche
      // via.args, così il classificatore la riconosce
      if (!isExternalSend(via.tool, permissions.mcpAnnotationsOf(via.tool), externalCfg, via.args)) {
        // R2 (ritocchi): testo umano col nome dell'app, mai l'id dello strumento
        const app = await sendAppName(via.tool)
        notice(ui(UI.rpcDraftViaRejected, { known: app ? 'yes' : 'no', ...(app ? { app } : {}) }))
        return { ok: false }
      }
      // il click su Invia è il consenso esplicito dell'utente (ha visto tutto il
      // contenuto), ma il gate dei permessi resta in mezzo: una regola blocked
      // nega comunque l'invio
      let draftRoute: DraftRoute | undefined
      let route: ReturnType<typeof bindDraft> = {}
      let connection = ''
      if (via.tool.startsWith('mcp__')) {
        const registry = await import('../../main/mcp')
        const servers = readDraftServers()
        route = bindDraft(servers, via.tool, aid)
        draftRoute = reviewRoute(registry, via.tool, aid, store.getAgent(aid)?.parentId ?? undefined)
        const server = servers.find(s => s.id === route.draftBinding?.server)
        if (!server || !draftRoute?.(via.tool)) {
          notice(ui(UI.actionUnverified))
          return { ok: false }
        }
        connection = server.name.replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim().slice(0, 100)
        if (!connection) return { ok: false }
      }
      const verdict = await permissions.check(via.tool, via.args, aid)
      if (verdict.kind === 'deny') {
        const app = await sendAppName(via.tool)
        notice(ui(UI.rpcDraftBlocked, { known: app ? 'yes' : 'no', ...(app ? { app } : {}) }))
        return { ok: false }
      }
      if (draftRoute) {
        if (!draftRoute(via.tool)) return { ok: false }
        // Without a token it arrives as null: the first click, on the connection the draft was written with, sends
        if (token != null || !isDeepStrictEqual(meta.draftBinding, route.draftBinding)) {
          const scope = createHash('sha256').update(JSON.stringify([aid, entry.id, reviewed, message, route, connection])).digest('hex')
          if (!challenges.consume(token, scope)) {
            return { ok: false, review: { connection, token: challenges.issue(scope) } }
          }
        }
      }
      // Audit evidence only, not a grant.
      const confirmed = { ...meta, ...route, message, manualConfirmedAt: Date.now() }
      const snapshot = JSON.stringify(confirmed)
      let reserved = false
      const reserve = () => {
        if (reserved || !claimDraft(store.db(), entry.id, aid, reviewed, confirmed)) return false
        reserved = true
        return true
      }
      if (draftRoute ? !draftRoute(via.tool) : !reserve()) {
        notice(ui(UI.actionUnverified))
        return { ok: false }
      }
      // Only a rejection from the connector itself can permit another click.
      let response: Awaited<ReturnType<typeof executeTool>> | undefined
      let refusal: string | undefined
      try {
        response = draftRoute
          ? await executeTool(aid, via.tool, via.args, { draftRoute, reserveDraft: () => {
              if (!reserve()) throw Error('Draft unavailable')
            } })
          : await executeTool(aid, via.tool, via.args)
      } catch (e) {
        // A transport failure can also mention quota or authorization.
        // Only standalone rejection messages allow another attempt.
        if (e instanceof Error && /^(?:quota (?:Gmail esaurita|exceeded)|rate limit(?: exceeded)?|invalid recipient|unauthorized|forbidden)[.!]?$/i.test(e.message.trim())) {
          refusal = e.message
        }
      }
      if (!reserved) {
        notice(ui(UI.actionUnverified))
        return { ok: false }
      }
      let ok = false
      let failure = ui(UI.draftUnverified)
      try {
        if (response && !response.meta.error && !response.meta.needsReconnect) {
          ok = settleManualDraft(store.db(), entry.id, aid, snapshot, {
            status: 'sent', sendResult: redactComposioSecrets(response.output.slice(0, 2048))
          })
        } else if (refusal && settleManualDraft(store.db(), entry.id, aid, snapshot, { status: 'refused' })) {
          failure = ui(UI.rpcDraftSendError, { error: redactComposioSecrets(refusal) })
        }
      } catch { /* The reservation remains locked when settlement fails. */ }

      // Subscribers may disconnect after the commit. The stored card wins.
      try { emitUpdatedEntry(aid, entry.id) } catch { /* Reloaded on reconnect. */ }
      if (!ok) {
        try { notice(failure) } catch { /* A notice cannot change delivery status. */ }
      }
      return { ok }
    },
    'draft:discard': ([agentId, entryId, expectedBody]) => {
      const aid = agentId as string
      const entry = store.getEntries(aid).find((x) => x.id === (entryId as number))
      const message = entry?.meta?.message as SendMessagePayload | undefined
      if (!entry || entry.kind !== 'send-message' || message?.type !== 'draft') throw uiError(UI.rpcDraftNotFound)
      if (expectedBody != null && message.body !== expectedBody) throw uiError(UI.actionUnverified)
      if (entry.meta?.dispatchPending) throw uiError(UI.actionUnverified)
      if (entry.meta?.status === 'sent') throw uiError(UI.rpcDraftAlreadySent)
      return save(aid, entry.id, { ...entry.meta, status: 'discarded' })
    },
    'draft:update': ([agentId, entryId, body, expectedBody]) => {
      const aid = agentId as string
      const entry = store.getEntries(aid).find((x) => x.id === (entryId as number))
      const message = entry?.meta?.message as SendMessagePayload | undefined
      if (!entry || entry.kind !== 'send-message' || message?.type !== 'draft') throw uiError(UI.rpcDraftNotFound)
      if (expectedBody != null && message.body !== expectedBody) throw uiError(UI.actionUnverified)
      if (entry.meta?.status === 'sent' || entry.meta?.status === 'discarded') throw uiError(UI.rpcDraftAlreadyClosed)
      if (entry.meta?.dispatchPending) throw uiError(UI.actionUnverified)
      // D1: il body modificato aggiorna anche via.args (il campo mappato sul corpo)
      if (typeof body !== 'string' || !body.trim() || message.bodyLocked) throw uiError(UI.actionUnverified)
      applyDraftBody(message, body)
      return save(aid, entry.id, { ...entry.meta, message })
    }
  }
}
