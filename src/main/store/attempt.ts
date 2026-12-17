import { AsyncLocalStorage } from 'node:async_hooks'

const attempt = new AsyncLocalStorage<() => boolean>()
export const withAttempt = <T>(current: () => boolean, run: () => T) => attempt.run(current, run)

export function assertAttempt(): void {
  if (attempt.getStore()?.() === false) throw Error('Job lease lost')
}
