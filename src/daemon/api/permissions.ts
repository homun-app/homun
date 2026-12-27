// Le RPC dei permessi, delle concessioni, delle deleghe, del rinvio del turno
// e delle impostazioni.
import { teamModelsPrefix, validTeamModels } from '../../shared/team-models'
import { screenKey, validScreenRoutes } from '../../shared/screen-model'
import { limitsPrefix, validLimits } from '../../shared/model-limits'
import * as store from '../../main/store/db'
import { db } from '../../main/store/db'
import { releaseJobsHeldForModel } from '../../main/store/jobs'
// fase 17c (C2/C3): testi del catalogo UI — errori RPC nella lingua
// dell'interfaccia, meta.ui sui messaggi [sistema] (il testo per il modello
// resta inglese) e sulle notice
import { uiError } from '../../main/ui-language'
import { UI } from '../../shared/ui-messages'
// A4 (fase approvazioni-chiare): l'insieme fisso (invii, pagamenti) — puro condiviso
import { fixedAskOf } from '../../shared/tool-classify'
import { changePermissions, type PermissionsChange } from '../../shared/permissions-tools'
import type { ApiContext } from './context'

export function permissionsMethods(ctx: ApiContext): Record<string, (params: unknown[]) => unknown> {
  const { emit, worker, opts } = ctx
  // A4 (fase approvazioni-chiare): difesa in profondità — la regola
  // «Consenti sempre» NON si può sugli strumenti dell'insieme fisso
  // (invii, pagamenti): chiedono sempre, il gate li fa chiedere anche con
  // la regola (vedi permissions.ts). Errore leggibile, niente scritture.
  const refuseFixedSet = (rules: ReadonlyArray<{ tool: string; mode: unknown }> | undefined): void => {
    for (const r of rules ?? []) {
      if (r.mode !== 'always_allow') continue
      if ((r.tool.startsWith('mcp__') || r.tool.startsWith('composio__')) && fixedAskOf(r.tool)) {
        throw uiError(UI.rpcFixedSetNoAlways, { tool: r.tool })
      }
    }
  }
  return {
    // ---- permessi & impostazioni ----
    'permissions:get': () => store.getPermissions(),
    'permissions:set': ([cfg]) => {
      const next = cfg as Parameters<typeof store.setPermissions>[0]
      refuseFixedSet(next?.rules)
      store.setPermissions(next)
      return { ok: true }
    },
    // One change, read and written here in one go: a window cannot undo a rule chosen in another.
    'permissions:change': ([change]) => {
      const c = (change ?? {}) as PermissionsChange
      const mode = (m: unknown): boolean => m === 'always_allow' || m === 'needs_approval' || m === 'blocked'
      const rules = c.rules ?? []
      if (!Array.isArray(rules) || (c.default !== undefined && !mode(c.default)) || !rules.every((r) =>
        r && typeof r.tool === 'string' && !!r.tool && typeof r.pattern === 'string' && !!r.pattern &&
        (r.mode === null || mode(r.mode)) && (r.seen === undefined || mode(r.seen)))) throw new Error('Invalid permission change.')
      refuseFixedSet(rules)
      const next = changePermissions(store.getPermissions(), c)
      store.setPermissions(next)
      return next
    },
    // M4 (fase 0.3.1001): le standing grant («Consenti sempre» delle card) si
    // vedono e si revocano da Impostazioni → Approvazioni
    'grants:list': () => store.listGrants(),
    'grants:revoke': ([id]) => {
      if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1) return { ok: false }
      store.removeGrant(id)
      // An ignored DELETE is not a successful revocation. Already absent is idempotent.
      return { ok: !db().prepare('SELECT 1 FROM grants WHERE id=?').get(id) }
    },
    'grants:routines': async ([id, on]) => {
      if (!Number.isSafeInteger(id) || typeof on !== 'boolean') return { ok: false }
      return { ok: (await import('../routine-consents')).setRoutineConsent(id as number, on) }
    },
    'grants:routine-consents': async () => (await import('../routine-consents')).routineConsents(),
    'grants:answer-routine-consents': async ([shown, keep]) => {
      const ids = (v: unknown): v is number[] => Array.isArray(v) && v.every(x => Number.isSafeInteger(x))
      if (!ids(shown) || !ids(keep)) return { ok: false }
      ;(await import('../routine-consents')).answerRoutineConsents(shown, keep)
      return { ok: true }
    },
    // D2 (fase deleghe): lo stato dei job delle deleghe accodate (per la riga
    // di stato in chat: «in coda» finché il job è queued, «consegnato» quando
    // parte, via quando il job non c'è più — annullato o mai nato)
    'delegations:status': async ([jobIds]) => {
      const { getJobById } = await import('../../main/store/jobs')
      const ids = Array.isArray(jobIds) ? jobIds.map((x) => Number(x)).filter((x) => Number.isInteger(x) && x > 0) : []
      const out: Record<string, 'queued' | 'delivered' | 'gone'> = {}
      for (const id of ids.slice(0, 100)) {
        const j = getJobById(db(), id)
        out[String(id)] = !j || j.status === 'failed' ? 'gone' : j.status === 'queued' ? 'queued' : 'delivered'
      }
      return out
    },
    // D2: l'Annulla della riga «in coda» — il job esce dalla coda e il
    // messaggio non parte
    'delegations:cancel': async ([jobId]) => {
      const { cancelJob } = await import('../../main/store/jobs')
      cancelJob(db(), Number(jobId))
      return { ok: true }
    },
    // B2 (fase b20-bug): il «Riprova» dell'avviso di risposta vuota — lo
    // stesso turno, un'altra volta (turn-retry.ts); poi il worker lo prende
    'turn:retry': async ([agentId, entryId]) => {
      const aid = String(agentId ?? '')
      const { retryTurn } = await import('../turn-retry')
      const entries = store.getEntries(aid)
      const changed: number[] = []
      const r = retryTurn(db(), aid, entries.find((e) => e.id === Number(entryId)), Date.now(), {
        entries, updateMeta: (id, meta) => { store.updateEntryMeta(id, meta); changed.push(id) }
      })
      if (r.ok) {
        if (changed.length) emit({ type: 'entries', agentId: aid, entries: store.getEntries(aid).filter((e) => changed.includes(e.id)) })
        worker.poke()
      }
      return r
    },
    /**
     * M4: «Consenti sempre le letture di <server>» dalla card di un tool MCP
     * con readOnlyHint true — grant `mcp__<server>__*` scope 'readOnly',
     * ricontrollata sulle annotazioni a OGNI chiamata dal gate.
     */
    'permissions:grant-server-reads': ([slug]) => {
      const serverSlug = String(slug ?? '')
      if (!/^[a-z0-9-]+$/.test(serverSlug)) throw uiError(UI.rpcInvalidServerSlug)
      if (!store.listGrants().some((g) => g.tool === `mcp__${serverSlug}__*` && g.scope === 'readOnly')) {
        store.addGrant(`mcp__${serverSlug}__*`, '*', 'readOnly')
      }
      return { ok: true }
    },
    'settings:get': ([key, fallback]) => store.getSetting(key as string, fallback),
    'settings:set': ([key, value]) => {
      if (typeof key !== 'string' || key === 'mcp.servers' || key === 'connectors.secrets') throw uiError(UI.actionUnverified)
      if (String(key).startsWith('approvals.bot.')) throw Error('Use agents:update')
      if (key.startsWith(teamModelsPrefix) && !validTeamModels(value)) throw uiError(UI.actionUnverified)
      if (key === screenKey && !validScreenRoutes(value)) throw uiError(UI.screenInvalid)
      if (typeof key === 'string' && key.startsWith(limitsPrefix)) {
        if (value === null) store.deleteSetting(key)
        else if (validLimits(value)) store.setSetting(key, value)
        else throw uiError(UI.invalidModelLimits)
        return
      }
      store.setSetting(key as string, value)
      if (key === 'approvals.mode' || key === 'autoReview') emit({ type: 'agents' })
      // OA3/OA5 (fase onboarding-a): il modello principale scelto (la UI lo
      // scrive da qui) chiude il passo model della guida e fa ripartire, una
      // volta sola, i messaggi rimasti in attesa
      if (key === 'models.main' && value) {
        opts.onboarding?.modelBecameReady()
        const released = releaseJobsHeldForModel(db(), Date.now())
        if (released > 0) {
          console.log(`[sandbotd] ${released} messaggi in attesa ripartono col modello scelto`)
          worker.poke()
        }
      }
      // GC6.1 (fase guida-correzioni): il modello principale è cambiato (la
      // guida, le Impostazioni, o tolto del tutto) → lo store del renderer
      // si ricarica, la finestra non resta su «Nessun modello»
      if (key === 'models.main') emit({ type: 'models' })
    }
  }
}
