import { expect, it } from 'vitest'
import type { TaskInfo } from '../../../../shared/types'
import { recentTasks, taskTitle } from '../task-list'

function row(id: number, status: TaskInfo['status'], agentId = 'a'): TaskInfo {
  return { id, status, agentId, title: 'Report', createdAt: id, updatedAt: id, summary: null }
}

it('keeps waiting work above newer completed tasks without reordering the store', () => {
  const tasks = [row(3, 'working'), row(1, 'needs_input'), row(2, 'needs_input', 'b'),
    ...[4, 5, 6, 7, 8].map(i => row(i, 'done'))]
  expect(recentTasks(tasks, 'a').map(t => t.id)).toEqual([1, 3, 8, 7, 6])
  expect(recentTasks(tasks, 'a', time => time >= 8).map(t => t.id)).toEqual([1, 3, 8])
  expect(tasks[0].id).toBe(3)
})

it('breaks equal update times by id and disambiguates only within the same bot', () => {
  const a = { ...row(1, 'working'), updatedAt: 2 }
  const b = row(2, 'working')
  expect(recentTasks([a, b], 'a')).toEqual([b, a])
  expect(taskTitle(a, [a, b])).toBe('#1 · Report')
  expect(taskTitle(a, [a, row(3, 'working', 'b')])).toBe('Report')
})
