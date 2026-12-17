import { AsyncLocalStorage } from 'node:async_hooks'

// Each tool inherits only its own turn's cancellation, including nested
// browser probes. Screen viewers outside the turn are not subscribers.
export const toolSignal = new AsyncLocalStorage<AbortSignal>()

// Use for reads, or operations with an explicit cancellation handler.
// The underlying promise stays observed even if cancellation wins.
export function interruptible<T>(start:()=>Promise<T>, cancel?:()=>void):Promise<T> {
  const signal=toolSignal.getStore()
  if (!signal) return start()
  if (signal.aborted) return Promise.reject(signal.reason)
  return new Promise<T>((resolve,reject)=>{
    const stop=()=> {
      reject(signal.reason)
      cancel?.()
    }
    signal.addEventListener('abort',stop,{once:true})
    const clear=()=>signal.removeEventListener('abort',stop)
    try {
      start().then(value=>{clear(); resolve(value)},err=>{clear(); reject(err)})
    } catch (e) { clear(); reject(e) }
  })
}
