import { expect, it } from 'vitest'
import { reachedUser } from '../group-turns'

it('counts only what the user received or still has to answer, never a permission already decided', () => {
  const at = (id: number, kind: string, status?: string) => ({ id, kind, meta: status ? { status } : null })
  expect(reachedUser([at(5, 'approval', 'approved')], 1)).toBe(false)
  expect(reachedUser([at(5, 'approval', 'denied')], 1)).toBe(false)
  expect(reachedUser([at(5, 'approval', 'pending')], 1)).toBe(true)
  expect(reachedUser([at(5, 'send-message')], 1)).toBe(true)
  expect(reachedUser([at(1, 'send-message')], 1)).toBe(false)
})
