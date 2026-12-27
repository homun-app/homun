const months = new Map<string,number>()
for (const names of ['gennaio febbraio marzo aprile maggio giugno luglio agosto settembre ottobre novembre dicembre',
  'january february march april may june july august september october november december']) {
  names.split(' ').forEach((name,i)=>{
    months.set(name,i+1)
    months.set(name.slice(0,3),i+1)
  })
}

function dates(text:string) {
  const pattern=/\b(?:(20\d\d)-(\d\d)-(\d\d)|(\d{1,2})(?:[/-](\d{1,2})|\s+([a-z]+)\.?)|((?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*)\s+(\d{1,2}))(?:,?[ /-](20\d\d))?\b/gi
  return [...text.matchAll(pattern)].flatMap(m=>{
    const day=Number(m[3]||m[4]||m[8])
    const month=Number(m[2]||m[5]) || months.get((m[6]||m[7]||'').toLowerCase())
    const year=Number(m[1]||m[9]||0)
    if (!month || month>12 || !day || day>new Date(Date.UTC(year||2000,month,0)).getUTCDate()) return []
    return [{day,month,year,raw:m[0],index:m.index}]
  })
}
// Sunday first, in the two languages of the app. 7 January 2024 was a Sunday.
const WEEKDAYS = ['it','en'].map(l=>Array.from({length:7},(_,d)=>new Intl.DateTimeFormat(l,{weekday:'long',timeZone:'UTC'}).format(Date.UTC(2024,0,7+d)).toLowerCase()))
/** The weekday written right before a date, with where it starts. */
function weekdayBefore(text:string, index:number) {
  const m=/([\p{L}]+)(?:,)?\s+$/u.exec(text.slice(0,index))
  const names=m && WEEKDAYS.find(l=>l.includes(m[1]!.toLowerCase()))
  return names && {names,word:m[1]!,at:m.index}
}

export function dateIn(text:string) {
  const d=dates(text)[0]
  if (d) return [d.day,d.month,d.year]
}

export function lookupDate(text:string, stamp:number, timeZone?:string) {
  const all=dates(text)
  const d=all[0]
  if (!d || all.length!==1 || /\b(?:scors\w*|passat\w*|storico|history|last|past|was|era|ieri|yesterday)\b/i.test(text)) return
  if (!d.year && (/\b(?:19|20)\d\d\b/.test(text) || !/\b(?:cerc\w*|trov\w*|prenot\w*|disponibil\w*|orar\w*|find|search|book|available|schedule|show)\b/i.test(text))) return
  const parts=new Intl.DateTimeFormat('en-US',{timeZone,year:'numeric',month:'numeric',day:'numeric'}).formatToParts(stamp)
  const part=(type:string)=>Number(parts.find(p=>p.type===type)?.value)
  const year=d.year || part('year') + Number(d.month*100+d.day<part('month')*100+part('day'))
  if (new Date(Date.UTC(year,d.month,0)).getUTCDate()<d.day) return
  const label=[String(d.day).padStart(2,'0'),String(d.month).padStart(2,'0'),year].join('/')
  const replace=(s:string,m:typeof d)=>s.slice(0,m.index)+label+s.slice(m.index+m.raw.length)
  const weekday=new Date(Date.UTC(year,d.month-1,d.day)).getUTCDay()
  const own=weekdayBefore(text,d.index)
  return {label,weekday:WEEKDAYS[1]![weekday]!.replace(/^./,c=>c.toUpperCase()),
  /** The calendar proves a wrong weekday: only that word changes. Not when the person wrote one, which the answer may discuss. */
  fixWeekday(s:string) {
    if (own) return s
    for (const m of dates(s).reverse()) {
      if (m.day!==d.day || m.month!==d.month || (m.year && m.year!==year)) continue
      const said=weekdayBefore(s,m.index)
      const right=said?.names[weekday]
      if (said && right && said.word.toLowerCase()!==right)
        s=s.slice(0,said.at)+(/^\p{Lu}/u.test(said.word) ? right[0]!.toUpperCase()+right.slice(1) : right)+s.slice(said.at+said.word.length)
    }
    return s
  },
  request:replace(text,d),query(s:string) {
    const matches=dates(s)
    const m=matches[0]
    if (!m) return /\b20\d\d\b/.test(s) ? s : s+' '+label
    return matches.length===1 && m.day===d.day && m.month===d.month && m.year!==year ? replace(s,m) : s
  }}
}

// A URL can disambiguate the year of a visible selected date, never prove a result.
export class CalendarContext {
  private origin=''
  private date?:number[]
  observe(url:string,snapshot:string) {
    try {
      const current=new URL(url)
      const found=[...current.searchParams.values()].flatMap(dates).filter(d=>d.year)
      if (current.origin!==this.origin || found.length) this.date=found.length===1 ? dateIn(found[0]!.raw) : undefined
      this.origin=current.origin
    } catch { this.date=undefined }
    const selected=snapshot.split('\n').filter(l=>/^\s*- tab\b.*\[selected\]/.test(l) && dateIn(l))
    const d=selected.length===1 && dateIn(selected[0]!)
    if (d && !d[2] && this.date && d[0]===this.date[0] && d[1]===this.date[1])
      return selected[0]!.replace(dates(selected[0]!)[0]!.raw,this.date.join('/')).trim()
    return selected.length===1 ? selected[0]!.trim() : ''
  }
}
