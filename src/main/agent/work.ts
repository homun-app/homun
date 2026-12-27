import { BROWSER_PROXY_GATEWAY_FAILED_MESSAGE } from './browser-proxy'
import { dateIn } from './lookup-date'
import type { TranscriptEntry as Entry } from '../../shared/types'
import { direction, pendingAction, resultRows, reversedResults } from './search-intent'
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
export const correction = /^(?:solo |facciamo |invece |cambia |aggiungi |correggi |alle |only |instead |make it |change |add )/i
// Only a live turn can be steered this way. Do not reopen completed work.
export function activeCorrection(text: string) {
  const request = text.trim()
  return correction.test(request) || /^anzi\s+\S/i.test(request)
}
export const replacement = /^(?:nuovo (?:lavoro|incarico|compito)|altra cosa|new task|start over)\b/i

// Keep the owner's remaining constraints. Put new values first for parsers
// that use the first explicit date, route or time.
export function reviseGoal(previous:string, addition:string) {
  const prior = requestedMinutes(addition) === undefined ? previous :
    previous.replace(/\b(?:alle|dalle|ore|around|at|from|by)\s+\d{1,2}(?:[:.]\d{2})?\b(?:\s*(?:am|pm|di sera|del pomeriggio))?/ig,'')
  return addition.trim()+'\n'+prior.trim()
}

// Only a direct owner message can disambiguate numbered task cards.
export function taskNumbers(text: string): number[] {
  const refs = text.matchAll(/(?:#\s*|\b(?:task|lavoro|incarico|compito)\s+(?:(?:n\.?|numero|no\.?)\s*)?)(\d+)\b/gi)
  return [...new Set(Array.from(refs, match => Number(match[1])))]
}

const follow = /^(?:s[iì]|ok|riprova|prenota|continua|procedi|riprendi|voglio che riprovi|yes|try again|continue|book|resume)\b/i
const owner = (e: Entry) => e.kind === 'message' && e.role === 'user' && !e.meta?.initiator && !e.meta?.fromAgentId
const state = (e: Entry) => e.meta?.work as Work | undefined

export function workContext(entries: Entry[], id: number, linkedId?: number, inferPrevious = true) {
  const opening = entries.find(e=>e.id===id)
  if (!opening) return
  const same = entries.filter(e => e.id <= id && e.agentId===opening.agentId &&
    e.meta?.taskId===opening.meta?.taskId && e.meta?.missionRoot===opening.meta?.missionRoot)
  const learned = new Set<Lesson>()
  for (const e of same) {
    const w=state(e)
    if (owner(e) && w?.phase==='verified' && Array.isArray(w.lessons))
      for (const key of w.lessons) if (Object.hasOwn(strategies,key)) learned.add(key)
  }
  let root = opening
  const history = same.filter(owner)
  const prior = history.at(-2)
  const explicit = linkedId ?? state(opening)?.root ?? opening.meta?.revisionOf
  const continues = inferPrevious && owner(opening) && opening.meta?.respondedTo == null &&
    (follow.test(opening.content.trim()) || correction.test(opening.content.trim())) && !direction(opening.content)
  if (opening.meta?.taskId != null) {
    root = same.find(e=>e.kind==='message' && e.role==='user') ?? opening
  } else if (explicit) {
    const item = history.find(e=>e.id===explicit)
    if (item) root = history.find(e=>e.id===state(item)?.root && e.id<=item.id) ?? item
  } else if (continues && prior && opening.createdAt >= prior.createdAt && opening.createdAt-prior.createdAt <= 45*60_000) {
    const saved = state(prior) ?? (typeof prior.meta?.revisionOf==='number' ? {root:prior.meta.revisionOf,phase:'active'} : undefined)
    if (saved && (saved.phase !== 'verified' || correction.test(opening.content.trim()))) root = history.find(e=>e.id===saved.root && e.id<=prior.id) ?? opening
    else if (!saved) {
      // Compatibility with transcripts created before task tracking.
      for (const e of history.slice(-9,-1).reverse()) {
        if (opening.createdAt-e.createdAt>45*60_000 || e.meta?.respondedTo || state(e)?.phase==='verified') break
        if (!follow.test(e.content.trim()) || direction(e.content)) { root=e; break }
      }
    }
  }
  // Follow only backwards links between owner entries in the same scope.
  const parents = new Map<number, number>()
  const revisions: Entry[] = []
  for (const e of history) {
    const parent = state(e)?.root ?? e.meta?.revisionOf
    const ancestor = typeof parent === 'number' && parent < e.id ? parents.get(parent) : undefined
    parents.set(e.id, ancestor ?? e.id)
  }
  root = history.find(e => e.id === parents.get(root.id)) ?? root
  for (const e of same) {
    if (!owner(e) || e.id <= root.id) continue
    if ((parents.get(e.id) === root.id && (e.meta?.revisionOf != null || correction.test(e.content.trim()))) ||
        (e.id === opening.id && correction.test(e.content.trim()))) revisions.push(e)
  }
  return {root, opening, revisions, learned, guidance:Array.from(learned,k=>strategies[k]).join(' ')}
}

export function operationalClaim(text:string) {
  return /\b(?:ho (?:già )?(?:prenotato|acquistato|pagato)|(?:prenotazione|acquisto|pagamento|booking|purchase|payment) (?:è |is )?(?:confermat[ao]|completat[ao]|riuscit[ao]|confirmed|complete[d]?|successful)|i(?:'ve| have)? (?:booked|paid|purchased))\b/i.test(text) &&
    !/\b(non ho|non (?:è |risulta )?confermat|not confirmed|not booked|non posso|unable|cannot)\b/i.test(text)
}

// Evidence of seeing an offer is never evidence of a booking or payment.
const externalEffect = /\b(prenot\w*|acquist\w*|paga\w*|compra\w*|book\w*|buy|pay\w*|send|invia\w*|delete|elimina\w*)\b/i
const problem = /\?|(?:\b(?:non (?:ho|posso|riesco|risulta)|impossibile|errore|failed|cannot|unable|not verified|could not)\b)/i
const normalized = (s:string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g,' ')
const cheapest=/\b(?:più economic[oa]|più conveniente|prezzo (?:più basso|minimo)|cheapest|lowest (?:price|fare))\b/i
const positiveClaims=(clean:string)=>clean.split(/[.!?\n]+(?=\s|$)/).filter(s=>!/\b(non|senza|nessun[oa]?|not|cannot|unable|no|indicativ[oaie]|unverified)\b/.test(s))
export function missingComparison(request:string,reply:string) {
  return cheapest.test(request) && !positiveClaims(normalized(reply)).some(s=>cheapest.test(s))
}

function dateLines(page:string) {
  const lines=page.split('\n').filter(l=>!/https?:|\/url:|^#/.test(l))
  const selected=lines.filter(l=>/^\s*- tab\b.*\[selected\]/.test(l) && dateIn(l))
  return selected.length ? selected : lines.filter(l=>!/^\s*- tab\b/.test(l))
}

export function needsLookup(request:string, reply:string, page:string) {
  if (!dateIn(request) || externalEffect.test(request) || !/\b(cerc\w*|trov\w*|find|search|show|disponibil\w*|orar\w*|schedule)\b/i.test(request)) return false
  if (/\b(captcha|login|accesso negato|denied|blocked|autenticazione|sign in|password)\b/i.test(reply)) return false
  return missingComparison(request,reply) || problem.test(reply) || /\b(indicativ\w*|unverified|unconfirmed|non verificat\w*)\b/i.test(reply) ||
    (!!direction(request) && requestedMinutes(request)!==undefined && !supportsSearch(request,reply,page))
}

export function supportsSearch(request:string, reply:string, page:string) {
  const goal = direction(request)
  if (!goal || externalEffect.test(request) || !/\b(cerca\w*|trova\w*|trovi|mostra\w*|find|search|show)\b/i.test(request)) return false
  if (reversedResults(goal,page) || !reversedResults({from:goal.to,to:goal.from},page)) return false
  if (missingComparison(request,reply) || checkOffer(request,reply,page)) return false
  const answer = normalized(reply)
  if (!answer.includes(goal.from) || !answer.includes(goal.to) || answer.indexOf(goal.from)>answer.indexOf(goal.to)) return false
  const date=dateIn(request)
  if (date && !dateLines(page).some(line => {
    if (/https?:|\/url:/.test(line)) return false
    const actual=dateIn(line)
    return actual && date[0]===actual[0] && date[1]===actual[1] && (!date[2] || actual[2]===date[2])
  })) return false
  const time=requestedMinutes(request)
  if (date && !dateIn(reply)?.every((v,i)=>!date[i] || !v || v===date[i])) return false
  const rows=resultRows(page)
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
  const card=results.findLast(e=>e.meta?.libraryCard)?.meta?.libraryCard as {id?:unknown;version?:unknown;missing?:unknown[];unread?:unknown}|undefined
  // Reading a document back does not finish it when a part asked for is not there
  if (card?.missing?.length || card?.unread) return work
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
  const positive=positiveClaims(clean)
  const compare=positive.some(s=>cheapest.test(s))
  const hard=positive.some(s=>commercial.test(s))
  const date=dateIn(request)
  const timed=!!date && (!!goal || requestedMinutes(request)!==undefined) && /\b\d{1,2}:\d\d\b/.test(clean)
  const priced=positive.some(s=>/[€£$]|\b(?:eur|usd)\b/.test(s) && !/\b(?:da|from|starting at|a partire da)\s*[€£$]?\s*\d/.test(s))
  if (!compare && !hard && !timed && !((priced || /[€£$]/.test(clean)) && (goal || date))) return
  if (!compare && !timed && !goal && !date && !/\b(?:price|cost|book\w*|buy|stock|prezz\w*|acquist\w*|costo|prenot\w*|disponibil\w*)\b/i.test(request)) return
  const lines=dateLines(page).map(normalized)
  const claimedDate=dateIn(clean)
  if (date && claimedDate && date.some((v,i)=>v && claimedDate[i] && v!==claimedDate[i])) return 'offer'
  if (date && !lines.some(l=>{
    const d=dateIn(l)
    return d && date.every((v,i)=>!v || v===d[i]) && (!claimedDate?.[2] || d[2]===claimedDate[2])
  })) return 'offer'
  if (goal && (reversedResults(goal,page) || !reversedResults({from:goal.to,to:goal.from},page))) return 'offer'
  const rows=resultRows(page).map(normalized)
  const amounts=(line:string)=>Array.from(new Set([...line.matchAll(/(?:[€£$]\s*(\d+(?:[.,]\d{2})?)|(\d+(?:[.,]\d{2})?)\s*(?:[€£$]|eur\b|usd\b))/gi)]
    .map(m=>Number((m[1]??m[2])!.replace(',','.')))))
  const starting=/\b(?:da|from|starting at|a partire da)\s*[€£$]?\s*\d/
  const preview=starting.test(clean) && !hard && !compare && !priced
  // Explicit "only with" constraints must belong to the same option.
  const required = [...normalized(request.replace(/\n/g,' | ')).matchAll(/(?:^|\| )(?:(?:solo|soltanto) con|only with) ([\p{L}\d -]+?)(?= [|]|[.,!?]|$)/gu)]
    .map(m => m[1]!.trim()).filter(Boolean)
  const offers=rows.filter(l=>!/(sold out|esaurit[oi]|not available|non disponibile|\[disabled\])/.test(l) &&
    (!starting.test(l) || preview) &&
    (!goal || (l.includes(goal.from) && l.indexOf(goal.from)<l.indexOf(goal.to))))
  const exact = requestedMinutes(request)
  if (hard && exact !== undefined && !/\b(intorno|circa|around)\b/i.test(request)) {
    const clock = String(Math.floor(exact/60)).padStart(2,'0')+':'+String(exact%60).padStart(2,'0')
    if (!clean.includes(clock) || !offers.some(row => row.includes(clock) && /\b(disponibil[ei]|available|bookable|prenotabil[ei])\b/.test(row))) return 'offer'
  }
  if (hard && required.length && !offers.some(row =>
    (!timed || clean.includes(/\b\d{1,2}:\d\d\b/.exec(row)?.[0] ?? 'missing')) &&
    /\b(disponibil[ei]|available|in stock|prenotabil[ei]|bookable)\b/.test(row) &&
    !/\b(senza|without|no|non|not)\b/.test(row) && required.every(value=>row.includes(value)))) return 'offer'
  if (preview && (date || goal) && amounts(clean).some(price=>!offers.some(l=>{
    const time=/\b\d{1,2}:\d\d\b/.exec(l)?.[0]
    return amounts(l).includes(price) && (!timed || (!!time && clean.includes(time)))
  }))) return 'offer'
  if ((goal || timed) && priced && amounts(clean).length && !offers.some(l=>{
    const time=/\b\d{1,2}:\d\d\b/.exec(l)?.[0]
    return !!time && clean.includes(time) && amounts(l).some(price=>amounts(clean).includes(price))
  })) return 'offer'
  if (priced && (goal || date) && amounts(clean).some(price=>!offers.some(l=>amounts(l).includes(price)))) return 'offer'
  if (timed && [...clean.matchAll(/\b\d{1,2}:\d\d\b/g)].some(m=>!offers.some(l=>l.includes(m[0])))) return 'offer'
  if (hard && !offers.some(l=>(!timed || clean.includes(/\b\d{1,2}:\d\d\b/.exec(l)?.[0]??"missing")) && /\b(?:disponibil[ei]|available|in stock|prenotabil[ei]|bookable|on sale|in vendita)\b/.test(l))) return 'offer'
  if (compare) {
    const requested=requestedMinutes(request)
    const prices=offers.filter(line=>{
      if (amounts(line).length!==1) return false
      if (requested===undefined) return true
      const time=/\b(\d{1,2}):(\d\d)\b/.exec(line)
      return !!time && Math.abs(+time[1]!*60 + +time[2]!-requested) <= (/\b(intorno|circa|around)\b/i.test(request)?60:0)
    })
    const currencies=new Set(prices.map(l=>l.match(/[€£$]|\beur\b|\busd\b/i)?.[0]))
    const min=Math.min(...prices.flatMap(amounts))
    const claims=positive.filter(s=>cheapest.test(s))
    if (new Set(prices).size<2 || currencies.size!==1 || !currencies.has(clean.match(/[€£$]|\beur\b|\busd\b/i)?.[0]) || !claims.every(s=>amounts(s).length===1 && amounts(s)[0]===min) ||
        !prices.some(l=>amounts(l)[0]===min && (!(goal || timed) || clean.includes(/\b\d{1,2}:\d\d\b/.exec(l)?.[0]??'missing')))) return 'comparison'
  }
}

const clocksIn=(s:string)=>[...s.matchAll(/\b(\d{1,2}):(\d\d)\b/g)].map(m=>({at:m.index, value:+m[1]!*60 + +m[2]!}))
const pricesIn=(s:string)=>[...s.matchAll(/[€£$]\s*(\d+(?:[.,]\d{2})?)|(\d+(?:[.,]\d{2})?)\s*(?:[€£$]|eur\b|usd\b)/g)]
  .map(m=>({at:m.index, value:Number((m[1]??m[2])!.replace(',','.'))}))

// For each price, the times of the smallest block of the page that holds both.
// A block with many times is a whole list and proves nothing about one option.
function pricedBlocks(lines:string[], most=4) {
  const indent=lines.map(l=>l.search(/\S/))
  return lines.flatMap((line,i)=>pricesIn(normalized(line)).map(price=>{
    let from=i, to=i+1
    for (;;) {
      if (to-from>120) return {price:price.value, times:new Set<number>(), text:''}
      const times=new Set(clocksIn(lines.slice(from,to).join('\n')).map(c=>c.value))
      if (times.size) return {price:price.value, times:times.size>most ? new Set<number>() : times, text:normalized(lines.slice(from,to).join(' '))}
      let parent=from-1
      while (parent>=0 && indent[parent]!>=indent[from]!) parent--
      if (parent<0) return {price:price.value, times, text:''}
      from=parent
      while (to<lines.length && indent[to]!>indent[from]!) to++
    }
  }))
}

/** Models write signs as formulas: a chat shows the bare code, and its dollar reads as a currency. */
const SIGNS:Record<string,string>={rightarrow:'→',to:'→',longrightarrow:'→',Rightarrow:'→',leftarrow:'←',leftrightarrow:'↔',times:'×',approx:'≈',geq:'≥',ge:'≥',leq:'≤',le:'≤',pm:'±',cdot:'·'}
export const plainSigns=(text:string)=>text.replace(/\$\s*\\([A-Za-z]+)\s*\$/g,(all,name:string)=>SIGNS[name] ?? all)

/** 1.200,00 and 1200 are the same figure. */
const figure = (raw:string) => {
  const decimals=/[.,](\d{2})$/.exec(raw)?.[1] ?? ''
  const whole=(decimals ? raw.slice(0,-3) : raw).replace(/[.,]/g,'').replace(/^0+(?=\d)/,'')
  return whole+(Number(decimals) ? '.'+decimals : '')
}
/** Every figure in the material the bot has read. */
export const figuresIn = (text:string) => new Set([...text.matchAll(/\d+(?:[.,]\d+)*/g)].map(m=>figure(m[0]))
  .concat([...text.matchAll(/\b\d{1,2}:\d{2}\b/g)].map(m=>m[0].padStart(5,'0'))))

/**
 * How much of a reply being written can be shown before its final checks:
 * up to the first price or time that was never read, or a claimed booking.
 */
export function showableDraft(draft:string, known:Set<string>) {
  // The last word may still be growing into a figure
  let end=Math.max(draft.lastIndexOf(' '),draft.lastIndexOf('\n'))+1
  if (/[\p{L}.!?…)]$/u.test(draft)) end=draft.length
  // A bare number at the end may be a price whose currency has not arrived
  let shown=draft.slice(0,end).replace(/[€£$]?\s*\d[\d.,:]*\s*$/,'')
  for (const m of shown.matchAll(/\b(\d{1,2}:\d{2})\b|[€£$]\s*(\d+(?:[.,]\d+)*)|(\d+(?:[.,]\d+)*)\s*(?:[€£$]|(?:euro|eur|usd)\b)/gi)) {
    if (!known.has(m[1] ? m[1].padStart(5,'0') : figure((m[2] ?? m[3])!))) { shown=shown.slice(0,m.index); break }
  }
  if (!operationalClaim(shown.normalize('NFKC'))) return shown
  // Take back the sentence that claims it
  while (shown && operationalClaim(shown.normalize('NFKC'))) shown=shown.replace(/[^.!?\n]*[.!?\n]*\s*$/,'')
  return shown
}

/**
 * Whether what was read proves the reply wrong: a price or a time read nowhere,
 * a price the page gives to another time, another date, the opposite direction.
 * Not being able to confirm a layout is no proof, and must not erase an answer.
 */
export function contradictsPage(request:string, reply:string, page:string, known:Set<string>) {
  const lines=page.split('\n').filter(l=>l.trim() && !/https?:|\/url:/.test(l) && !/^\s*- option\b/.test(l))
  const blocks=pricedBlocks(lines)
  const asked=requestedMinutes(request)
  for (const part of reply.split(/\n+|(?<=[.!?])\s+/).map(p=>normalized(p).replace(/[*_]/g,''))) {
    const clocks=clocksIn(part)
    const read=(value:number)=>known.has(String(Math.floor(value/60)).padStart(2,'0')+':'+String(value%60).padStart(2,'0'))
    if (clocks.some(c=>c.value!==asked && !read(c.value))) return true
    for (const price of pricesIn(part)) {
      if (!known.has(figure(price.value.toFixed(2)))) return true
      const near=clocks.findLast(c=>c.at<price.at) ?? clocks[0]
      const beside=near && blocks.filter(b=>b.times.has(near.value))
      if (beside?.length && !beside.some(b=>b.price===price.value)) return true
    }
  }
  const goal=direction(request)
  if (goal && reversedResults(goal,page)) return true
  const date=dateIn(request), claimed=dateIn(normalized(reply))
  return !!date && !!claimed && date.some((v,i)=>v && claimed[i] && v!==claimed[i])
}

const readable=(page:string)=>page.split('\n').filter(l=>l.trim() && !/https?:|\/url:/.test(l) && !/^\s*- option\b/.test(l))
const sameDay=(a:number[],b:number[])=>a.every((v,i)=>!v || !b[i] || v===b[i])
/** The dates a page states for what it shows: the days before and after are buttons or tabs to press. */
const shownDates=(page:string)=>readable(page).filter(l=>!/^\s*- (?:button|link|gridcell|combobox)\b/.test(l) && !(/^\s*- tab\b/.test(l) && !l.includes('[selected]')))
  .flatMap(l=>{ const d=dateIn(l); return d ? [d] : [] })
/**
 * The day after, stated in full beside the requested one. Late in the evening a
 * timetable moves on to the next day by itself and still repeats the date searched.
 */
export function anotherDay(request:string, page:string) {
  const date=dateIn(request), shown=shownDates(page)
  // Only the day after: a return date or the end of an offer says nothing about these options
  const other=date && shown.some(d=>sameDay(date,d)) ? shown.find(d=>{
    if (!d[2]) return false
    const next=new Date(Date.UTC(date[2] || d[2],date[1]!-1,date[0]!+1))
    return d[0]===next.getUTCDate() && d[1]===next.getUTCMonth()+1 && d[2]===next.getUTCFullYear()
  }) : undefined
  return other && [String(other[0]).padStart(2,'0'),String(other[1]).padStart(2,'0'),other[2]].join('/')
}
const startingAt=/\b(?:da|from|starting at|a partire da)\s*$/

/**
 * Whether the pages read in this turn state every time and price of the reply:
 * each price in the same small block as its time, on a page that shows the
 * requested date and does not run the opposite way. The pages may be several,
 * one per site. Anything short of that keeps the caveat.
 */
export function confirmedByPages(request:string, reply:string, pages:string[]) {
  if (/\b(?:(?:solo|soltanto) con|only with)\b/i.test(request) || !clocksIn(reply).length) return false
  const goal=direction(request), date=dateIn(request), asked=requestedMinutes(request)
  const claimed=dateIn(normalized(reply))
  if (date && claimed && date.some((v,i)=>v && claimed[i] && v!==claimed[i])) return false
  const blocks=pages.filter(page=>{
    const text=normalized(page)
    if (goal && (!text.includes(goal.from) || !text.includes(goal.to) || reversedResults(goal,page))) return false
    if (!date) return true
    const shown=shownDates(page)
    return shown.length>0 && shown.every(d=>sameDay(date,d))
  }).flatMap(page=>pricedBlocks(readable(page),2)).filter(b=>!/(sold out|esaurit[oi]|not available|non disponibile|\[disabled\])/.test(b.text) &&
    !(goal && b.text.includes(goal.from) && b.text.includes(goal.to) && b.text.indexOf(goal.to)<b.text.indexOf(goal.from)))
  const confirmed=new Set<number>(), loose:number[]=[]
  const parts=reply.split(/\n+|(?<=[.!?])\s+/).map(p=>normalized(p).replace(/[*_]/g,'').replace(/(\d)\s*euro\b/g,'$1 €').replace(/\beuro\s*(?=\d)/g,'€'))
  for (const part of parts) {
    const clocks=clocksIn(part)
    if (clocks.some(c=>!blocks.some(b=>b.times.has(c.value)) &&
      !(c.value===asked && /\b(?:intorno|circa|around|about)\b[^\d]*$/.test(part.slice(0,c.at))))) return false
    let from=0
    const prices=pricesIn(part)
    for (const price of prices) {
      // Departure and arrival told with this price must both be of that option, also when they follow it
      const own=clocks.filter(c=>c.at>=from && (c.at<price.at || price===prices.at(-1)) && blocks.some(b=>b.times.has(c.value)))
      from=price.at
      if (!own.length && clocks[0]) own.push(clocks[0])
      if (!own.length) { loose.push(price.value); continue }
      // A price the page gives as a minimum must be told as a minimum
      if (!blocks.some(b=>b.price===price.value && own.every(c=>b.times.has(c.value)) &&
        (!/\b(?:da|from|starting at|a partire da)\s*(?:-[^€$£\d]*)?[€$£]?\s*\d/.test(b.text.replace(/\[[^\]]*\]|"/g,'')) || startingAt.test(part.slice(0,price.at))))) return false
      confirmed.add(price.value)
    }
  }
  if (!confirmed.size || loose.some(p=>!confirmed.has(p))) return false
  // "The cheapest" must carry the lowest of the prices it was compared with
  const least=Math.min(...confirmed)
  return parts.filter(p=>cheapest.test(p)).every(p=>pricesIn(p).some(x=>x.value===least))
}

export class BrowserFailures {
  private failures=0
  observe(error:unknown, healthy:boolean) {
    if (healthy) this.failures=0
    // The filter every site goes through cannot open: another address would fail the same way
    else if (String(error).includes(BROWSER_PROXY_GATEWAY_FAILED_MESSAGE)) this.failures=2
    else if (/connection closed|not connected|MCP error -32(?:000|001)|Xvfb did not start|transport closed|broken pipe|EPIPE/i.test(String(error))) this.failures++
    return this.failures>=2
  }
}
