// Le RPC dei team (gruppi): elenco, messaggi, creazione, membri, approvazioni.
import { teamColorOf, teamIconOf } from '../../shared/team-look'
import { teamWork } from '../../shared/work-cost'
import { missionCommand, teamMissions } from '../../main/store/missions'
import type { MissionCommand } from '../../shared/types/groups'
import { keepCoordinator, retireAgent } from './support'
import { deliveryTransaction } from '../../main/store/delivery'
import * as store from '../../main/store/db'
import { db } from '../../main/store/db'
import { MANUAL_TEAM_LIMIT, GROUP_RECIPIENT_LIMIT, parseMentions, tooManyRecipients } from '../../main/agent/group-turns'
import { noteHumanText } from '../../main/agent/user-language'
// fase 17c (C2/C3): testi del catalogo UI — errori RPC nella lingua
// dell'interfaccia, meta.ui sui messaggi [sistema] (il testo per il modello
// resta inglese) e sulle notice
import { interrupt } from '../../main/agent/loop'
import { uiError } from '../../main/ui-language'
import { UI } from '../../shared/ui-messages'
import type { ApiContext } from './context'

export function groupsMethods(ctx: ApiContext): Record<string, (params: unknown[]) => unknown> {
  const { emit, worker } = ctx
  return {
    // ---- fase 10: gruppi di bot (sidebar "Gruppi", vista gruppo) ----
    'groups:list': async () => {
      const { listGroups, groupWithMembers } = await import('../../main/store/groups')
      return listGroups().map(groupWithMembers)
    },
    'groups:document': async ([group, name, data, citation, excerpt, root, version]) => {
      const { inspectMissionDocument } = await import('../../main/store/mission-document')
      return inspectMissionDocument(Number(group), name as string, data as string, citation as string, excerpt as string, Number(root), Number(version))
    },
    'groups:mission': ([groupId, command]) => {
      const root = missionCommand(Number(groupId), command as MissionCommand)
      emit({ type: 'groups' })
      worker.poke()
      return root
    },
    'groups:chat-files': async () => (await import('../../main/store/group-attachments')).chatFiles(),
    'groups:attachment': async ([request]) => {
      const { transfer } = await import('../../main/store/group-attachments')
      return transfer(request as import('../../shared/attachments').Transfer)
    },
    'groups:messages': async ([groupId]) => {
      const { groupMessages } = await import('../../main/store/groups')
      const { packetMap } = await import('../../main/store/group-attachments')
      const packets = packetMap(Number(groupId))
      const missions = teamMissions(Number(groupId))
      return groupMessages(Number(groupId)).map((m) => ({
        ...(packets.has(m.id) ? {packet: packets.get(m.id)} : m.root_id && packets.has(m.root_id) ? {privateReply:true} : {}),
        ...(missions.has(m.id) ? { mission: missions.get(m.id) } : {}),
        id: m.id, groupId: m.group_id, authorKind: m.author_kind, authorId: m.author_id,
        authorName: m.author_name, text: m.text, replyTo: m.reply_to, createdAt: m.created_at,
        // fase 16b (S1.2): il riepilogo di chiusura del coordinatore
        summary: m.summary === 1,
        ...(m.direct ? { direct: m.direct } : {}),
        // A mission shows its own cost on its card.
        ...(m.author_kind === 'agent' && m.root_id && !missions.has(m.root_id) ? { work: teamWork(m.group_id, m.root_id) } : {})
      }))
    },
    'groups:send-user': async ([groupId, text, submission, to]) => {
      // l'utente scrive nel gruppo: messaggio depth 0 (apre la catena) e
      // pianificazione dei turni per i membri
      const groups = await import('../../main/store/groups')
      const g = groups.getGroup(Number(groupId))
      if (!g) throw uiError(UI.rpcGroupNotFound)
      const t = String(text ?? '').trim()
      if (!t) throw uiError(UI.rpcTextMissing)
      // who the user chose stays the only reader, also if it leads the team by now
      const beside = typeof to === 'string' ? to : undefined
      if (beside !== undefined) {
        const bot = store.getAgent(beside)
        if (submission != null || !bot || bot.archivedAt !== null || bot.deletedAt !== null ||
            !groups.isGroupMember(g.id, beside)) throw uiError(UI.rpcAgentNotFound)
      }
      if (submission != null) {
        const { sendAttachments } = await import('../../main/store/group-attachments')
        const id = sendAttachments(g.id,t,submission as import('../../shared/attachments').Submission)
        emit({type:'groups'})
        worker.poke()
        return {ok:true,id}
      }
      if (beside === undefined && groups.groupMemberIds(g.id).length > GROUP_RECIPIENT_LIMIT) {
        const members = groups.groupWithMembers(g).members.map(m => ({ id: m.agentId, name: m.name }))
        if (tooManyRecipients(members.length, g.coordinator_id, parseMentions(t, members))) throw uiError(UI.rpcGroupRecipients)
      }
      // fase 17b (A2): il post dell'utente nel gruppo è testo di una persona
      noteHumanText(t)
      const msg = groups.postGroupMessage({
        // fase 17c correzioni (D2): authorName inglese — il MODELLO lo legge
        // come "[user] user: …"; la UI non mostra il nome dell'utente (bolla a destra)
        groupId: g.id, authorKind: 'user', authorId: null, authorName: 'user', text: t, depth: 0,
        ...(beside !== undefined ? { to: beside } : {})
      })
      emit({ type: 'groups' })
      worker.poke()
      return { ok: true, id: msg.id }
    },

    /** Stops one bot in one team. Its own chat, its routines and its other teams go on. */
    'groups:stop-member': async ([groupId, agentId]) => {
      const groups = await import('../../main/store/groups')
      const gid = Number(groupId), id = String(agentId)
      if (!groups.isGroupMember(gid, id)) throw uiError(UI.rpcAgentNotFound)
      if (groups.stopMember(gid, id)) interrupt(id, true)
      emit({ type: 'groups' })
      worker.poke()
    },

    // ---- fase 16b (S1.3): squadre create e modificate dalla UI ----

    'groups:create': async ([name, memberIds, coordinatorId, description]) => {
      const groups = await import('../../main/store/groups')
      const n = String(name ?? '').trim()
      if (!n) throw uiError(UI.rpcGroupNameMissing)
      const members = [...new Set((Array.isArray(memberIds) ? memberIds : []).map((m) => String(m)))]
      const agents = store.listAgents()
      // fase 12 (punto 1): un id di figlio non è un bot
      for (const id of members) {
        const refusal = store.subagentRefusal(id)
        if (refusal) throw new Error(refusal)
      }
      const missing = members.filter((id) => !agents.some((a) => a.id === id))
      if (missing.length) throw uiError(UI.rpcGroupMemberUnknown, { ids: missing.join(', ') })
      const coord = String(coordinatorId ?? '')
      if (!coord) throw uiError(UI.rpcGroupCoordinatorRequired)
      if (!members.includes(coord)) throw uiError(UI.rpcGroupCoordinatorNotMember)
      if (members.length < 1 || members.length > MANUAL_TEAM_LIMIT) throw uiError(UI.rpcGroupMembersRange)
      // created_by 'user': la crea l'utente — niente card di approvazione
      const group = groups.createGroup(n, String(description ?? '').trim(), 'user', members, coord)
      emit({ type: 'groups' })
      return groups.groupWithMembers(group)
    },

    'groups:seen': async ([groupId, unread]) => {
      const { markGroupSeen } = await import('../../main/store/groups')
      if (markGroupSeen(Number(groupId), Number(unread))) emit({ type: 'groups' })
    },

    'groups:update': async ([groupId, patch]) => {
      const groups = await import('../../main/store/groups')
      const gid = Number(groupId)
      const g = groups.getGroup(gid)
      if (!g) throw uiError(UI.rpcGroupNotFound)
      const p = (patch ?? {}) as { name?: string; description?: string; addMemberIds?: string[]; removeMemberIds?: string[]; coordinatorId?: string; autonomy?: 'ask' | 'box' | 'box_review'; icon?: unknown; color?: unknown }
      const icon = teamIconOf(p.icon), color = teamColorOf(p.color)
      if ((p.icon != null && !icon) || (p.color != null && !color)) throw uiError(UI.rpcTeamLookInvalid)
      const add = [...new Set(Array.isArray(p.addMemberIds) ? p.addMemberIds.map((m) => String(m)) : [])]
      const remove = [...new Set(Array.isArray(p.removeMemberIds) ? p.removeMemberIds.map((m) => String(m)) : [])]
      // fase 16b correzioni (P4): l'ESITO si valida PRIMA di modificare —
      // membri finali = (attuali + aggiunte − rimozioni), 1 ≤ n ≤ 10: una
      // squadra non può restare senza bot né scavalcare il tetto. Rifiuto
      // senza toccare nulla (nome e descrizione compresi).
      const finalMembers = new Set([...groups.groupMemberIds(gid), ...add].filter((id) => !remove.includes(id)))
      if (finalMembers.size < 1 || finalMembers.size > MANUAL_TEAM_LIMIT) throw uiError(UI.rpcGroupMembersRange)
      // seconda regola: se la patch porta un coordinatorId, il nuovo
      // coordinatore deve stare fra i membri FINALI
      if (p.coordinatorId !== undefined) {
        const coord = String(p.coordinatorId ?? '')
        if (!coord || !finalMembers.has(coord)) throw uiError(UI.rpcGroupCoordinatorNotMember)
        // an archived bot cannot lead
        if (coord !== groups.getGroup(gid)?.coordinator_id && !store.listAgents().some((a) => a.id === coord)) throw uiError(UI.rpcGroupCoordinatorNotMember)
      }
      if (p.name !== undefined && String(p.name).trim()) groups.updateGroup(gid, { name: String(p.name).trim() })
      if (p.description !== undefined) groups.updateGroup(gid, { description: String(p.description ?? '').trim() })
      // Q1 (fase squadra): l'autonomia della squadra (updateGroup normalizza)
      if (p.autonomy !== undefined) groups.updateGroup(gid, { autonomy: p.autonomy })
      if (p.icon !== undefined) groups.updateGroup(gid, { icon })
      if (p.color !== undefined) groups.updateGroup(gid, { color })
      const agents = store.listAgents()
      for (const id of add) {
        const refusal = store.subagentRefusal(id)
        if (refusal) throw new Error(refusal)
      }
      const missing = add.filter((id) => !agents.some((a) => a.id === id))
      if (missing.length) throw uiError(UI.rpcGroupMemberUnknown, { ids: missing.join(', ') })
      for (const id of add) groups.addGroupMember(gid, id)
      let coordinatorChanged = false
      for (const id of remove) {
        // S1.1: se il coordinatore lascia, il primo membro rimasto prende il
        // posto (removeGroupMember elegge da sé) e la riga di sistema lo dice
        const r = groups.removeGroupMember(gid, id)
        if (r.coordinatorChanged) coordinatorChanged = true
      }
      // chi entra può trovare la squadra in mano a un bot archiviato
      if (groups.ensureGroupCoordinator(gid).changed) coordinatorChanged = true
      if (p.coordinatorId !== undefined) {
        const coord = String(p.coordinatorId ?? '')
        if (!coord || !groups.isGroupMember(gid, coord)) throw uiError(UI.rpcGroupCoordinatorNotMember)
        if (coord !== groups.getGroup(gid)?.coordinator_id) {
          groups.updateGroup(gid, { coordinator_id: coord })
          coordinatorChanged = true
        }
      }
      const updated = groups.getGroup(gid)
      if (!updated) throw uiError(UI.rpcGroupNotFound)
      if (coordinatorChanged && updated.coordinator_id) {
        const name = store.getAgent(updated.coordinator_id)?.name ?? updated.coordinator_id
        const { coordinatorNowText } = await import('../../main/agent/group-turns')
        groups.addGroupMessage({
          groupId: gid, authorKind: 'system', authorId: null, authorName: 'sistema',
          text: coordinatorNowText(name)
        })
      }
      emit({ type: 'groups' })
      return groups.groupWithMembers(updated)
    },

    // Q2 (fase squadra): la coda delle approvazioni della squadra — le card
    // pendenti di tutti i membri e dei loro sottoagenti
    'groups:pending-approvals': async ([groupId]) => {
      const groups = await import('../../main/store/groups')
      const gid = Number(groupId)
      // Q2: la coda completa della tavola 2 — pendenti, «Fatto da soli» e
      // «Lasciato passare dal revisore»
      return {
        pending: groups.pendingApprovalsForGroup(gid),
        activity: groups.squadActivityForGroup(gid),
        reviewerPassed: groups.reviewerPassedForGroup(gid)
      }
    },

    // Q5 (fase squadra): la vista del team per il pannello destro — stati,
    // contatori, ruoli e «Prodotto dalla squadra»
    'groups:overview': async ([groupId]) => {
      const groups = await import('../../main/store/groups')
      return groups.squadOverviewForGroup(Number(groupId))
    },
    /** What one member did for this team, step by step: read from its history, at no cost. */
    'groups:member-work': async ([groupId, agentId]) =>
      (await import('../../main/store/member-work')).memberWork(Number(groupId), String(agentId)),

    // Q4 (fase squadra): le card di approvazione nate nei turni della squadra,
    // da fondere nella timeline nel punto in cui sono nate
    'groups:approval-cards': async ([groupId]) => {
      const groups = await import('../../main/store/groups')
      return groups.squadApprovalCardsForGroup(Number(groupId))
    },

    // K2 (fase team-bot): eliminazione MORBIA del team — i job in coda si
    // chiudono, il flag deleted_at lo toglie dalla barra e da ogni percorso
    // del daemon (niente risvegli, niente deleghe); timeline e impostazioni
    // restano per 30 giorni, poi purgeRemoved chiama deleteGroup (quella
    // dura). I BOT RESTANO — con la casella anche (e solo) quelli CREATI
    // per questo team: createdBy di un membro del team.
    'groups:delete': async ([groupId, alsoDeleteMembers]) => {
      const groups = await import('../../main/store/groups')
      const gid = Number(groupId)
      if (!groups.getGroup(gid)) throw uiError(UI.rpcGroupNotFound)
      groups.cancelGroupJobs(db(), gid)
      groups.setGroupDeleted(gid, Date.now())
      if (alsoDeleteMembers === true) {
        const memberIds = groups.groupMemberIds(gid)
        const memberSet = new Set(memberIds)
        for (const mid of memberIds) {
          const a = store.getAgent(mid)
          if (a && !a.parentId && a.createdBy && memberSet.has(a.createdBy)) {
            retireAgent(mid, 'delete', emit)
          }
        }
        emit({ type: 'agents' })
      }
      emit({ type: 'groups' })
      return { ok: true }
    },
    // K2: il team archiviato non sveglia i membri e non riceve deleghe
    // (groupsOfMember e scheduleTurnsForMessage lo saltano); il Ripristina
    // lo riporta com'era
    'groups:archive': async ([groupId]) => {
      const groups = await import('../../main/store/groups')
      const gid = Number(groupId)
      if (!groups.getGroup(gid)) throw uiError(UI.rpcGroupNotFound)
      groups.cancelGroupJobs(db(), gid)
      groups.setGroupArchived(gid, Date.now())
      emit({ type: 'groups' })
      return { ok: true }
    },
    'groups:unarchive': async ([groupId]) => {
      const groups = await import('../../main/store/groups')
      const gid = Number(groupId)
      if (!groups.getGroup(gid)) throw uiError(UI.rpcGroupNotFound)
      deliveryTransaction(db(), () => { groups.setGroupArchived(gid, null); keepCoordinator(gid) })
      emit({ type: 'groups' })
      return { ok: true }
    },
    'groups:restore': async ([groupId]) => {
      const groups = await import('../../main/store/groups')
      const gid = Number(groupId)
      if (!groups.getGroup(gid)) throw uiError(UI.rpcGroupNotFound)
      deliveryTransaction(db(), () => { groups.setGroupDeleted(gid, null); keepCoordinator(gid) })
      emit({ type: 'groups' })
      return { ok: true }
    }
  }
}
