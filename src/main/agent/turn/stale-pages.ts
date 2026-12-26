import { keepEnds } from '../../../shared/keep-ends'
import type { ChatMessage } from '../llm'

/** What the model reads in place of a page it saw earlier in the turn. */
export const STALE_PAGE_NOTE = '[Earlier view of a page, removed to save room. Its refs no longer work: use the latest page, or open it again.]'

const LATEST_KEPT = 3
/** What stays of an older result, start and end. */
const OLD_RESULT_CHARS = 1_024
/** Once over the budget go well below it: the provider's cache breaks one time, not at every step. */
const TARGET = 0.6
/** Page trees are dense: about three characters for each token. */
const CHARS_PER_TOKEN = 3
/** The opening tag written by formatWebBrowserEvidence, with at most a short line of ours before it. */
const PAGE = /^[^<]{0,400}<pagina_web url="([^"]*)" via="browser">/

/** The same page whatever its parameters: a route kept in the hash counts, its query does not. */
const place = (url: string): string => {
  const [path = '', hash = ''] = url.split('#')
  return path.split('?')[0] + '#' + hash.split('?')[0]
}

/**
 * A long turn sends everything it read again at each step, until the model has no room to answer.
 * Over the budget, older views of a page seen again go first, then the oldest pages, then the
 * middle of other old results. The last three of each always stay, and so does all that people
 * and the bot wrote. Under the budget nothing changes, so the provider's prompt cache holds.
 * Returns the texts shortened: figures already read stay valid for the checks on the answer.
 */
export function makeRoom(messages: ChatMessage[], budgetTokens: number): string[] {
  let size = messages.reduce((n, m) => n + (typeof m.content === 'string' ? m.content.length : 0), 0) / CHARS_PER_TOKEN
  if (size <= budgetTokens) return []
  const pages = messages.flatMap((m, index) => {
    const url = m.role === 'tool' && typeof m.content === 'string' ? PAGE.exec(m.content)?.[1] : undefined
    return url === undefined ? [] : [{ index, place: place(url) }]
  })
  const old = pages.slice(0, -LATEST_KEPT)
  const seenAgain = old.filter((p, i) => pages.slice(i + 1).some(q => q.place === p.place))
  const removed: string[] = []
  const replace = (index: number, content: string): void => {
    const m = messages[index]!
    const text = String(m.content)
    if (content.length >= text.length) return
    removed.push(text)
    size -= (text.length - content.length) / CHARS_PER_TOKEN
    messages[index] = { ...m, content } as ChatMessage
  }
  const target = budgetTokens * TARGET
  for (const p of seenAgain) replace(p.index, STALE_PAGE_NOTE)
  for (const p of old) if (size > target) replace(p.index, STALE_PAGE_NOTE)
  const results = messages.flatMap((m, index) => m.role === 'tool' && typeof m.content === 'string' ? [index] : [])
  for (const index of results.slice(0, -LATEST_KEPT)) {
    if (size > target && !pages.some(p => p.index === index)) replace(index, keepEnds(String(messages[index]!.content), OLD_RESULT_CHARS))
  }
  return removed
}
