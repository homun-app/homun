import type { RoutineInfo } from './types/routines'

export type RoleRoutine = { title: string; prompt: string; schedule: string }
export type PortableRole = {
  format: 'homun-role'
  version: 1
  name: string
  instructions: string
  routine?: RoleRoutine
}

/** What looks like a key or a password. Nothing that matches leaves with a role, a copy or its files. */
export const SECRET_TEXT = /-----BEGIN [\w ]*PRIVATE KEY-----|\b(?:sk-|ghp_|github_pat_|xox[baprs]-)[\w-]{12,}|\bBearer\s+\S{8,}|\b(?:password|api[_ -]?key|token|secret)\s*[:=]\s*\S+|:\/\/[^/\s]+:[^/\s]+@/i
export const ROLE_BYTES = 128 * 1024

export function fields(value: unknown, keys: string[]): asserts value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
    Object.keys(value).some(k => !keys.includes(k))) throw Error('Invalid role fields')
}

// Free text still needs human review. Reject common embedded credentials and hidden overrides.
export function text(value: unknown, limit: number, single = false): string {
  if (typeof value !== 'string' || !value.trim() || value.length > limit ||
    /[\p{Bidi_Control}\u200b\ufeff]/u.test(value) ||
    /\p{Cc}/u.test(single ? value : value.replace(/[\t\n\r]/g, '')) ||
    SECRET_TEXT.test(value)) {
    throw Error('Invalid role text')
  }
  return value.trim()
}

export function parseRole(raw: string): PortableRole {
  if (typeof raw !== 'string' || new TextEncoder().encode(raw).length > ROLE_BYTES) throw Error('Invalid role file')
  const data: unknown = JSON.parse(raw)
  fields(data, ['format', 'version', 'name', 'instructions', 'routine'])
  if (data.format !== 'homun-role' || data.version !== 1) throw Error('Unsupported role')
  const role: PortableRole = {
    format: 'homun-role', version: 1, name: text(data.name, 80, true), instructions: text(data.instructions, 16000)
  }
  if ('routine' in data) {
    const r = data.routine
    fields(r, ['title', 'prompt', 'schedule'])
    const schedule = text(r.schedule, 120, true).replace(/ +/g, ' ')
    if (schedule.split(' ').length !== 5 || !/^[a-z0-9*/ ,\-]+$/i.test(schedule)) throw Error('Invalid schedule')
    role.routine = { title: text(r.title, 80, true), prompt: text(r.prompt, 4000), schedule }
  }
  return role
}

// Export only schedules we can express without losing timing or recovery semantics.
export function roleRoutine(r: RoutineInfo): RoleRoutine | null {
  const t = r.trigger
  let schedule = r.schedule
  if (t) {
    if (t.type !== 'schedule' || t.secondCron || t.recoverWhenBusy !== undefined) return null
    if (t.kind === 'cron') schedule = t.cron
    else {
      if (t.mode !== 'at') return null
      const [hour, minute] = (t.at ?? '00:00').split(':').map(Number)
      const dow = t.every === 'weekday' ? '1-5' : t.every === 'week' ? t.weekday : '*'
      const dom = t.every === 'month' ? t.monthDay : '*'
      if (dow == null || dom == null) return null
      schedule = [minute, t.every === 'hour' ? '*' : hour, dom, '*', dow].join(' ')
    }
  }
  if (schedule.trim().split(/\s+/).length !== 5) return null
  return { title: r.title, prompt: r.prompt, schedule }
}

export type PersonalBot = Omit<PortableRole, 'routine' | 'format'> & {
  format: 'homun-personal'
  routines: RoleRoutine[]
  notes: string[]
}

export function parsePersonal(raw: string): PersonalBot {
  const size = (s: string) => new TextEncoder().encode(s).length
  if (typeof raw !== 'string' || size(raw) > ROLE_BYTES) throw Error('Invalid personal file')
  const { data, bytes } = measurePersonal(JSON.parse(raw))
  if (bytes > ROLE_BYTES) throw Error('File too large')
  return data
}

// Use the same normalized fields and UTF-8 indentation as the native save dialog.
export function measurePersonal(d: unknown): { data: PersonalBot; bytes: number } {
  fields(d, ['format', 'version', 'name', 'instructions', 'routines', 'notes'])
  if (d.format !== 'homun-personal' || d.version !== 1 ||
      !Array.isArray(d.routines) || d.routines.length > 20 ||
      !Array.isArray(d.notes) || d.notes.length > 50) throw Error('Unsupported personal file')
  const notes = d.notes.map(n => text(n, 4000))
  if (new Set(notes).size !== notes.length) throw Error('Duplicate notes')
  const name = text(d.name, 80, true)
  const instructions = d.instructions === '' ? '' : text(d.instructions, 16000)
  const routines = d.routines.map(routine => parseRole(JSON.stringify({
    format: 'homun-role', version: 1, name, instructions: '-', routine
  })).routine!)
  const data: PersonalBot = { format: 'homun-personal', version: 1, name, instructions, routines, notes }
  return { data, bytes: new TextEncoder().encode(JSON.stringify(data, null, 2)).length }
}
