// Le RPC dei server MCP: elenco, salvataggio con test, segreti, strumenti.
import * as store from '../../main/store/db'
import type { McpServerSecret } from '../../shared/types'
import { SECRET_KIND } from '../../shared/types'
// fase 17c (C2/C3): testi del catalogo UI — errori RPC nella lingua
// dell'interfaccia, meta.ui sui messaggi [sistema] (il testo per il modello
// resta inglese) e sulle notice
import { uiError } from '../../main/ui-language'
// K1.8 (fase rilascio — correzioni): l'errore tipizzato delle chiavi master
// PP2 (fase plugin-pulita): la scrittura del segreto di un server — la funzione PURA condivisa da mcp:save e mcp:replace-secret
import { stageManual, planServerSecret, applyServerSecretPlan, needsAuthAfterSecret, type ServerSecretOld } from '../server-secret'
import { UI } from '../../shared/ui-messages'
import { notifyMcpServerState } from './notify'
import type { ApiContext } from './context'

export function mcpMethods(ctx: ApiContext): Record<string, (params: unknown[]) => unknown> {
  const { emit, worker, mcp } = ctx
  // The automatic row indicator observes the same probe that updates the bots.
  // Never reuse it for an explicit click or across a configuration change.
  type Check = { ok: boolean; tools?: string[]; error?: string }
  const savedChecks = new Map<string, Promise<Check>>()
  return {
    // ---- MCP ----
    'api-reads:edit': async ([edit]) => (await import('../../main/api-reads')).editReads(edit as import('../../shared/api-reads').ReadEdit),
    'mcp:list': () => mcp().then((x) => x.listServers()),
    'mcp:save': async ([s, secret]) => {
      const x = await mcp()
      // R1: anche il server manuale ha un toolSlug STABILE (se non ce l'ha già)
      const incoming = s as Parameters<typeof x.saveServers>[0][number]
      const stage = stageManual(incoming)
      if (!incoming.toolSlug) {
        const { toolSlugKeeping } = await import('../../main/mcp/slug')
        incoming.toolSlug = toolSlugKeeping(x.listServers(), incoming.id, incoming.name)
      }
      // E1 (fase mcp-env): le VARIABILI del server stdio manuale — i valori
      // NON segreti restano in config, i SEGRETI mai (sanificati qui, vanno
      // cifrati sotto); chi dichiara una riga segreta non vedrà mai il valore
      // tornare indietro da mcp:list
      const storeMod = await import('../../main/connectors/sealed-store')
      const { createConnectorsSecretStore } = storeMod
      const { getConnectorsKey } = await import('../keychain')
      const sealed = stage?.sealed ?? createConnectorsSecretStore({
        getKey: () => getConnectorsKey(),
        getSetting: store.getSetting,
        setSetting: store.setSetting
      })
      const sec = secret as McpServerSecret | undefined
      // PP2 (fase plugin-pulita): la scrittura del segreto è la funzione PURA
      // condivisa con mcp:replace-secret (planServerSecret) e il suo apply —
      // il piano si fa PRIMA, la config si salva DOPO le scritture: una
      // scrittura che non riescita non lascia un server a metà, e auth.kind
      // entra nella config SALVATA (prima si scriveva sull'oggetto del
      // chiamante e non arrivava mai al database: il resolver non mandava il
      // token del form)
      const envForm = incoming.transport === 'stdio' && Boolean(incoming.envSpec?.length || incoming.envValues || incoming.needsAuth)
      const plan = planServerSecret(sec, {
        env: envForm ? ((await sealed.read<Record<string, string>>(incoming.id, SECRET_KIND.env).catch(error => { if (stage) throw error; return null })) ?? {}) : {}
      }, {
        mode: 'save',
        transport: incoming.transport,
        form: envForm ? { envSpec: incoming.envSpec, envValues: incoming.envValues } : undefined
      })
      if (envForm) {
        incoming.envValues = plan.envValues
        // U7 (fase mcp-ui): il needsAuth «da compilare» (variabili riferite
        // importate) si PULISCE quando TUTTE le chiavi hanno un valore
        const { manualNeedsAuthAfterFill } = await import('../../main/mcp/manual-env')
        incoming.needsAuth = manualNeedsAuthAfterFill(incoming.needsAuth, { ...plan.envValues, ...plan.sealedEnv })
      }
      await applyServerSecretPlan(sealed, incoming.id, plan)
      if (plan.auth) incoming.auth = plan.auth
      const equivalent = stage?.commit(incoming, x)
      if (!stage) x.saveServers([...x.listServers().filter((y) => y.id !== incoming.id), incoming])
      savedChecks.delete(incoming.id)
      if (equivalent) x.refreshServerClient(incoming.id)
      else x.disconnectServer(incoming.id)
      // U5 (fase mcp-ui): dopo ogni aggiunta, modifica o riaccensione il test
      // di connessione parte DA SOLO e i bot abilitati ricevono la nota di
      // sistema («Server MCP collegato: <nome> (N strumenti)» / «non parte:
      // <errore>»); la finestra mostra lo stesso esito col pallino della riga.
      // U7: i server «da compilare» (needsAuth) non si testano: non devono
      // ancora funzionare, aspettano i valori dell'utente
      if (incoming.enabled && !incoming.needsAuth) {
        const check = x.testServer(incoming.id).catch((e: unknown) =>
          ({ ok: false, error: e instanceof Error ? e.message : String(e) }))
        savedChecks.set(incoming.id, check)
        void check.then(async (test) => {
          if (savedChecks.get(incoming.id) !== check) return
          await notifyMcpServerState(incoming, test, emit, worker).catch(() => undefined)
        })
      }
      return x.listServers()
    },
    'mcp:delete': async ([id]) => {
      const x = await mcp()
      x.saveServers(x.listServers().filter((y) => y.id !== id))
      savedChecks.delete(id as string)
      x.disconnectServer(id as string)
    },
    'mcp:test': ([id, origin]) => {
      if (origin === 'save') {
        const check = savedChecks.get(id as string)
        if (!check) return { ok: false, error: 'Check superseded' }
        return check.finally(() => {
          if (savedChecks.get(id as string) === check) savedChecks.delete(id as string)
        })
      }
      return mcp().then((x) => x.testServer(id as string))
    },
    // PP2 (fase plugin-pulita): il token di un server si cambia DOVE VIVE il
    // server. RPC stretta: scrive SOLO il segreto cifrato (la funzione
    // condivisa con mcp:save), non tocca nient'altro della config; aggiorna
    // auth.kind se serve; pulisce needsReauth / needsAuth quando ora c'è
    // tutto; poi il test di connessione parte da solo (U5) con la nota di
    // sistema di oggi, e il suo esito torna alla scheda («collegato» / il
    // motivo). Vale per i server manuali E per quelli del catalogo,
    // importati o del registro (stesso id, stesso store). Il valore non si
    // logga mai. Un id inesistente: errore pulito, NESSUNA scrittura.
    'mcp:replace-secret': async ([id, secret]) => {
      const x = await mcp()
      const servers = x.listServers()
      const cfg = servers.find((s) => s.id === id)
      if (!cfg) throw uiError(UI.rpcServerNotFound, { id: String(id) })
      const stage = stageManual(cfg)
      const sec = (secret ?? {}) as McpServerSecret
      if (!sec.bearerToken && Object.keys(sec.headers ?? {}).length === 0 && Object.keys(sec.env ?? {}).length === 0) {
        throw uiError(UI.rpcInvalidValueType, { kind: 'secret' })
      }
      const storeMod = await import('../../main/connectors/sealed-store')
      const { getConnectorsKey } = await import('../keychain')
      const sealed = stage?.sealed ?? storeMod.createConnectorsSecretStore({
        getKey: () => getConnectorsKey(),
        getSetting: store.getSetting,
        setSetting: store.setSetting
      })
      // i segreti vecchi si rileggono SOLO per ciò che si sostituisce (si fondono, una chiave per volta)
      const old: ServerSecretOld = {}
      if (!sec.bearerToken && sec.headers) old.headers = (await sealed.read<Record<string, string>>(cfg.id, SECRET_KIND.headers).catch(error => { if (stage) throw error; return null })) ?? {}
      if (cfg.transport === 'stdio' && sec.env) old.env = (await sealed.read<Record<string, string>>(cfg.id, SECRET_KIND.env).catch(error => { if (stage) throw error; return null })) ?? {}
      const plan = planServerSecret(sec, old, { mode: 'replace', transport: cfg.transport })
      await applyServerSecretPlan(sealed, cfg.id, plan)
      // la config: SOLO auth.kind, needsAuth e needsReauth — e solo se cambiano
      const changed: typeof cfg = { ...cfg }
      let configChanged = false
      if (plan.auth && changed.auth?.kind !== plan.auth.kind) {
        changed.auth = plan.auth
        configChanged = true
      }
      const needsAuth = needsAuthAfterSecret(changed.needsAuth, {
        env: { ...(changed.envValues ?? {}), ...(plan.sealedEnv ?? old.env ?? {}) },
        headers: plan.writes.find((w) => w.kind === 'headers')?.value as Record<string, string> | undefined ?? old.headers ?? {}
      })
      if (needsAuth !== changed.needsAuth) {
        if (needsAuth) changed.needsAuth = needsAuth
        else delete changed.needsAuth
        configChanged = true
      }
      const equivalent = stage?.commit(changed, x)
      // needsReauth lo dice la pagina da connectors.state (stato «needs_auth»
      // dell'ultima prova): l'ultima prova fallita — errore o token scaduto —
      // si dimentica, e il test che parte adesso la riscrive se il nuovo
      // valore non basta
      const states = store.getSetting<Record<string, { status?: string }>>('connectors.state', {})
      if (plan.writes.length > 0 && states[cfg.id] && (states[cfg.id].status === 'needs_auth' || states[cfg.id].status === 'error')) {
        const rest = { ...states }
        delete rest[cfg.id]
        store.setSetting('connectors.state', rest)
      }
      savedChecks.delete(cfg.id)
      if (equivalent) x.refreshServerClient(cfg.id)
      else x.disconnectServer(cfg.id)
      if (!stage && configChanged) x.saveServers(servers.map((s) => (s.id === cfg.id ? changed : s)))
      emit({ type: 'connectors' })
      // U5, come mcp:save — mai per gli spenti e per chi aspetta ancora dei valori
      let test: { ok: boolean; tools?: string[]; error?: string } | null = null
      if (changed.enabled && !needsAuth) {
        const check = x.testServer(cfg.id).catch((e: unknown) =>
          ({ ok: false, error: e instanceof Error ? e.message : String(e) }))
        savedChecks.set(cfg.id, check)
        test = await check
        if (savedChecks.get(cfg.id) !== check) return { ok: true, test: null }
        savedChecks.delete(cfg.id)
        await notifyMcpServerState(changed, test, emit, worker).catch(() => undefined)
      }
      return { ok: true, test }
    },
    // PL2 (fase plugin): gli strumenti completi di un server (annotazioni
    // comprese) per la scheda «Autorizzazioni»
    'mcp:tools': ([id]) => mcp().then((x) => x.toolsOfServer(id as string)),
    // PP2 (fase plugin-pulita): i NOMI dei segreti di ogni server, mai i
    // valori — quali intestazioni e quali variabili sono salvate, e dove c'è
    // un token. Lo chiedono la riga «Account» della scheda (un campo per
    // nome) e la Cassaforte «Dei plugin» («intestazioni: 2»). I valori
    // cifrati si aprono qui e restano qui. Se la chiave manca l'errore
    // arriva intero (MasterKeyUnavailableError): un elenco vuoto mentirebbe.
    'mcp:secret-names': async () => {
      const x = await mcp()
      const storeMod = await import('../../main/connectors/sealed-store')
      const { getConnectorsKey } = await import('../keychain')
      const sealed = storeMod.createConnectorsSecretStore({
        getKey: () => getConnectorsKey(),
        getSetting: store.getSetting,
        setSetting: store.setSetting
      })
      const names = await Promise.all(x.listServers().map(async (s) => {
        const [bearer, headers, env] = await Promise.all([
          sealed.read<string>(s.id, SECRET_KIND.bearer),
          sealed.read<Record<string, string>>(s.id, SECRET_KIND.headers),
          sealed.read<Record<string, string>>(s.id, SECRET_KIND.env)
        ])
        return {
          id: s.id,
          bearer: Boolean(bearer),
          headers: Object.keys(headers ?? {}).filter((k) => headers?.[k]),
          env: Object.keys(env ?? {}).filter((k) => env?.[k])
        }
      }))
      return names.filter((n) => n.bearer || n.headers.length > 0 || n.env.length > 0)
    }
  }
}
