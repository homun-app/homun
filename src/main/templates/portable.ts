import { createHash } from 'node:crypto'
import { parseRole } from '../../shared/portable-role'
import { parseCron } from '../../daemon/cron'
import { deliveryTransaction } from '../store/delivery'
import { createAgent, createRoutine, db, setSetting } from '../store/db'

export function checkedRole(raw: string) {
  const role = parseRole(raw)
  if (role.routine && !parseCron(role.routine.schedule)) throw Error('Invalid schedule')
  return role
}

export function importRole(raw: string) {
  const role = checkedRole(raw)
  const key = createHash('sha256').update(JSON.stringify(role)).digest('hex')
  return deliveryTransaction(db(), () => {
    const prior = db().prepare('SELECT id, archived_at, deleted_at FROM agents WHERE role_key=?').get(key)
    if (prior) return { id: String(prior.id), status: prior.archived_at != null || prior.deleted_at != null ? 'removed' : 'existing' }
    const agent = createAgent(role.name, role.instructions)
    setSetting('approvals.bot.' + agent.id, 'ask')
    db().prepare('UPDATE agents SET role_key=? WHERE id=?').run(key, agent.id)
    const r = role.routine
    if (r) createRoutine(agent.id, r.title, r.prompt, r.schedule, {
      enabled: 0, provenance: 'template', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone
    })
    return { id: agent.id, status: 'created' }
  })
}
