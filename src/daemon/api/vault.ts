// Le RPC della cassaforte (vault), dei permessi di compilazione e dei valori
// inseriti in modo sicuro.
import * as store from '../../main/store/db'
import * as loop from '../../main/agent/loop'
import type { SendMessagePayload } from '../../shared/types'
// fase 17c (C2/C3): testi del catalogo UI — errori RPC nella lingua
// dell'interfaccia, meta.ui sui messaggi [sistema] (il testo per il modello
// resta inglese) e sulle notice
import { uiError } from '../../main/ui-language'
import { UI } from '../../shared/ui-messages'
import type { ApiContext } from './context'

export function vaultMethods(ctx: ApiContext): Record<string, (params: unknown[]) => unknown> {
  const { emitUpdatedEntry } = ctx
  const saving = new Set<number>()
  const vault = () => import('../../main/vault')

  return {
    // ---- vault credenziali ----
    'vault:chats': ([action]) => ctx.opts.chatProtection?.(action) ?? 'unavailable',
    'vault:list': () => vault().then((x) => x.listSecretNames()),
    'vault:store': ([name, value]) => vault().then((x) => x.storeSecret(name as string, value as string)),
    'vault:delete': ([name]) => vault().then((x) => x.deleteSecret(name as string)),

    // ---- fase 14 (punto 7b): vault esteso (login, contatti, concessioni) ----
    'vault:items': () => vault().then((x) => x.listVaultItems()),
    'vault:save-login': async ([input]) => {
      const i = input as { id?: string; label: string; origins: string[]; username: string; password: string; totp?: string }
      const id = await vault().then((x) => x.saveLogin(i))
      return { id }
    },
    'vault:save-contact': async ([input]) => {
      const i = input as { id?: string; name: string; emails?: string[]; phones?: string[]; address?: string; notes?: string }
      const id = await vault().then((x) => x.saveContact(i))
      return { id }
    },
    'vault:delete-item': ([kind, key]) => {
      // fase 18a (E0): errore RPC della UI dal catalogo
      if (kind !== 'secret' && kind !== 'login' && kind !== 'contact') throw uiError(UI.rpcInvalidKind, { kind: String(kind) })
      return vault().then((x) => x.deleteVaultItem(kind, String(key)))
    },
    'vault:get-contact': ([id]) => vault().then((x) => x.getContact(String(id))),
    /** Le concessioni "Sempre per questo sito" di fill_credential (Settings → Vault). */
    'fills:grants': async () => {
      const grants = store.listGrants().filter((g) => g.tool === 'fill_credential')
      const logins = await vault().then((x) => x.listLogins())
      return grants.map((g) => {
        const [loginId, origin] = g.target.split('|')
        return {
          id: g.id,
          loginId: loginId ?? g.target,
          label: logins.find((l) => l.id === loginId)?.label ?? loginId ?? '',
          origin: origin ?? '',
          agentId: g.agentId ?? null,
          createdAt: g.createdAt
        }
      })
    },
    'fills:revoke': ([id]) => {
      store.removeGrant(Number(id))
      return { ok: true }
    },
    /**
     * Fase 14 (punto 7e): l'utente ha compilato il modulo sicuro. I valori
     * salvano nel vault QUI (mai in chat) e l'esito torna al modello tramite
     * l'approval risolta: solo "salvato: login «label» (id)" / "salvato:
     * secret NOME".
     */
    'secureinput:submit': async ([agentId, approvalId, values]) => {
      const aid = agentId as string
      const entry = store.getEntries(aid).findLast(
        (e) => e.kind === 'send-message' && e.meta?.approvalId === approvalId && e.meta?.status === 'pending'
      )
      const message = entry?.meta?.message as SendMessagePayload | undefined
      if (!entry || message?.type !== 'secure-input' || saving.has(entry.id)) throw uiError(UI.rpcFormNotFound)
      const checkCurrent = () => {
        if (!loop.awaitingApproval(aid, String(approvalId))) throw uiError(UI.rpcFormNotFound)
      }
      checkCurrent()
      saving.add(entry.id)
      try {
        const v = (values ?? {}) as Record<string, string>
        let outcome: string
        if (message.kind === 'login') {
          const origin = String(v.origin ?? message.origin ?? '').trim()
          if (!origin || !v.username || !v.password) throw uiError(UI.rpcLoginValuesMissing)
          const label = String(v.label ?? message.label ?? '').trim() || 'Login'
          const id = await vault().then((x) => x.saveLogin({
            label, origins: [origin], username: v.username, password: v.password,
            ...(v.totp ? { totp: v.totp } : {})
          }, checkCurrent))
          outcome = `saved: login "${label}" (${id})`
        } else {
          const name = String(v.name ?? message.name ?? '').trim()
          if (!name || !v.value) throw uiError(UI.rpcSecretValuesMissing)
          await vault().then((x) => x.storeSecret(name, v.value, checkCurrent))
          outcome = `saved: secret ${name}`
        }
        checkCurrent()
        store.updateEntryMeta(entry.id, { ...entry.meta, status: 'allowed', savedOutcome: outcome })
        emitUpdatedEntry(aid, entry.id)
        loop.resolveApproval(aid, String(approvalId), 'allow', 'once')
        return { ok: true }
      } finally {
        saving.delete(entry.id)
      }
    }
  }
}
