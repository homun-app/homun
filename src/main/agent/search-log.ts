import { startsSearch } from './search-intent'

/** A page without its query: the same form at another state is the same place. */
const place = (url: string): string => url.replace(/\?[^#]*/g, '')
const site = (url: string): string => {
  try { return new URL(url).hostname.replace(/^www\./, '') } catch { return '' }
}
const FACTS_KEPT = 700

/**
 * What the searches of a turn really asked. Two sites compared with different
 * travellers look alike in an answer, and a search never started was told as a
 * date not on sale yet. Code only records: the model writes the answer.
 */
export class SearchLog {
  private asked = new Map<string, string>()
  private open = new Map<string, string>()
  private told = true

  /** A field was filled on a page that has a search to press. */
  filled(url: string, snapshot: string): void {
    const name = site(url)
    if (name && [...snapshot.matchAll(/^\s*- button "([^"]+)"/gm)].some(m => startsSearch(m[1]!))) this.open.set(place(url), name)
  }

  /** An action on the page led somewhere else: whatever was filled has left. */
  moved(from: string, to: string): void {
    if (from && to && place(from) !== place(to)) this.open.delete(place(from))
  }

  sent(url: string, facts: string[] | null): void {
    const name = site(url)
    if (!name) return
    this.open.delete(place(url))
    this.told = false
    this.asked.set(name, facts?.join(' | ').slice(0, FACTS_KEPT) ?? 'the form could not be read')
  }

  /**
   * Once after each search, inside the evidence because the values come from the pages.
   * It goes after the results: before a long page the model forgot it.
   */
  takeNote(): string {
    if (this.told) return ''
    this.told = true
    return '\nSearches sent in this turn, with what each form held:\n' + [...this.asked].map(([name, facts]) => `- ${name}: ${facts}`).join('\n') +
      '\nIn the answer say for each site the date searched, how many travellers or guests and their age group, as listed here. If the sites did not search for the same travellers, open the answer with one sentence saying that the prices compared are not for the same person.\n'
  }

  /** Sites where a search was filled in and never started. */
  unfinished(): string[] {
    return [...new Set(this.open.values())].filter(name => !this.asked.has(name))
  }
}
