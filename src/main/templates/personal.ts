import { createHash, randomUUID } from 'node:crypto'
import { parsePersonal } from '../../shared/portable-role'
import { parseCron } from '../../daemon/cron'
import { deliveryTransaction } from '../store/delivery'
import { createAgent, createRoutine, db, getSetting, listRoutines, setSetting } from '../store/db'
import { botCellByUser, botCellName, dropCellAndEvict } from '../memory/engine'
import { markEmbedDirtyFor } from '../memory/embed-dirty'

export function checkedPersonal(raw: string) {
  const value = parsePersonal(raw)
  if (value.routines.some(r => !parseCron(r.schedule))) throw Error('Invalid schedule')
  return value
}

// Stage private notes under a fresh, unreachable ID. A single daemon owns the
// profile. Publish the bot and retire the staging record in the same commit.
const pending = () => {
  const store = db()
  store.exec('CREATE TABLE IF NOT EXISTS personal_import_pending (id TEXT PRIMARY KEY)')
  return store
}
export function stage(id: string) {
  if (pending().prepare('INSERT INTO personal_import_pending VALUES (?)').run(id).changes !== 1) throw Error('Staging failed')
}
export function retire(id: string) {
  if (pending().prepare('DELETE FROM personal_import_pending WHERE id=?').run(id).changes !== 1) {
    throw Error('Pending import not retired')
  }
}
export async function cleanup() {
  for (const row of pending().prepare('SELECT id FROM personal_import_pending').all()) {
    const id = String(row.id)
    if (!/^agent_[0-9a-f]{32}$/.test(id) || db().prepare('SELECT id FROM agents WHERE id=?').get(id)) {
      throw Error('Invalid pending import')
    }
    await dropCellAndEvict(botCellName(id), 'interrupted personal import')
    retire(id)
  }
}

async function install(raw: string) {
  const value = checkedPersonal(raw)
  const key = createHash('sha256').update(JSON.stringify(value)).digest('hex')
  const store = db()
  await cleanup()
  const prior = store.prepare('SELECT id, archived_at, deleted_at FROM agents WHERE role_key=?').get(key)
  if (prior) return { id: String(prior.id), status: prior.archived_at != null || prior.deleted_at != null ? 'removed' : 'existing' }
  const id = 'agent_' + randomUUID().replaceAll('-', '')
  try {
    if (value.notes.length) {
      stage(id)
      const cell = await botCellByUser(id)
      for (const body of value.notes) {
        const note = await cell.put({ body, tags: ['log'], source: 'homun:personal-import',
          confidence: 'stated', extensions: { 'x-homun': { tier: 'log', scope: 'agent' } } })
        if (note.status !== 'active' || note.body !== body) throw Error('Note not saved')
      }
    }
    deliveryTransaction(store, () => {
      createAgent(value.name, value.instructions, { id })
      setSetting('approvals.bot.' + id, 'ask')
      if (store.prepare('UPDATE agents SET role_key=? WHERE id=?').run(key, id).changes !== 1) throw Error('Missing role')
      if (getSetting<string | null>('approvals.bot.' + id, null) !== 'ask') throw Error('Missing approval policy')
      for (const r of value.routines) createRoutine(id, r.title, r.prompt, r.schedule, {
        enabled: 0, provenance: 'template', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone
      })
      const saved = listRoutines(id)
      if (saved.length !== value.routines.length || saved.some((r, i) => {
        const expected = value.routines[i]
        return r.enabled !== 0 || r.title !== expected.title || r.prompt !== expected.prompt || r.schedule !== expected.schedule
      })) throw Error('Incomplete routines')
      if (value.notes.length) {
        markEmbedDirtyFor(store, id)
        retire(id)
      }
    })
    return { id, status: 'created' }
  } catch {
    await cleanup()
    throw Error('Personal import failed')
  }
}

let tail = Promise.resolve()
/** One import at a time: they share the staging table. */
export function serial<T>(run: () => Promise<T>): Promise<T> {
  const result = tail.then(run)
  tail = result.then(() => undefined, () => undefined)
  return result
}
export const importPersonal = (raw: string) => serial(() => install(raw))
