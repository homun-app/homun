// Fixed vocabulary shared by the isolated preload and main. Only enforced
// violations are in scope. Never forward a browser report or arbitrary text.
const directives = new Set([
  'default-src', 'script-src', 'script-src-elem', 'script-src-attr',
  'style-src', 'style-src-elem', 'style-src-attr', 'img-src', 'font-src',
  'connect-src', 'worker-src', 'object-src', 'base-uri', 'frame-src',
  'media-src', 'manifest-src', 'other'
])

export function firstCspBlock() {
  const seen = new Set<string>()
  return (value: unknown): value is string => {
    if (typeof value !== 'string' || !directives.has(value) || seen.has(value)) return false
    seen.add(value)
    return true
  }
}

export function cspCategory(value: string): string {
  return directives.has(value) ? value : 'other'
}
