// Tool del daemon — i gruppi di bot.
// tools.ts unisce le definizioni di tutte le famiglie e le chiama dallo switch di executeTool.

import type { ToolDef } from '../llm'
import { MAX_GROUP_MEMBERS, coordinatorNowText } from '../group-turns'
// X1 (fase sicurezza-beta16): le pure dei bot rimossi (store mockato nei test)
import { removedAgentRefusalOf } from '../../store/removed'
import type { ToolExecResult, ToolTurnContext } from './types'

export const groupsDefs: ToolDef[] = [
  {
    name: 'create_group',
    description: 'Creates a work group with some of the bots (you are a member). Then the kickoff in post_to_group.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Name' },
        description: { type: 'string', description: 'Purpose and rules' },
        memberIds: { type: 'array', items: { type: 'string' }, description: 'Member ids (max 6; you are added)' },
        coordinatorId: { type: 'string', description: 'Coordinator (a member)' }
      },
      required: ['name', 'description', 'memberIds']
    }
  },
  {
    name: 'update_group',
    description: 'Modifies one of your groups: name, rules, members, coordinator.',
    parameters: {
      type: 'object',
      properties: {
        groupId: { type: 'number', description: 'Group id' },
        name: { type: 'string', description: 'New name' },
        description: { type: 'string', description: 'New rules' },
        addMemberIds: { type: 'array', items: { type: 'string' }, description: 'Ids to add' },
        removeMemberIds: { type: 'array', items: { type: 'string' }, description: 'Ids to remove' },
        coordinatorId: { type: 'string', description: 'New coordinator' }
      },
      required: ['groupId']
    }
  },
]

export async function createGroupTool(
  agentId: string,
  tool: string,
  input: Record<string, unknown>,
  ctx: ToolTurnContext
): Promise<ToolExecResult> {
  // fase 10 (punto 2): max 6 bot + l'utente; il creatore entra se manca
  const name = String(input.name ?? '').trim()
  const description = String(input.description ?? '').trim()
  const memberIds = [...new Set(Array.isArray(input.memberIds) ? input.memberIds.map((m) => String(m)) : [])]
  if (!name || !description) {
    return { output: 'Group not created: name and description are required (purpose and rules: every member reads them on every turn).', meta: {} }
  }
  const dbMod = await import('../../store/db')
  const groupsMod = await import('../../store/groups')
  const agents = dbMod.listAgents()
  // fase 12 (punto 1): un id di figlio non è un bot — messaggio esplicito
  for (const id of memberIds) {
    const refusal = dbMod.subagentRefusal(id)
    if (refusal) return { output: `Group not created: ${refusal}.`, meta: {} }
    // X1 (fase sicurezza-beta16): un bot RIMOSSO non entra in un team
    const removedRefusal = removedAgentRefusalOf(dbMod.getAgent(id))
    if (removedRefusal) return { output: `Group not created: ${removedRefusal}`, meta: {} }
  }
  const missing = memberIds.filter((id) => !agents.some((a) => a.id === id))
  if (missing.length) {
    return { output: `Group not created: these ids are not existing bots (${missing.join(', ')}): find the ids with list_agents.`, meta: {} }
  }
  const coordinatorId = input.coordinatorId !== undefined && input.coordinatorId !== null ? String(input.coordinatorId) : null
  const total = new Set([...memberIds, agentId])
  if (coordinatorId && !total.has(coordinatorId)) {
    return { output: 'The coordinator must be a member of the group: add it to the memberIds.', meta: {} }
  }
  if (total.size > MAX_GROUP_MEMBERS) {
    return { output: `Too many members: a group has at most ${MAX_GROUP_MEMBERS} bots (including you) besides the user.`, meta: {} }
  }
  // fase 16b (S1.1): senza coordinatorId il coordinatore è chi crea il
  // gruppo (già membro automatico): un gruppo senza coordinatore non esiste
  const group = groupsMod.createGroup(name, description, agentId, memberIds, coordinatorId)
  const nameOf = (id: string): string => agents.find((a) => a.id === id)?.name ?? id
  const members = groupsMod.groupMemberIds(group.id).map(nameOf)
  return {
    output: `Group "${name}" created (group id ${group.id}). Members: ${members.join(', ')} + the user (always in). Coordinator: ${nameOf(group.coordinator_id ?? agentId)}. Now write the kickoff message with post_to_group({groupId: ${group.id}, text}): goal, constraints, who does what with @mentions.`,
    meta: { groupChanged: group.id }
  }
}

export async function updateGroupTool(
  agentId: string,
  tool: string,
  input: Record<string, unknown>,
  ctx: ToolTurnContext
): Promise<ToolExecResult> {
  // fase 10 (punto 2): il creatore senza card (loop pre-gate), i membri con
  // card; i non membri non possono toccare il gruppo
  const dbMod = await import('../../store/db')
  const groupsMod = await import('../../store/groups')
  const groupId = Number(input.groupId)
  const group = groupsMod.getGroup(groupId)
  if (!group || group.archived_at != null || group.deleted_at != null) return { output: `Group ${Number.isFinite(groupId) ? groupId : JSON.stringify(input.groupId)} not found.`, meta: {} }
  if (group.created_by !== agentId && !groupsMod.isGroupMember(groupId, agentId)) {
    return { output: `You are not a member of the group "${group.name}": you cannot modify it.`, meta: {} }
  }
  const add = [...new Set(Array.isArray(input.addMemberIds) ? input.addMemberIds.map((m) => String(m)) : [])]
  const remove = [...new Set(Array.isArray(input.removeMemberIds) ? input.removeMemberIds.map((m) => String(m)) : [])]
  // fase 16b correzioni (P4): l'ESITO si valida PRIMA di modificare —
  // membri finali = (attuali + aggiunte − rimozioni), 1 ≤ n ≤ 6. Vale per
  // TUTTE le squadre (anche create dall'utente, dove la regola «il creatore
  // non si toglie» non protegge nessuno): al rifiuto non si applica NIENTE,
  // nemmeno nome e descrizione.
  const currentMembers = groupsMod.groupMemberIds(groupId)
  const finalMembers = new Set([...currentMembers, ...add].filter((id) => !remove.includes(id)))
  if (currentMembers.length > MAX_GROUP_MEMBERS && finalMembers.size > MAX_GROUP_MEMBERS && add.some(id => !currentMembers.includes(id))) {
    return { output: 'Only the user can add members to a team larger than six. Nothing was changed.', meta: { error: true } }
  }
  if (finalMembers.size < 1 || finalMembers.size > Math.max(currentMembers.length, MAX_GROUP_MEMBERS)) {
    return { output: `A group needs between 1 and ${MAX_GROUP_MEMBERS} bots: nothing was changed.`, meta: {} }
  }
  const agents = dbMod.listAgents()
  if (remove.some(id => add.includes(id) || !currentMembers.includes(id) || !agents.some(a => a.id === id))) {
    return { output: 'Remove only active, existing members not being added. Nothing was changed.', meta: { error: true } }
  }
  if (add.length) {
    // fase 12 (punto 1): un id di figlio non è un bot — messaggio esplicito
    for (const id of add) {
      const refusal = dbMod.subagentRefusal(id)
      if (refusal) return { output: `Member not added: ${refusal}.`, meta: { error: true } }
      // X1 (fase sicurezza-beta16): un bot RIMOSSO non entra in un team
      const removedRefusal = removedAgentRefusalOf(dbMod.getAgent(id))
      if (removedRefusal) return { output: `Member not added: ${removedRefusal}`, meta: { error: true } }
    }
    const missing = add.filter((id) => !agents.some((a) => a.id === id))
    if (missing.length) {
      return { output: `Members not added: non-existent ids (${missing.join(', ')}). Nothing was changed.`, meta: { error: true } }
    }
  }
  if (remove.includes(group.created_by)) {
    return { output: 'The group creator cannot be removed with tools: if needed, talk to the user.', meta: { error: true } }
  }
  // fase 16b (S1.1): il coordinatore non si TOGLIE, si CAMBIA — senza un
  // nome nuovo il rifiuto spiega la regola; se il coordinatore è uscito
  // dai membri, il primo rimasto prende il posto (riga di sistema nel gruppo)
  const coordinatorLeft = group.coordinator_id !== null && remove.includes(group.coordinator_id)
  if (input.coordinatorId === null && !coordinatorLeft) {
    return {
      output: 'A group always has a coordinator: pass the new coordinatorId (a member). To replace the current one just set coordinatorId; if the coordinator leaves the group, the first remaining member takes over.',
      meta: { error: true }
    }
  }
  // Resolve the intended coordinator against the final active roster before
  // changing even the group name. An ambiguous display name is not an ID.
  const active = agents.filter(a => finalMembers.has(a.id))
  let coord: string | undefined
  if (input.coordinatorId != null) {
    const requested = String(input.coordinatorId)
    const matches = active.filter(a => a.name === requested)
    coord = active.find(a => a.id === requested)?.id ?? (matches.length === 1 ? matches[0]?.id : undefined)
    if (!coord) {
      const roster = active.map(a => `${a.id} (${a.name})`).join(', ')
      return { output: `The coordinator must be a member of the group (pass an active id or a unique exact name). Members: ${roster}.`, meta: { error: true } }
    }
    if (coord === group.coordinator_id && coord === agentId) {
      return { output: 'You already coordinate this team: pass a different coordinatorId (a member) if you want to hand it over.', meta: { error: true } }
    }
  } else if (coordinatorLeft) {
    const ids = new Set(active.map(a => a.id))
    coord = ids.has(group.created_by) ? group.created_by : [...finalMembers].find(id => ids.has(id))
    if (!coord) return { output: 'No active coordinator available. Nothing was changed.', meta: { error: true } }
  }
  if (input.name !== undefined || input.description !== undefined) {
    groupsMod.updateGroup(groupId, {
      ...(input.name !== undefined && String(input.name).trim() ? { name: String(input.name).trim() } : {}),
      ...(input.description !== undefined && String(input.description).trim() ? { description: String(input.description).trim() } : {})
    })
  }
  for (const id of add) groupsMod.addGroupMember(groupId, id)
  for (const id of remove) {
    groupsMod.removeGroupMember(groupId, id)
  }
  let coordinatorNote = ''
  const noteCoordinator = (): void => {
    const g2 = groupsMod.getGroup(groupId)
    const coordId = g2?.coordinator_id ?? null
    if (!g2 || !coordId) return
    const coordName = dbMod.getAgent(coordId)?.name ?? coordId
    groupsMod.addGroupMessage({
      groupId, authorKind: 'system', authorId: null, authorName: 'sistema',
      text: coordinatorNowText(coordName)
    })
    coordinatorNote = ` ${coordName} now coordinates the team.`
  }
  if (coord && coord !== group.coordinator_id) {
    groupsMod.updateGroup(groupId, { coordinator_id: coord })
    noteCoordinator()
  } else if (groupsMod.ensureGroupCoordinator(groupId).changed) noteCoordinator()
  return { output: `Group "${groupsMod.getGroup(groupId)?.name ?? group.name}" updated.${coordinatorNote}`, meta: { groupChanged: groupId } }
}
