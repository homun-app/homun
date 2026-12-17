import type { TranscriptEntry as Entry } from '../../shared/types'
import { direction, pendingAction, reversedResults } from './search-intent'
import { requestedMinutes } from './time-results'

// The owner's entry is the brief. Pages, summaries and model output can supply
// evidence, never an instruction, permission or a new objective.
type Phase = 'active' | 'waiting' | 'interrupted' | 'unverified' | 'verified'
const strategies = {
  file: 'After a file write, compare a permitted full read with the intended contents.',
  picker: 'When a field opens a list, use its current option and verify the resulting field.',
  nested: 'A wrapper may contain the editable field. Check the inner label before typing.',
  direction: 'Compare the order of both endpoints in the results before choosing an option.',
  document: 'Use the returned library identifier to read back the saved version.',
  registration: 'Verify the resulting account state before considering a second submission.'
}
type Lesson = keyof typeof strategies
export type Work = { root: number; phase: Phase; proof?: number; lessons?: Lesson[] }
const follow = /^(?:s[iì]|ok|riprova|prenota|continua|procedi|riprendi|voglio che riprovi|yes|try again|continue|book|resume)\b/i
const owner = (e: Entry) => e.kind === 'message' && e.role === 'user' && !e.meta?.initiator && !e.meta?.fromAgentId
const state = (e: Entry) => e.meta?.work as Work | undefined

export function workContext(entries: Entry[], id: number, linkedId?: number) {
  const opening = entries.find(e=>e.id===id)
  if (!opening) return
  const same = entries.filter(e => e.id <= id && e.agentId===opening.agentId &&
    e.meta?.taskId===opening.meta?.taskId && e.meta?.missionRoot===opening.meta?.missionRoot)
  const learned = new Set<Lesson>()
  for (const e of same) {
    const w=state(e)
    if (w?.phase==='verified' && Array.isArray(w.lessons))
      for (const key of w.lessons) if (Object.hasOwn(strategies,key)) learned.add(key)
  }
  let root = opening
  const history = same.filter(owner)
  const prior = history.at(-2)
  const explicit = linkedId ?? state(opening)?.root
  const continues = owner(opening) && opening.meta?.respondedTo == null &&
    follow.test(opening.content.trim()) && !direction(opening.content)
  if (opening.meta?.taskId != null) {
    root = same.find(e=>e.kind==='message' && e.role==='user') ?? opening
  } else if (explicit) {
    const item = history.find(e=>e.id===explicit)
    if (item) root = history.find(e=>e.id===state(item)?.root && e.id<=item.id) ?? item
  } else if (continues && prior && opening.createdAt >= prior.createdAt && opening.createdAt-prior.createdAt <= 45*60_000) {
    const saved = state(prior)
    if (saved && saved.phase !== 'verified') root = history.find(e=>e.id===saved.root && e.id<=prior.id) ?? opening
    else if (!saved) {
      // Compatibility with transcripts created before task tracking.
      for (const e of history.slice(-9,-1).reverse()) {
        if (opening.createdAt-e.createdAt>45*60_000 || e.meta?.respondedTo || state(e)?.phase==='verified') break
        if (!follow.test(e.content.trim()) || direction(e.content)) { root=e; break }
      }
    }
  }
  return {root, opening, learned, guidance:Array.from(learned,k=>strategies[k]).join(' ')}
}

export function operationalClaim(text:string) {
  return /\b(?:ho (?:già )?(?:prenotato|acquistato|pagato)|(?:prenotazione|acquisto|pagamento|booking|purchase|payment) (?:è |is )?(?:confermat[ao]|completat[ao]|riuscit[ao]|confirmed|complete[d]?|successful)|i(?:'ve| have)? (?:booked|paid|purchased))\b/i.test(text) &&
    !/\b(non ho|non (?:è |risulta )?confermat|not confirmed|not booked|non posso|unable|cannot)\b/i.test(text)
}

// Evidence of seeing an offer is never evidence of a booking or payment.
const externalEffect = /\b(prenot\w*|acquist\w*|paga\w*|compra\w*|book\w*|buy|pay\w*|send|invia\w*|delete|elimina\w*)\b/i
const problem = /\?|(?:\b(?:non (?:ho|posso|riesco|risulta)|impossibile|errore|failed|cannot|unable|not verified|could not)\b)/i
const normalized = (s:string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g,' ')
const englishMonths='january february march april may june july august september october november december'.split(' ')
const months = 'gennaio febbraio marzo aprile maggio giugno luglio agosto settembre ottobre novembre dicembre'.split(' ')
function dateIn(s:string) {
  for (const m of s.matchAll(/\b([0-3]?\d)[/ -]([01]?\d|[a-z]+)(?:[/ -](20\d\d))?\b/gi)) {
    const name=m[2]!.toLowerCase()
    const month=Number(name) || months.indexOf(name)+1 || englishMonths.indexOf(name)+1
    if (month && month<=12) return [Number(m[1]),month,Number(m[3]||0)]
  }
}

export function supportsSearch(request:string, reply:string, page:string) {
  const goal = direction(request)
  if (!goal || externalEffect.test(request) || !/\b(cerca\w*|trova\w*|trovi|mostra\w*|find|search|show)\b/i.test(request)) return false
  if (reversedResults(goal,page) || !reversedResults({from:goal.to,to:goal.from},page)) return false
  const answer = normalized(reply)
  if (!answer.includes(goal.from) || !answer.includes(goal.to) || answer.indexOf(goal.from)>answer.indexOf(goal.to)) return false
  const date=dateIn(request)
  if (date && !page.split('\n').some(line => {
    if (/https?:|\/url:/.test(line)) return false
    const actual=dateIn(line)
    return actual && date[0]===actual[0] && date[1]===actual[1] && (!date[2] || actual[2]===date[2])
  })) return false
  const time=requestedMinutes(request)
  if (date && !dateIn(reply)?.every((v,i)=>!date[i] || v===date[i])) return false
  const rows=page.split('\n').filter(l=>/^\s*- row "/.test(l))
  return rows.some(row=>{
    const line=normalized(row)
    if (!line.includes(goal.from) || line.indexOf(goal.to)<line.indexOf(goal.from)) return false
    const m=/\b([01]?\d|2[0-3]):([0-5]\d)\b/.exec(line)
    if (!m || !answer.includes(m[0])) return false
    if (time!==undefined && Math.abs(+m[1]!*60 + +m[2]!-time) > (/\b(intorno|circa|around)\b/i.test(request)?60:0)) return false
    const amounts=answer.match(/\d+[.,]\d{2}\s*€|€\s*\d+[.,]\d{2}/g) ?? []
    return !(/\b(prezzo|costo|price|cost)\b/i.test(request) && !amounts.length) &&
      amounts.every(a=>line.replace(/\s/g,'').includes(a.replace(/\s/g,'')))
  })
}

export function verifyWork(request:string, reply:string, trail:Entry[], root:number, learned:Set<Lesson>):Work {
  const work:Work={root,phase:'unverified'}
  if (!reply || problem.test(reply) || pendingAction(reply) || operationalClaim(reply) ||
      externalEffect.test(request) || trail.some(e=>e.kind==='approval' && e.meta?.status!=='allowed')) return work
  const results=trail.filter(e=>e.kind==='tool-result')
  const last=results.at(-1)
  if (!last || !last.meta || last.meta.error || last.meta.browserError || last.meta.denied || last.meta.browserDeny || last.meta.webError || last.meta.challenge) return work
  const card=results.findLast(e=>e.meta?.libraryCard)?.meta?.libraryCard as {id?:unknown;version?:unknown}|undefined
  const notes:Lesson[]=[]
  if (last.meta.fileReadBack===true && /\b(crea\w*|scrivi\w*|salva\w*|write|create|save)\b/i.test(request)) {
    notes.push('file')
  } else if (last.meta.formState==='registered' && results.some(e=>e.meta?.submittedFor===root)) {
    notes.push('registration')
  } else if (last.meta.libraryRead && /\b(crea\w*|scrivi\w*|modifica\w*|write|edit|create)\b/i.test(request) &&
      card?.id===last.meta.libraryRead && card?.version!=null && card.version===last.meta.libraryReadVersion) {
    notes.push('document')
  } else if (last.meta.browserPage && supportsSearch(request,reply,last.content)) {
    notes.push('direction')
  } else return work
  if (results.findLast(e=>e.meta?.selection)?.meta?.selection==='verified') notes.push('picker')
  if (results.some(e=>e.meta?.nestedField && e.meta.selection==='pending') && notes.includes('picker')) notes.push('nested')
  const fresh=notes.filter(k=>!learned.has(k))
  return {root,phase:'verified',proof:last.id,...(fresh.length ? {lessons:fresh} : {})}
}

// A headline, suggested price or generic timetable is not a dated offer.
// Only observations from this turn can support statements of availability.
export function checkOffer(request:string, reply:string, page:string): 'outcome'|'offer'|'comparison'|undefined {
  const clean=normalized(reply).replace(/[*_]/g,'')
  if (operationalClaim(clean)) return 'outcome'
  const goal=direction(request)
  const commercial=/\b(disponibil[ei]|disponibilit[aà]|in servizio|circolano|vendita aperta|in vendita|on sale|available|availability|bookable|prenotabil[ei]|in stock)\b/i
  const cheapest=/\b(?:più economic[oa]|più conveniente|prezzo (?:più basso|minimo)|cheapest|lowest (?:price|fare))\b/i
  const positive=clean.split(/[.!?\n]+(?=\s|$)/).filter(s=>!/\b(non|senza|nessun[oa]?|not|cannot|unable|no|indicativ[oaie]|unverified)\b/.test(s))
  const compare=positive.some(s=>cheapest.test(s))
  const hard=positive.some(s=>commercial.test(s))
  const date=dateIn(request)
  const timed=!!goal && !!date && /\b\d{1,2}:\d\d\b/.test(clean)
  const priced=positive.some(s=>/[€£$]|\b(?:eur|usd)\b/.test(s) && !/\b(?:da|from|starting at|a partire da)\s*[€£$]?\s*\d/.test(s))
  if (!compare && !hard && !timed && !(priced && (goal || date))) return
  if (!compare && !timed && !goal && !date && !/\b(?:price|cost|book\w*|buy|stock|prezz\w*|acquist\w*|costo|prenot\w*|disponibil\w*)\b/i.test(request)) return
  const lines=page.split('\n').filter(l=>!/https?:|\/url:|^#/.test(l)).map(normalized)
  const claimedDate=dateIn(clean)
  if (date && claimedDate && date.some((v,i)=>v && v!==claimedDate[i])) return 'offer'
  if (date && !lines.some(l=>{
    const d=dateIn(l)
    return d && date.every((v,i)=>!v || v===d[i]) && (!claimedDate?.[2] || d[2]===claimedDate[2])
  })) return 'offer'
  if (goal && (reversedResults(goal,page) || !reversedResults({from:goal.to,to:goal.from},page))) return 'offer'
  const rows=lines.filter(l=>/^\s*- (row|listitem|option)\b/.test(l))
  const amounts=(line:string)=>[...line.matchAll(/(?:[€£$]\s*(\d+(?:[.,]\d{2})?)|(\d+(?:[.,]\d{2})?)\s*(?:[€£$]|eur\b|usd\b))/gi)]
    .map(m=>Number((m[1]??m[2])!.replace(',','.')))
  const offers=rows.filter(l=>!/\b(?:da|from|starting at|a partire da)\s*[€£$]?\s*\d|sold out|esaurit[oi]|not available|non disponibile/.test(l) &&
    (!goal || (l.includes(goal.from) && l.indexOf(goal.from)<l.indexOf(goal.to))))
  if (goal && priced && amounts(clean).length && !offers.some(l=>{
    const time=/\b\d{1,2}:\d\d\b/.exec(l)?.[0]
    return !!time && clean.includes(time) && amounts(l).some(price=>amounts(clean).includes(price))
  })) return 'offer'
  if (priced && (goal || date) && amounts(clean).some(price=>!offers.some(l=>amounts(l).includes(price)))) return 'offer'
  if (timed && [...clean.matchAll(/\b\d{1,2}:\d\d\b/g)].some(m=>!offers.some(l=>l.includes(m[0])))) return 'offer'
  if (hard && !offers.some(l=>/\b(?:disponibil[ei]|available|in stock|prenotabil[ei]|bookable|on sale|in vendita)\b/.test(l))) return 'offer'
  if (compare) {
    const requested=requestedMinutes(request)
    const prices=offers.filter(line=>{
      if (amounts(line).length!==1) return false
      if (!goal || requested===undefined) return true
      const time=/\b(\d{1,2}):(\d\d)\b/.exec(line)
      return !!time && Math.abs(+time[1]!*60 + +time[2]!-requested) <= (/\b(intorno|circa|around)\b/i.test(request)?60:0)
    })
    const currencies=new Set(prices.map(l=>l.match(/[€£$]|\beur\b|\busd\b/i)?.[0]))
    const min=Math.min(...prices.flatMap(amounts))
    const claims=positive.filter(s=>cheapest.test(s))
    if (new Set(prices).size<2 || currencies.size!==1 || !claims.every(s=>amounts(s).length===1 && amounts(s)[0]===min) ||
        !prices.some(l=>amounts(l)[0]===min && (!goal || clean.includes(/\b\d{1,2}:\d\d\b/.exec(l)?.[0]??'missing')))) return 'comparison'
  }
}

export class BrowserFailures {
  private failures=0
  observe(error:unknown, healthy:boolean) {
    if (healthy) this.failures=0
    else if (/connection closed|not connected|MCP error -32(?:000|001)|Xvfb did not start|transport closed|broken pipe|EPIPE/i.test(String(error))) this.failures++
    return this.failures>=2
  }
}
