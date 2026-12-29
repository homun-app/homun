import { JS_PAGE_HINT, JS_PAGE_NO_BROWSER } from './web-guard'

/** What Homun adds after a page that web_fetch could not read: our words, so they stay out of the block of page data. */
export async function unreadPageNote(): Promise<string> {
  const { browserAvailable, browserUnavailable } = await import('./browser')
  return browserAvailable() ? JS_PAGE_HINT : `${JS_PAGE_NO_BROWSER} ${browserUnavailable()}`
}
