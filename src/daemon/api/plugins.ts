// Le RPC dei plugin: uso, attivazione, disinstallazione, marketplace.
import * as store from '../../main/store/db'
import { db } from '../../main/store/db'
// PL3 (fase plugin): l'indice dell'uso degli strumenti (tabella «Collegati»)
import { toolUseSummaries } from '../../main/store/tool-use'
import { enqueueUserMessage } from '../enqueue'
import type { SendMessagePayload } from '../../shared/types'
// fase 17c (C2/C3): testi del catalogo UI — errori RPC nella lingua
// dell'interfaccia, meta.ui sui messaggi [sistema] (il testo per il modello
// resta inglese) e sulle notice
import { ui, uiError } from '../../main/ui-language'
import { UI } from '../../shared/ui-messages'
import { resolveEnablePluginCard } from './notify'
import type { ApiContext } from './context'

export function pluginsMethods(ctx: ApiContext): Record<string, (params: unknown[]) => unknown> {
  const { emit, worker, opts, installBridge, emitUpdatedEntry } = ctx
  return {
    // PL3 (fase plugin): l'aggregato INDICIZZATO dell'uso degli strumenti
    // (ultimo uso + settimana) per la tabella «Collegati»
    'plugins:usage': () => toolUseSummaries(db(), Date.now() - 7 * 24 * 3600 * 1000),
    /** Il click su Installa/No della card "Installa plugin" (codice del daemon). */
    // V6 (fase stato-vivo): il click su Attiva/Non ora della scheda offer_enable_plugin
    'plugins:enable': async ([agentId, entryId, decision]) => {
      const aid = agentId as string
      return resolveEnablePluginCard(aid, Number(entryId), decision === 'enable' ? 'enable' : 'not-now', emit, worker)
    },
    'plugins:resolve': async ([agentId, entryId, decision]) => {
      const aid = agentId as string
      const entry = store.getEntries(aid).find((e) => e.id === (entryId as number))
      const message = entry?.meta?.message as SendMessagePayload | undefined
      if (!entry || entry.kind !== 'send-message' || message?.type !== 'plugin') throw uiError(UI.rpcPluginProposalNotFound)
      const status = entry.meta?.status as string | undefined
      // L8: come la card del server — 'installing' prima di iniziare
      if (status === 'installed' || status === 'declined') throw uiError(UI.rpcProposalHandled)
      if (status === 'installing') throw uiError(UI.rpcInstalling)
      if (decision !== 'install') {
        // L7: il "No" cancella lo staging che la card teneva in attesa
        const { discardPluginProposal } = await import('../../main/connectors/install')
        discardPluginProposal(String(message.id))
        store.updateEntryMeta(entry.id, { ...entry.meta, status: 'declined' })
        emitUpdatedEntry(aid, entry.id)
        return { ok: true, installed: false }
      }
      store.updateEntryMeta(entry.id, { ...entry.meta, status: 'installing' })
      emitUpdatedEntry(aid, entry.id)
      // M5: come la card del server — l'eccezione diventa status 'error' col
      // messaggio, e il bot riceve comunque il [sistema]
      let r: { ok: true; message: string } | { ok: false; error: string }
      try {
        const { installPlugin } = await import('../../main/connectors/install')
        r = await installPlugin(message, aid, (await installBridge()).getInstallDeps(), store.setSetting, store.getSetting)
      } catch (e) {
        r = { ok: false, error: e instanceof Error ? e.message : String(e) }
      }
      // K3 (fase conversione-chat): come la card del server — il codice accanto al testo tecnico, e al click
      const { installErrorCodeOf } = await import('../../main/connectors/install')
      const code = r.ok ? undefined : (installErrorCodeOf(r.error) ?? undefined)
      store.updateEntryMeta(entry.id, { ...entry.meta, status: r.ok ? 'installed' : 'error', ...(r.ok ? {} : { error: r.error, ...(code ? { errorCode: code } : {}) }) })
      emitUpdatedEntry(aid, entry.id)
      // fase 17c (C2, MU): come la card del server — testo inglese al modello, ui alla vista
      const text = r.ok ? `[sistema] ${r.message}` : `[sistema] Plugin "${message.name}" NOT installed: ${r.error}`
      enqueueUserMessage(db(), aid, text, undefined, emit, undefined, 'PLUGIN_INSTALLED', {
        ui: r.ok ? ui(UI.sistemaPluginInstalled, { name: message.name }) : ui(UI.sistemaPluginInstallFailed, { name: message.name, error: r.error })
      })
      worker.poke()
      return r.ok ? r : { ...r, ...(code ? { code } : {}) }
    },
    /** Disinstallazione di un plugin: cartelle (Mac e box), server, skill. */
    'plugins:uninstall': async ([name, marketplace]) => {
      const { installedPlugins, uninstallPlugin } = await import('../../main/connectors/install')
      const { getInstallDeps } = await import('../../main/connectors/install-bridge')
      const all = installedPlugins({ getSetting: store.getSetting })
      const rec = all.find((x) => x.name === String(name) && x.marketplace === String(marketplace))
      if (!rec) throw uiError(UI.rpcPluginNotFoundPlain)
      await uninstallPlugin(rec, getInstallDeps(), store.setSetting, store.getSetting)
      emit({ type: 'connectors' })
      return { ok: true }
    },
    /** Marketplace registrati (scheda Marketplace). */
    'marketplace:list': async () => {
      if (!opts.marketplaces) throw uiError(UI.rpcMarketplacesUnavailable)
      return opts.marketplaces.list()
    },
    'marketplace:add': ([source]) => {
      if (!opts.marketplaces) throw uiError(UI.rpcMarketplacesUnavailable)
      return opts.marketplaces.add(String(source ?? ''))
    },
    'marketplace:remove': ([source]) => {
      if (!opts.marketplaces) throw uiError(UI.rpcMarketplacesUnavailable)
      opts.marketplaces.remove(String(source ?? ''))
      return { ok: true }
    }
  }
}
