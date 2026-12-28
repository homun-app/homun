// Tool del daemon — i bot: elenco, creazione, modifica, eliminazione.
// tools.ts unisce le definizioni di tutte le famiglie e le chiama dallo switch di executeTool.

import { currentMission } from '../../store/mission-context'
import type { ToolDef } from '../llm'
import { coordinatorNowText } from '../group-turns'
import type { ToolExecResult, ToolTurnContext } from './types'

/** Fase 10 (punto 1): limiti della creazione di bot da parte di un bot. */
export const MAX_CREATE_AGENTS_PER_TURN = 6

export const MAX_AGENTS_TOTAL = 20

export const agentsDefs: ToolDef[] = [
  {
    name: 'send_to_agent',
    description: "Sends a message to another bot: it arrives as <messaggio_da_agente> evidence and they can reply. ids from list_agents.",
    parameters: {
      type: 'object',
      properties: {
        agentId: { type: 'string', description: 'Recipient bot id (from list_agents)' },
        text: { type: 'string', description: 'Message (self-contained: they do not see this chat)' }
      },
      required: ['agentId', 'text']
    }
  },
  {
    name: 'list_agents',
    description: 'Lists the other bots (name, id, description, status) and your groups (id, members, coordinator).',
    parameters: {
      type: 'object',
      properties: {},
      required: []
    }
  },
  {
    name: 'create_agent',
    description: 'Creates another bot: name + COMPLETE ROLE PROMPT (task, deliveries, boundaries). Work arrives via send_to_agent/group.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Name' },
        role: { type: 'string', description: 'COMPLETE role prompt' },
        section: { type: 'string', description: 'Sidebar section, e.g. "Dinner team"' }
      },
      required: ['name', 'role']
    }
  },
  {
    name: 'update_agent',
    description: 'Modifies a bot you created (name, role, section).',
    parameters: {
      type: 'object',
      properties: {
        agentId: { type: 'string', description: 'Bot id' },
        name: { type: 'string', description: 'New name' },
        role: { type: 'string', description: 'New complete role prompt' },
        section: { type: 'string', description: 'New sidebar section' }
      },
      required: ['agentId']
    }
  },
  // B2 (fase beta.4): il bot aggiorna il PROPRIO profilo — come update_bot di
  // Rakazo, disponibile a ogni bot anche fuori dalla presentazione.
  // BC2 (fase beta.4 — correzioni): la descrizione riprende la clausola di
  // update_bot di Rakazo (run-instructions.ts:363): quando non ha ancora un
  // ruolo e il lavoro diventa chiaro, SE LO SCRIVE DA SOLO
  {
    name: 'update_self',
    description: 'Updates your own profile. When you have no role yet and your job becomes clear, set your description and instructions yourself. Change your name only if the user asks. Facts to remember go in memory.',
    parameters: {
      type: 'object',
      properties: {
        description: { type: 'string', description: 'One line: what you do' },
        role: { type: 'string', description: 'Your instructions: how you do it' },
        name: { type: 'string', description: 'Only if the user asked for a different name and yours is still the one they typed at creation' },
        agentId: { type: 'string', description: 'Optional check: must be your own id (you can only update yourself)' }
      }
    }
  },
  {
    name: 'delete_agent',
    description: 'Deletes a bot you created, with chats and memories: ALWAYS asks the user (card). The main bot stays.',
    parameters: {
      type: 'object',
      properties: {
        agentId: { type: 'string', description: 'Id of your bot to delete' }
      },
      required: ['agentId']
    }
  },
]

export async function listAgentsTool(
  agentId: string,
  tool: string,
  input: Record<string, unknown>,
  ctx: ToolTurnContext
): Promise<ToolExecResult> {
  // fase 7: gli ALTRI bot dell'utente; fase 10: anche i gruppi di cui il
  // bot è membro (id, membri, coordinatore) per post_to_group
  const dbMod = await import('../../store/db')
  const groupsMod = await import('../../store/groups')
  const root = currentMission()
  if (root !== undefined) {
    const groupId = groupsMod.getGroupMessage(root)?.group_id
    const group = groupsMod.groupsOfMember(agentId).find(g => g.id === groupId)
    const members = group ? groupsMod.groupMemberIds(group.id, root) : []
    if (!group || !members.includes(agentId)) return { output: 'Mission team unavailable.', meta: { error: true } }
    const lines = [`Mission team: ${group.name} (group id ${group.id}). Delegate via post_to_group only.`]
    for (const id of members) {
      const member = dbMod.getAgent(id)
      if (member) lines.push(`- ${member.name} (id ${id})${id === group.coordinator_id ? ' — coordinator' : ''}`)
    }
    return { output: lines.join('\n'), meta: {} }
  }
  const roster = dbMod.listAgents()
  const others = roster.filter((a) => a.id !== agentId)
  const lines = others.length
    ? others.map((a) => `- ${a.name} (id ${a.id}) · status: ${a.status}${a.description ? ` · ${a.description}` : ''}`)
    : ['No other bots: you are the user\'s only agent.']
  const names = new Map(roster.map(a => [a.id, a.name]))
  const groups = groupsMod.groupsOfMember(agentId)
  if (groups.length) {
    lines.push('', 'GROUPS you belong to (write with post_to_group; @name calls a member, @tutti = everyone):')
    for (const g of groups) {
      const members = groupsMod.groupMemberIds(g.id).filter(id => names.has(id)).map(id => names.get(id))
      lines.push(`- ${g.name} (group id ${g.id}, members: ${members.join(', ')})${g.coordinator_id && names.has(g.coordinator_id) ? ` — coordinator: ${names.get(g.coordinator_id)}` : ''}`)
    }
  }
  return { output: lines.join('\n'), meta: {} }
}

export async function createAgentTool(
  agentId: string,
  tool: string,
  input: Record<string, unknown>,
  ctx: ToolTurnContext
): Promise<ToolExecResult> {
  // fase 10 (punto 1): il bot crea altri bot — role è il prompt di ruolo
  // completo e diventa la description; NESSUN kickstart (difetto di Grok):
  // il bot nuovo non riceve turni finché qualcuno non gli scrive
  const name = String(input.name ?? '').trim()
  const role = String(input.role ?? '').trim()
  const section = input.section !== undefined ? String(input.section ?? '').trim() : ''
  if (!name || !role) {
    return { output: 'Bot not created: name and role are required (the complete role prompt: task, who it delivers to, what NOT to do without the user\'s ok).', meta: {} }
  }
  const dbMod = await import('../../store/db')
  if (dbMod.listAgents().length >= MAX_AGENTS_TOTAL) {
    return { output: `Bot not created: there are already ${MAX_AGENTS_TOTAL} bots (the cap). Delete one with delete_agent or talk to the user about it.`, meta: {} }
  }
  const created = dbMod.createAgent(name, role, { createdBy: agentId, ...(section ? { section } : {}) })
  // fase 16c (C3.3): con models.main il bot nuovo nasce «Come gli altri»
  // (null/null: seguirà il principale quando cambia); senza, il turno di
  // sempre — defaultModel del provider attivo (capability "tools"
  // verificata), ripiego sul modello del creatore
  const { assignDefaultModel, newAgentModel } = await import('../model-defaults')
  type ModelDefaultsMap = import('../model-defaults').ModelDefaultsMap
  let providerId: string | null = null
  let model: string | null = null
  let followsMain = false
  try {
    const providersMod = await import('../providers')
    const main = dbMod.getSetting<import('../../../shared/types').MainModel | null>('models.main', null)
    if (newAgentModel(main) === 'follows-main') {
      followsMain = true
    } else {
      const assignment = await assignDefaultModel({
        listProviders: dbMod.listProviders,
        getOverrides: () => dbMod.getSetting<ModelDefaultsMap>('providers.modelDefaults', {}),
        // come la RPC agents:create-from-template: il provider completo si
        // risolve per id (la dipendenza accetta la forma ridotta)
        supportsTools: (p, m) => {
          const full = providersMod.getProvider(p.id)
          return full
            ? providersMod.modelSupportsTools(full, m)
            : Promise.resolve({ ok: false, checked: false, error: 'provider not found' })
        }
      })
      if (assignment?.model) {
        providerId = assignment.providerId
        model = assignment.model
      }
    }
  } catch {
    // verifica non disponibile: sotto col ripiego, i modelli del creatore
  }
  if (!followsMain && !model) {
    // fase 16c correzioni (R3.3): il ripiego sul modello del CREATORE
    // passa da resolveAgentModel (main = null: qui interessa SOLO il
    // modello proprio) — con l'elenco dei provider attivi la copia avviene
    // solo se il provider del creatore è ancora collegato (regola R3.6:
    // provider, modello e credenziale vincono insieme); se no il figlio
    // nasce null/null e segue il principale, come un bot nuovo
    const { resolveAgentModel } = await import('../../../shared/agent-model')
    const creator = dbMod.getAgent(agentId)
    const resolvedCreator = resolveAgentModel(
      creator ?? {},
      null,
      dbMod.listProviders().map((x) => ({ id: x.id, enabled: x.enabled }))
    )
    if (resolvedCreator && !resolvedCreator.followsMain) {
      providerId = resolvedCreator.providerId
      model = resolvedCreator.model
    }
  }
  if (!followsMain && providerId && model) dbMod.updateAgent(created.id, { providerId, model })
  return {
    output: `Bot "${name}" created (internal id, not for the user: ${created.id}${section ? `, section "${section}"` : ''}), ${followsMain ? 'model follows the main model (same as the others)' : `provider ${providerId ?? '—'} model ${model ?? 'NOT assigned'}`}. The role you gave it is its description. It does NOT start on its own and does NOT greet the user: write to it yourself (send_to_agent) or assign it work in the group.`,
    meta: { createdAgentId: created.id }
  }
}

export async function updateAgentTool(
  agentId: string,
  tool: string,
  input: Record<string, unknown>,
  ctx: ToolTurnContext
): Promise<ToolExecResult> {
  // fase 10 (punto 1): senza card solo per i PROPRI bot (il loop bypassa il
  // gate); per gli altri la card è il consenso dell'utente. Il principale mai.
  const dbMod = await import('../../store/db')
  const { mainAgentOf } = await import('../../../daemon/presence')
  const target = dbMod.getAgent(String(input.agentId ?? ''))
  if (!target) return { output: `Bot not found ("${String(input.agentId ?? '')}"): find the exact id with list_agents.`, meta: {} }
  if (target.archivedAt != null || target.deletedAt != null) return { output: 'Bot unavailable. Refresh list_agents.', meta: { error: true } }
  // fase 12 (punto 1): un id di FIGLIO non si aggiorna da qui
  const refusal = dbMod.subagentRefusal(target.id)
  if (refusal) return { output: refusal, meta: {} }
  const main = mainAgentOf(dbMod.listAgents(), dbMod.getSetting<string | null>('mainAgentId', null))
  if (main?.id === target.id) {
    return { output: 'The main bot cannot be modified from tools: it is the user\'s point of contact.', meta: {} }
  }
  const patch: { name?: string; description?: string; section?: string } = {}
  if (input.name !== undefined && String(input.name).trim()) patch.name = String(input.name).trim()
  if (input.role !== undefined && String(input.role).trim()) patch.description = String(input.role).trim()
  if (input.section !== undefined) patch.section = String(input.section ?? '').trim()
  if (!Object.keys(patch).length) {
    return { output: 'Nothing to update: name, role or section is required.', meta: {} }
  }
  dbMod.updateAgent(target.id, patch)
  return { output: `Bot "${target.name}" updated (${Object.keys(patch).join(', ')}).`, meta: { updatedAgentId: target.id } }
}

export async function updateSelfTool(
  agentId: string,
  tool: string,
  input: Record<string, unknown>,
  ctx: ToolTurnContext
): Promise<ToolExecResult> {
  // B2 (fase beta.4): il bot aggiorna il PROPRIO profilo (come update_bot
  // di Rakazo) — mai l'aspetto, il modello o i permessi; un agentId altrui
  // si rifiuta; il nome cambia solo se è ancora quello scritto nel
  // dialogo (birthName) e l'utente ne ha chiesto un altro. La riga di
  // sistema la scrive il LOOP dal meta.selfUpdate, come le automation.
  const dbMod = await import('../../store/db')
  if (input.agentId !== undefined && String(input.agentId) !== agentId) {
    return { output: 'update_self only updates YOUR OWN profile: you cannot touch another bot.', meta: {} }
  }
  const self = dbMod.getAgent(agentId)
  if (!self) return { output: `Bot not found ("${agentId}").`, meta: {} }
  const description = typeof input.description === 'string' ? input.description.trim() : ''
  const role = typeof input.role === 'string' ? input.role.trim() : ''
  const wantsName = typeof input.name === 'string' && !!input.name.trim()
  const patch: { name?: string; description?: string } = {}
  const fields: string[] = []
  // description = UNA riga (cosa fa), role = le istruzioni (come): nel
  // profilo la riga viene prima, le istruzioni dopo.
  // BC2 (fase beta.4 — correzioni): MERGE invece di sovrascrivere — le due
  // parti del profilo corrente si separano al PRIMO \n\n (senza: tutto
  // «riga»); la sola description sostituisce la riga e tiene le
  // istruzioni, il solo role fa il contrario
  if (description || role) {
    const splitAt = self.description.indexOf('\n\n')
    const curLine = splitAt < 0 ? self.description : self.description.slice(0, splitAt)
    const curRole = splitAt < 0 ? '' : self.description.slice(splitAt + 2)
    patch.description = [description || curLine, role || curRole].filter(Boolean).join('\n\n')
    if (description) fields.push('description')
    if (role) fields.push('role')
  }
  let nameNote = ''
  if (wantsName) {
    // solo se è ancora il nome scritto nel dialogo (birthName) e non è
    // mai cambiato: il resto lo decide l'utente dalle Impostazioni
    if (self.birthName && self.name === self.birthName) {
      patch.name = String(input.name).trim()
      fields.push('name')
    } else {
      nameNote = ' Your name stays: with update_self it can change only while it is still the one the user typed when creating you, and only if they asked for a different one.'
      if (!Object.keys(patch).length) return { output: `Nothing updated.${nameNote}`, meta: {} }
    }
  }
  if (!Object.keys(patch).length) {
    return { output: 'Nothing to update: description, role or name is required.', meta: {} }
  }
  dbMod.updateAgent(self.id, patch)
  return {
    output: `Your profile is updated (${fields.join(', ')}).${nameNote}`,
    meta: { selfUpdate: { fields } }
  }
}

export async function deleteAgentTool(
  agentId: string,
  tool: string,
  input: Record<string, unknown>,
  ctx: ToolTurnContext
): Promise<ToolExecResult> {
  // fase 10 (punto 1): SEMPRE con card (il gate chiede) e SOLO bot creati
  // da questo agente — l'esecuzione ricontrolla comunque la proprietà
  const dbMod = await import('../../store/db')
  const { cancelAgentJobs } = await import('../../store/jobs')
  const { mainAgentOf } = await import('../../../daemon/presence')
  const loopMod = await import('../loop')
  const target = dbMod.getAgent(String(input.agentId ?? ''))
  if (!target) return { output: `Bot not found ("${String(input.agentId ?? '')}").`, meta: {} }
  if (target.archivedAt != null || target.deletedAt != null) return { output: 'Bot unavailable. Refresh list_agents.', meta: { error: true } }
  const main = mainAgentOf(dbMod.listAgents(), dbMod.getSetting<string | null>('mainAgentId', null))
  if (main?.id === target.id) {
    return { output: 'The main bot cannot be deleted.', meta: {} }
  }
  // fase 12 (punto 1): un id di FIGLIO non si elimina da qui (muore col padre)
  const delRefusal = dbMod.subagentRefusal(target.id)
  if (delRefusal) return { output: delRefusal, meta: {} }
  if (target.createdBy !== agentId) {
    return { output: `"${target.name}" is not a bot you created: you can only delete your own. Talk to the user or the creator.`, meta: {} }
  }
  // come agents:delete della RPC: prima si ferma il turno, poi la coda
  loopMod.interrupt(target.id)
  cancelAgentJobs(dbMod.db(), target.id)
  const elections = dbMod.deleteAgent(target.id)
  // fase memoria-engramma (M5): memorie e storia del bot eliminato si
  // purgano in coda (job memory-forget-agent nel demone)
  try {
    const { enqueueForgetAgent } = await import('../../memory/engine')
    enqueueForgetAgent(dbMod.db(), target.id)
  } catch {
    // niente coda (es. test del solo tool): la purga la farà il demone
  }
  // fase 16b (S1.1): i gruppi che hanno eletto un nuovo coordinatore
  // ricevono la riga di sistema nel gruppo
  if (elections.length) {
    const groupsMod = await import('../../store/groups')
    for (const el of elections) {
      const name = dbMod.getAgent(el.coordinatorId)?.name ?? el.coordinatorId
      groupsMod.addGroupMessage({
        groupId: el.groupId, authorKind: 'system', authorId: null, authorName: 'sistema',
        text: coordinatorNowText(name)
      })
    }
  }
  return {
    output: `Bot "${target.name}" deleted with its chats, memories and routines.`,
    meta: { deletedAgentId: target.id, ...(elections.length ? { groupChanged: elections[0]!.groupId } : {}) }
  }
}
