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
  /** Sites whose form was read: only there is something to compare. */
  private read = new Set<string>()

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
    // a bare label is a button such as «Clear»; a date or a count on a button is a value
    if (facts && facts.filter(f => f.includes(': ') || /\d/.test(f)).length > 1) this.read.add(name)
    else this.read.delete(name)
    this.told = false
    this.asked.set(name, facts?.join(' | ').slice(0, FACTS_KEPT) ?? 'the form could not be read')
  }

  /**
   * Once after each search, when a form with several fields was read on some site: a search box
   * alone has no date nor travellers to tell. `values` come from the pages and stay inside the
   * evidence; `request` is ours and goes after it, or the bot takes it for a text of the site.
   * Both go after the results: before a long page the model forgot them.
   */
  takeNote(): { values: string; request: string } {
    if (this.told || !this.read.size) return { values: '', request: '' }
    this.told = true
    return { values: '\nSearches sent in this turn, with what each form held:\n' + [...this.asked].map(([name, facts]) => `- ${name}: ${facts}`).join('\n') + '\n',
      request: '\nIn the answer say for each site the date searched, how many travellers or guests and their age group, as listed in the searches sent. If the sites did not search for the same travellers, open the answer with one sentence saying that the prices compared are not for the same person.' }
  }

  /** Sites where a search was filled in and never started. */
  unfinished(): string[] {
    return [...new Set(this.open.values())].filter(name => !this.asked.has(name))
  }
}
