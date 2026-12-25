// Fase 16 (U0): il tema si sceglie col setting 'ui.theme' (predefinito
// 'system'): classe 'dark' su <html>, aggiornata su matchMedia quando è
// 'system'. color-scheme la decide styles.css (:root/.dark).
export type UiTheme = 'system' | 'light' | 'dark'

/** Applica il tema alla pagina (classe dark su <html>). */
export function applyTheme(theme: UiTheme): void {
  if (typeof document === 'undefined') return
  const dark =
    theme === 'dark' ||
    (theme === 'system' &&
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.classList.toggle('dark', dark)
}

/** Riascolta i cambiamenti di sistema finché la funzione ritornata non si toglie. */
export function watchSystemTheme(onChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => undefined
  const mq = window.matchMedia('(prefers-color-scheme: dark)')
  const listener = (): void => onChange()
  mq.addEventListener('change', listener)
  return () => mq.removeEventListener('change', listener)
}

// The floating window has its own renderer and never runs the main store's init.
const channelName = 'homun-ui-theme'

export function publishTheme(theme: UiTheme): void {
  if (typeof window.BroadcastChannel !== 'function') return
  const channel = new window.BroadcastChannel(channelName)
  channel.postMessage(theme)
  channel.close()
}

export function followTheme(read: () => Promise<UiTheme>): () => void {
  let active = true
  let received = false
  let current: UiTheme = 'system'
  const refresh = () => applyTheme(current)
  const stop = watchSystemTheme(refresh)
  const channel = typeof window.BroadcastChannel === 'function' ? new window.BroadcastChannel(channelName) : null
  if (channel) {
    channel.onmessage = ({ data }) => {
      if (data !== 'light' && data !== 'dark' && data !== 'system') return
      received = true
      current = data
      refresh()
    }
  }
  void read().catch(() => 'system' as const).then(theme => {
    // A user choice made while the initial read was pending takes precedence.
    if (!active || received) return
    current = theme
    refresh()
  })
  return () => {
    active = false
    stop()
    channel?.close()
  }
}
