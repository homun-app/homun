// pi-ai reports uncached input and cache reads separately. Only aggregate
// explicit usage fields. Never infer reuse from latency or emit trace content.
function tokenCount(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
}

/**
 * Aggrega il riuso del prefisso di una o più chiamate.
 *
 * @param {Record<string, unknown>[]} records righe di llm-trace.jsonl già parse
 *   (usage.input, usage.cacheRead); le righe con usage incompleta o non
 *   numerica si scartano e si contano in `skipped`
 * @returns {{
 *   fresh: number,
 *   cached: number,
 *   ratio: number | null,
 *   calls: number,
 *   skipped: number,
 * }} fresh e cached sono le somme dei token di prompt; ratio è cached /
 *   (fresh + cached), null se nessuna riga è misurabile o nessun token di
 *   prompt è partito
 */
export function measureReuse(records) {
  if (!Array.isArray(records)) {
    throw new TypeError('measureReuse: serve un array di righe llm-trace.jsonl già parse')
  }
  let fresh = 0
  let cached = 0
  let calls = 0
  let skipped = 0
  for (const rec of records) {
    const usage = rec?.usage
    const freshTokens = tokenCount(usage?.input)
    const cachedTokens = tokenCount(usage?.cacheRead)
    if (freshTokens === null || cachedTokens === null) {
      skipped += 1
      continue
    }
    fresh += freshTokens
    cached += cachedTokens
    calls += 1
  }
  const prompt = fresh + cached
  return { fresh, cached, ratio: prompt > 0 ? cached / prompt : null, calls, skipped }
}
