// Le RPC delle approvazioni e della revisione automatica.
import * as store from '../../main/store/db'
import * as loop from '../../main/agent/loop'
import type { SendMessagePayload, AutoReviewSettings } from '../../shared/types'
import { DEFAULT_AUTO_REVIEW, grantScopeOf } from '../../shared/types'
// fase 17c (C2/C3): testi del catalogo UI — errori RPC nella lingua
// dell'interfaccia, meta.ui sui messaggi [sistema] (il testo per il modello
// resta inglese) e sulle notice
import { uiError } from '../../main/ui-language'
import { UI } from '../../shared/ui-messages'
import type { ApiContext } from './context'

export function approvalsMethods(ctx: ApiContext): Record<string, (params: unknown[]) => unknown> {
  const { emit, emitUpdatedEntry } = ctx
  return {
    // A1 (fase centro-autorizzazioni): tutte le richieste pendenti che
    // spettano all'utente, dalLA tabella approvals (indice su status) unita
    // alle entry delle card — il costo è del numero delle RICHIESTE
    'approvals:pending-all': async () => {
      const center = await import('../../main/store/approvals-center')
      return center.pendingApprovalsAll()
    },

    // A2 (fase approvazioni-chiare): il REGISTRO — le decisioni (chi, come,
    // da dove, quando) e le chiamate passate da sole (grant o regola), dal
    // più recente; query indicizzate col tetto in righe
    'approvals:log': async ([limit]) => {
      const center = await import('../../main/store/approvals-center')
      return center.approvalLog(Number(limit) || 200)
    },
    'approvals:cards': async ([entryIds]) => {
      const center = await import('../../main/store/approvals-center')
      return center.approvalCards(Array.isArray(entryIds) ? entryIds.filter((id) => Number.isSafeInteger(id)) : [])
    },

    // ---- approvazioni ----
    // fase 8 (punto 2): mode 'once' | 'always' (standing grant) | 'turn' (fino
    // a fine turno) | 'minutes10' (fase use-app U3: standing grant con scadenza)
    'approvals:resolve': ([agentId, approvalId, decision, mode, via, scope]) => {
      // Q2 (fase squadra): 'mission' = «Consenti per questa missione» (un grant
      // di 8 ore per OGNI membro, solo sito-interattivo e squadra).
      // A2 (fase approvazioni-chiare): 'server-reads' = «Consenti sempre le
      // letture di <server>» (la grant la scrive permissions:grant-server-reads,
      // qui la card passa e il registro ricorda IL MODO)
      const m = mode === 'always' ? 'always' : mode === 'turn' ? 'turn' : mode === 'minutes10' ? 'minutes10' : mode === 'mission' ? 'mission' : mode === 'site' ? 'site' : mode === 'server-reads' ? 'server-reads' : mode === 'link' ? 'link' : 'once'
      // A2: DA DOVE si decide (chat / center / notification) — finisce nel
      // meta e da lì nella riga del REGISTRO quando la card si chiude
      const v = via === 'center' ? 'center' : via === 'notification' ? 'notification' : 'chat'
      // fase comandi-mac (CM-B): l'AMBITO di «Consenti sempre» — solo per il bot
      // della card ('bot', anche quando non arriva o è sconosciuto) o per
      // tutti i bot ('all'); gli altri modi non lo portano
      const ambito = m === 'always' ? grantScopeOf(scope) : undefined
      // fase 16b (S6): la modalità finisce nel meta dell'entry — la riga dopo
      // la decisione dice «Consentito una volta / per il turno / sempre»
      const aid = String(agentId)
      const entry = store.getEntries(aid).findLast(
        (x) => (x.kind === 'approval' || x.kind === 'send-message') && x.meta?.approvalId === approvalId
      )
      if (entry && entry.meta?.status !== 'pending') return
      if (entry) {
        store.updateEntryMeta(entry.id, { ...entry.meta, resolutionMode: entry.meta?.tool === 'read_api' || entry.meta?.tool === 'screen_read' || entry.meta?.tool === 'delete_agent' ||
          (entry.meta?.tool === 'update_state' && (entry.meta.input as { target?: string })?.target === 'delivery_zone') ? 'once' : m, resolvedVia: v })
        const updated = store.getEntries(aid).find((e) => e.id === entry.id)
        if (updated) emit({ type: 'entries', agentId: aid, entries: [updated] })
      }
      // AH2 (fase aiutanti): la decisione su una card del FIGLIO rinfresca la
      // card «Aiutante» e la card del figlio nella chat del padre (la lista
      // subagents la rilegge: pendingApprovals cambia)
      const parentOf = store.getAgent(aid)?.parentId
      if (parentOf) emit({ type: 'subagents', parentId: parentOf })
      loop.resolveApproval(aid, approvalId as string, decision as 'allow' | 'deny', m, ambito)
      // Q2 (fase squadra): la coda della squadra si aggiorna appena la card si chiude
      if (entry?.meta?.squadId) emit({ type: 'groups' })
    },
    // debug/test: risolve l'approval pending più recente di un agente
    'approvals:resolve-latest': ([agentId, decision]) => {
      const pending = store.getEntries(agentId as string).findLast((x) => x.kind === 'approval' && x.meta?.status === 'pending')
      if (!pending) return null
      loop.resolveApproval(agentId as string, String(pending.meta?.approvalId), decision as 'allow' | 'deny', 'once')
      return String(pending.meta?.approvalId)
    },

    // ---- fase 8 (§3bis L5): regola di auto-review proposta dall'agente ----
    // la regola si salva SOLO qui, al click dell'utente sulla card
    'autoreview:rule-decision': ([agentId, entryId, action]) => {
      const aid = agentId as string
      const entry = store.getEntries(aid).find((e) => e.id === (entryId as number))
      const message = entry?.meta?.message as SendMessagePayload | undefined
      if (!entry || entry.kind !== 'send-message' || message?.type !== 'rule') throw uiError(UI.rpcRuleProposalNotFound)
      if (entry.meta?.ruleStatus) throw uiError(UI.rpcProposalHandled)
      if (action === 'add') {
        // copia difensiva: getSetting restituisce il DEFAULT per riferimento e
        // il DEFAULT non si muta mai (è il fallback di ogni lettura)
        const cur = store.getSetting<AutoReviewSettings>('autoReview', DEFAULT_AUTO_REVIEW)
        const cfg: AutoReviewSettings = { ...cur, allowRules: [...cur.allowRules], blockRules: [...cur.blockRules] }
        const list = message.kind === 'block' ? cfg.blockRules : cfg.allowRules
        if (!list.includes(message.text)) list.push(message.text)
        store.setSetting('autoReview', cfg)
        store.updateEntryMeta(entry.id, { ...entry.meta, ruleStatus: 'added' })
      } else {
        store.updateEntryMeta(entry.id, { ...entry.meta, ruleStatus: 'dismissed' })
      }
      emitUpdatedEntry(aid, entry.id)
      return { ok: true }
    }
  }
}
