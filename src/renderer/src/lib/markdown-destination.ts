// No lookup or remote metadata. The title and label come from the author.
export function markdownDestination(href?: string): { origin: string; href: string } | null {
  if (!href || !/^https?:\/\/[^/\\?#\s]/i.test(href) || /[\x00-\x1f\x7f\\]/.test(href)) return null
  try {
    const url = new URL(href)
    if (url.username || url.password) return null
    return { origin: url.origin, href: url.href }
  } catch {
    return null
  }
}
