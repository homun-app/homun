import { claimDraft } from '../../main/store/delivery'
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
import { formatUi, uiLanguage, ui, uiError } from '../../main/ui-language'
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
      const id = tool.split('__')[1] ?? ''
      return listServers().find((s) => s.id === id)?.name ?? ''
    }
  } catch {
    // elenco non disponibile: il messaggio resta generico
  }
  return ''
}

export function draftMethods(ctx: ApiContext): Record<string, (params: unknown[]) => unknown> {
  const { appendLocalNotice, emitUpdatedEntry } = ctx
  return {
    // ---- fase 3: azioni sulle bozze (l'invio vero avviene SOLO qui, al click) ----
    'draft:send': async ([agentId, entryId, body]) => {
      const aid = agentId as string
      const entry = store.getEntries(aid).find((x) => x.id === (entryId as number))
      const message = entry?.meta?.message as SendMessagePayload | undefined
      if (!entry || entry.kind !== 'send-message' || message?.type !== 'draft') throw uiError(UI.rpcDraftNotFound)
      const meta = entry.meta ?? {}
      const reviewed = JSON.stringify(meta)
      if (meta.status === 'sent' || meta.status === 'discarded') {
        throw uiError(meta.status === 'sent' ? UI.rpcDraftAlreadySent : UI.rpcDraftAlreadyDiscarded)
      }
      // body modificato inline nella card: persistito prima dell'invio
      // D1: aggiorna anche via.args (l'argomento che verrà davvero inviato)
      if (typeof body === 'string' && body.trim() && body !== message.body) applyDraftBody(message, body)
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
      const verdict = await permissions.check(via.tool, via.args, aid)
      if (verdict.kind === 'deny') {
        const app = await sendAppName(via.tool)
        notice(ui(UI.rpcDraftBlocked, { known: app ? 'yes' : 'no', ...(app ? { app } : {}) }))
        return { ok: false }
      }
      if (!claimDraft(store.db(), entry.id, aid, reviewed, { ...meta, message })) {
        notice(ui(UI.actionUnverified))
        return { ok: false }
      }
      try {
        const { output, meta: result } = await executeTool(aid, via.tool, via.args)
        if (result.error || result.needsReconnect) {
          store.updateEntryMeta(entry.id, { ...meta, message, status: 'error', dispatchPending: true })
          emitUpdatedEntry(aid, entry.id)
          notice(ui(UI.actionUnverified))
          return { ok: false }
        }
        // R2 (ritocchi): l'esito (troncato a 2 KB, ripulito) vive nel meta della
        // card; NESSUNA notice di conferma — la card è l'unica conferma
        store.updateEntryMeta(entry.id, {
          ...meta, message, status: 'sent',
          sendResult: redactComposioSecrets(output.slice(0, 2048))
        })
        emitUpdatedEntry(aid, entry.id)
        return { ok: true }
      } catch (e) {
        const uncertain = !(e instanceof Error && /\b(quota|rate limit|invalid recipient|unauthorized|forbidden)\b/i.test(e.message))
        store.updateEntryMeta(entry.id, { ...meta, message, status: 'error', dispatchPending: uncertain })
        emitUpdatedEntry(aid, entry.id)
        if (uncertain) notice(ui(UI.rpcDraftSendError, { error: formatUi(ui(UI.actionUnverified), uiLanguage()) }))
        else notice(ui(UI.rpcDraftSendError, { error: redactComposioSecrets(e instanceof Error ? e.message : String(e)) }))
        return { ok: false }
      }
    },
    'draft:discard': ([agentId, entryId]) => {
      const aid = agentId as string
      const entry = store.getEntries(aid).find((x) => x.id === (entryId as number))
      const message = entry?.meta?.message as SendMessagePayload | undefined
      if (!entry || entry.kind !== 'send-message' || message?.type !== 'draft') throw uiError(UI.rpcDraftNotFound)
      if (entry.meta?.dispatchPending) throw uiError(UI.actionUnverified)
      if (entry.meta?.status === 'sent') throw uiError(UI.rpcDraftAlreadySent)
      store.updateEntryMeta(entry.id, { ...(entry.meta ?? {}), status: 'discarded' })
      emitUpdatedEntry(aid, entry.id)
      return { ok: true }
    },
    'draft:update': ([agentId, entryId, body]) => {
      const aid = agentId as string
      const entry = store.getEntries(aid).find((x) => x.id === (entryId as number))
      const message = entry?.meta?.message as SendMessagePayload | undefined
      if (!entry || entry.kind !== 'send-message' || message?.type !== 'draft') throw uiError(UI.rpcDraftNotFound)
      if (entry.meta?.status === 'sent' || entry.meta?.status === 'discarded') throw uiError(UI.rpcDraftAlreadyClosed)
      if (entry.meta?.dispatchPending) throw uiError(UI.actionUnverified)
      // D1: il body modificato aggiorna anche via.args (il campo mappato sul corpo)
      applyDraftBody(message, String(body ?? ''))
      store.updateEntryMeta(entry.id, { ...(entry.meta ?? {}), message })
      emitUpdatedEntry(aid, entry.id)
      return { ok: true }
    }
  }
}
