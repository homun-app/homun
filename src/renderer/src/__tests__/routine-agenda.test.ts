import { describe, expect, it } from 'vitest'
import type { RoutineInfo } from '../../../shared/types'
import { agenda, dayStart } from '../lib/routine-agenda'

const now = new Date(2026, 11, 23, 8).getTime()
const today = dayStart(now)
const hour = 3600000
const nine = today + 9 * hour
const base: RoutineInfo = {
  id: 1, title: 'Ordini', agent_id: 'a', prompt: '', schedule: '0 9 * * *',
  enabled: 1, last_run: null, created_at: now, next_run: nine
}

describe('Routine agenda', () => {
  it('orders across agents, with unscheduled and paused entries at the end', () => {
    const paused = { ...base, enabled: 0, id: 2 }
    const other = { ...base, agent_id: 'b', next_run: nine + hour, id: 3 }
    const event = { ...base, id: 4, next_run: null }
    const all = [paused, event, other, base]
    expect(agenda(all, now, null).map(o => [o.routine.id, o.at])).toEqual([[1,nine],[3,nine+hour],[4,null],[2,null]])
    expect(agenda([event, paused], now, today)).toEqual([])
  })
  it('uses the second time, deduplicates simultaneous runs and excludes midnight of the next day', () => {
    const twice: RoutineInfo = { ...base, trigger: { type:'schedule', kind:'cron', cron:base.schedule, secondCron:'0 18 * * *' } }
    expect(agenda([twice],now,today).map(o => o.at)).toEqual([nine,nine+9*hour])
    expect(agenda([twice],now,dayStart(now,1)).map(o => o.at)).toEqual([nine+24*hour,nine+33*hour])
    expect(agenda([{ ...twice, trigger:{ type:'schedule',kind:'cron',cron:base.schedule,secondCron:base.schedule } }], now,today)).toHaveLength(1)
    expect(agenda([{...base,next_run:dayStart(now,1)}], now,today)).toEqual([])
  })
  it('only shows a known poll, never a speculative trigger', () => {
    const poll: RoutineInfo = { ...base, trigger: {type:'connector_poll',connectorId:'demo',tool:'read',args:{},intervalMin:5,idField:'id'} }
    expect(agenda([poll],now,today)).toHaveLength(1)
    expect(agenda([poll],now,dayStart(now,1))).toEqual([])
  })
  it('bounds dense calendars and signals additional runs', () => {
    const rows = agenda([{...base,schedule:'* * * * *'}],now,today)
    expect(rows).toHaveLength(12)
    expect(rows.at(-1)?.more).toBe(true)
  })
  it('projects in the owner timezone then groups by the viewer’s local date', () => {
    const next = Date.UTC(2026, 11, 23, 14)
    const zoned = { ...base, timezone: 'America/New_York', next_run: next }
    const tomorrow = Date.UTC(2026, 11, 24, 14)
    const rows = agenda([zoned],next - hour,dayStart(tomorrow))
    expect(rows.map(o => o.at)).toEqual([tomorrow])
  })
  it('keeps the entire hourly schedule on a normal day', () => {
    const rows = agenda([{ ...base, schedule:'0 * * * *' }], now, dayStart(now,1))
    expect(rows).toHaveLength(24)
    expect(rows.at(-1)?.more).toBeUndefined()
  })
  it('uses local calendar midnights including changes of UTC offset', () => {
    for (const month of [2, 9]) {
      const first = new Date(2026, month, 22)
      for (let i=0; i<10; i++) expect(dayStart(+first,i)).toBe(+new Date(2026,month,22+i))
    }
  })
})
