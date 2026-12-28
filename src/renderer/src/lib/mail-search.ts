// The search of a routine that starts when mail arrives, inside the arguments of the tool that reads the mail.

/**
 * The arguments with this search in them, under the name the tool gives it. An empty search is taken
 * away. Null when there is a search but nobody knows its name: dropping it in silence would start the
 * routine for every message. `savedAs` is the name it had when the routine was saved: with another tool the
 * old search goes away, or it would stay among the arguments with nobody reading it.
 */
export function withMailSearch(args: Record<string, unknown>, search: string, argName: string | null, savedAs: string | null = null): Record<string, unknown> | null {
  const text = search.trim()
  if (!argName && text) return null
  const rest = { ...args }
  for (const name of [argName, savedAs]) if (name) delete rest[name]
  return argName && text ? { ...rest, [argName]: text } : rest
}
