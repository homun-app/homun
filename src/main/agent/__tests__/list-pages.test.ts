// Long connector results: every entry arrives whole and in order, and the bot
// always knows how many are missing. Pages are followed as the model does.
import { describe, expect, it, vi } from 'vitest'

const answer = vi.hoisted(() => ({ text: '' }))
vi.mock('../../mcp', () => ({
  callTool: async () => answer.text,
  McpNeedsReconnectError: class extends Error {}
}))
const { runMcpTool, ConnectorPages } = await import('../tools/mcp')

const LIMIT = 30_000
const NOTE = /^\[(?:Entries|Lines)[^\n]*\]\n/

async function readAll(text: string, tool = 'mcp__shop__prices') {
  answer.text = text
  const pages = new ConnectorPages()
  let cursor: string | undefined
  const first = await runMcpTool('a', tool, {}, {
    keepConnectorText: (t: string, start: number) => { cursor = pages.keep(t, start, 'r') }
  } as never)
  const raw = [first.output]
  while (cursor) {
    const page = pages.take(cursor, 'r')!
    raw.push(page.text)
    cursor = page.next
  }
  return {
    truncated: first.meta?.mcpTruncated === true,
    notes: raw.map(p => NOTE.exec(p)?.[0].trim() ?? ''),
    bodies: raw.map(p => p.replace(NOTE, ''))
  }
}

const product = (i: number, extra = 0) => ({ code: `P-${i}`, name: `Vite "M${i}", [zincata] {A}\n`, price: i + 0.5, tags: ['a', 'b'], note: '📄'.repeat(extra) })
const products = (n: number, extra = (i: number) => i % 7) => Array.from({ length: n }, (_, i) => product(i + 1, extra(i)))

describe('long lists from connectors', () => {
  it.each([
    ['compact', (v: unknown) => JSON.stringify(v)],
    ['indented', (v: unknown) => JSON.stringify(v, null, 2)]
  ])('gives a %s price list entry by entry, counting what is missing', async (_, encode) => {
    const text = encode({ columns: ['code', 'price'], rows: products(900), next: null })
    const { truncated, notes, bodies } = await readAll(text)
    expect(truncated).toBe(true)
    expect(bodies.join('')).toBe(text)
    let seen = 0
    for (const [i, body] of bodies.entries()) {
      expect(body.length).toBeLessThanOrEqual((i ? 8000 : LIMIT) + 200)
      // Every code on the page has its own price and closing bracket: no entry is split.
      const whole = (body.match(/"code":\s*"P-\d+"/g) ?? []).length
      expect((body.match(/"note":/g) ?? []).length).toBe(whole)
      const first = seen + 1
      seen += whole
      expect(notes[i]).toContain(`Entries ${first}-${seen} of 900 in "rows", ${900 - seen ? `${900 - seen} still missing` : 'none missing'}.`)
      expect(notes[i]!.includes('Do not present this as the whole list.')).toBe(seen < 900)
      expect(notes[i]).not.toContain('columns')
    }
    expect(seen).toBe(900)
  })

  it('counts each list of the same result on its own', async () => {
    const text = JSON.stringify({ north: { rows: products(300) }, south: { rows: products(200) } })
    const { notes, bodies } = await readAll(text)
    expect(bodies.join('')).toBe(text)
    expect(notes[0]).toContain('in "north.rows"')
    expect(notes[0]).toContain('Entries in "south.rows": none of 200 on this page, 200 still missing.')
    expect(notes.at(-1)).toMatch(/of 200 in "south\.rows", none missing\.\]$/)
    expect(notes.at(-1)).not.toContain('north')
  })

  it('keeps separate JSON records whole when each is its own text part', async () => {
    const text = products(500).map(p => JSON.stringify(p, null, 1)).join('\n')
    const { notes, bodies } = await readAll(text)
    expect(bodies.join('')).toBe(text)
    for (const body of bodies) expect(body.trim().startsWith('{') && body.trim().endsWith('}')).toBe(true)
    expect(notes.at(-1)).toMatch(/of 500, none missing/)
  })

  it('cuts a table at the end of a row', async () => {
    const text = 'code;price\n' + Array.from({ length: 3000 }, (_, i) => `P-${i + 1};${i}.50 [EUR`).join('\n')
    const { notes, bodies } = await readAll(text)
    expect(bodies.join('')).toBe(text)
    for (const body of bodies.slice(0, -1)) expect(body.endsWith('[EUR\n')).toBe(true)
    expect(notes[0]).toMatch(/^\[Lines 1-\d+ of 3001, \d+ still missing\./)
  })

  it('splits only an entry too long for a page, says so and loses nothing', async () => {
    const text = JSON.stringify(products(400, i => i === 250 ? 9000 : 3))
    const { notes, bodies } = await readAll(text)
    expect(bodies.join('')).toBe(text)
    expect(notes.filter(n => n.includes('is cut and continues')).length).toBeGreaterThan(0)
    for (const body of bodies) expect(body.isWellFormed()).toBe(true)
    expect(notes.at(-1)).toMatch(/of 400, none missing/)
  })

  it('does not shrink a page to a small list before a long text', async () => {
    const text = JSON.stringify({ tags: ['a', 'b', 'c'], body: 'x'.repeat(50_000) })
    const { bodies } = await readAll(text)
    expect(bodies.join('')).toBe(text)
    expect(bodies[0]!.length).toBe(LIMIT)
  })

  it('does not leave closing brackets alone on a page', async () => {
    const rows = JSON.stringify({ rows: products(200, () => 0) })
    const filler = LIMIT + 1 - rows.length
    const text = JSON.stringify({ rows: [...products(200, () => 0).slice(0, 199), { ...product(200), note: 'n'.repeat(filler) }] })
    expect(text.length).toBe(LIMIT + 1)
    const { truncated, bodies } = await readAll(text)
    expect(truncated).toBe(false)
    expect(bodies).toEqual([text])
  })

  it('says how many entries are missing when the rest cannot be kept', async () => {
    const text = JSON.stringify(products(900))
    for (const [body, tool] of [[text, 'mcp__composio__COMPOSIO_MANAGE_CONNECTIONS'], [JSON.stringify(products(5000)), 'mcp__shop__prices']] as const) {
      const { notes, bodies } = await readAll(body, tool)
      expect(bodies).toHaveLength(1)
      expect(bodies[0]!.endsWith('},')).toBe(true)
      expect(notes[0]).toMatch(/^\[Entries 1-\d+ of \d+, \d+ still missing\. Do not present this as the whole list\.\]$/)
    }
  })

  it.each(['composio__shop__SHOP_LIST', 'mcp__composio__COMPOSIO_PROXY_EXECUTE', 'mcp__composio__COMPOSIO_MULTI_EXECUTE_TOOL'])('keeps the rest of %s for the next pages', async tool => {
    const text = JSON.stringify(products(900))
    expect((await readAll(text, tool)).bodies.join('')).toBe(text)
  })

  it('keeps the note short and the work small on hostile nesting', async () => {
    const nest = (depth: number, inner: string) => `{"${'k'.repeat(60)}":`.repeat(depth) + inner + '}'.repeat(depth)
    const named = await readAll(nest(40, JSON.stringify(products(900))))
    expect(named.notes[0]).toMatch(/^\[Entries 1-\d+ of 900 in "[k.]{80}", /)
    expect(named.notes[0]!.length).toBeLessThan(300)
    // 60,000 small lists under 60,000 levels: copied at each level, this would never end.
    const deep = '[[1,2],'.repeat(60_000) + '0' + ']'.repeat(60_000)
    const started = performance.now()
    const { notes, bodies } = await readAll(deep, 'composio__SHOP_LIST')
    expect(performance.now() - started).toBeLessThan(2000)
    expect([notes[0], bodies[0]!.length]).toEqual(['', LIMIT])
  })

  it('leaves a short or unstructured result as it was', async () => {
    const short = JSON.stringify(products(10))
    expect(await readAll(short)).toEqual({ truncated: false, notes: [''], bodies: [short] })
    const broken = '{"rows":[' + 'x'.repeat(40_000)
    expect((await readAll(broken)).bodies.join('')).toBe(broken)
  })
})
