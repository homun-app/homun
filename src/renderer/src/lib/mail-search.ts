// The search of a routine that starts when mail arrives, inside the arguments of the tool that reads the mail.

/**
 * The arguments with this search in them, under the name the tool gives it. An empty search is taken
 * away. Null when there is a search but nobody knows its name: dropping it in silence would start the
 * routine for every message.
 */
export function withMailSearch(args: Record<string, unknown>, search: string, argName: string | null): Record<string, unknown> | null {
  const text = search.trim()
  if (!argName) return text ? null : args
  const { [argName]: _before, ...rest } = args
  return text ? { ...rest, [argName]: text } : rest
}
