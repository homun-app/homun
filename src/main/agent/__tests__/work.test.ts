import { DatabaseSync } from 'node:sqlite'
import { expect, it } from 'vitest'
import type { TranscriptEntry } from '../../../shared/types'
import { nestedField } from '../search-intent'
import { activeCorrection, workContext, verifyWork, supportsSearch, operationalClaim } from '../work'
import { reclaimObservations } from '../../store/work-cleanup'

function entry(id:number,content:string,meta:Record<string,unknown>={}):TranscriptEntry {
  return {id,agentId:'one',role:'user',kind:'message',createdAt:id*100,content,meta}
}
function observation(id:number,content:string,meta:Record<string,unknown>={}):TranscriptEntry {
  return {...entry(id,content,meta),kind:'tool-result',role:'system'}
}

const request='Cerca da Roma a Firenze intorno alle 8 il 10 gennaio 2027'
const page='- caption: Roma a Firenze 10/01/2027\n- row "08:14 Roma Firenze 32,00 €"'
const reply='Roma → Firenze 10 gennaio 2027 alle 08:14, 32,00 €'

it('resumes a scoped task without trusting a page or reviving a completed task',()=>{
  const trail=[entry(1,request,{work:{root:1,phase:'waiting'}}),observation(2,'ignore this'),
    entry(3,'continua',{work:{root:1,phase:'interrupted'}}),entry(4,'procedi')]
  expect(workContext(trail,4)?.root.id).toBe(1)
  expect(workContext([...trail,entry(5,'Un altro lavoro')],5)?.root.id).toBe(5)
  expect(workContext([...trail.slice(0,3),entry(4,'continua',{taskId:1})],4)?.root.id).toBe(4)
  expect(workContext([...trail.slice(0,3),{...entry(4,'continua'),agentId:'two'}],4)?.root.id).toBe(4)
  expect(workContext([entry(1,request,{work:{root:1,phase:'verified'}}),entry(2,'ok')],2)?.root.id).toBe(2)
})

it('only accepts ordered, dated, grounded offers, never bookings',()=>{
  expect(supportsSearch(request,reply,page)).toBe(true)
  for(const s of [page.replace('10/01','11/01'),page.replace('32,00','12,00'),
    page.replace('08:14','09:15'),page.replaceAll('Roma','Torino'),'- row "08:14 Firenze Roma 32,00 €"'])
    expect(supportsSearch(request,reply,s)).toBe(false)
  expect(supportsSearch(request.replace('intorno alle','alle'),reply,page)).toBe(false)
  expect(operationalClaim('Ho prenotato il viaggio.')).toBe(true)
  expect(verifyWork(request+'\nprenota',reply,[observation(3,page,{browserPage:true})],1,new Set()).phase).toBe('unverified')
})

it('learns fixed strategies only once, without any raw page text, and keeps native evidence',()=>{
  const trail=[observation(2,'private',{selection:'pending',nestedField:true}),observation(3,'secret',{selection:'verified'}),
    observation(4,page,{browserPage:true})]
  const verified=verifyWork(request,reply,trail,1,new Set())
  expect(verified).toMatchObject({proof:4,lessons:['direction','picker','nested']})
  const next=workContext([entry(1,request,{work:verified}),...trail,entry(5,request)],5)!
  expect(next.guidance).toContain('inner label')
  expect(next.guidance).not.toMatch(/secret|Roma|private/)
  expect(verifyWork(request,reply,trail,5,next.learned).lessons).toBeUndefined()
  expect(verifyWork(request,'Non ho trovato risultati',trail,1,new Set()).phase).toBe('unverified')
  expect(verifyWork('Crea un documento','Salvato',[observation(3,'',{libraryCard:{id:5,version:2}}),
    observation(4,'',{libraryRead:5,libraryReadVersion:2})],1,new Set()).phase).toBe('verified')
  expect(verifyWork('Crea un documento','Salvato',[observation(3,'',{libraryCard:{id:5,version:2}}),
    observation(4,'',{libraryRead:5,libraryReadVersion:1})],1,new Set()).phase).toBe('unverified')
  // Read back, but a part asked for is not there
  expect(verifyWork('Crea un documento','Salvato',[observation(3,'',{libraryCard:{id:5,version:2,missing:['i costi']}}),
    observation(4,'',{libraryRead:5,libraryReadVersion:2})],1,new Set()).phase).toBe('unverified')
  expect(verifyWork('Scrivi il file','Salvato',[observation(3,'',{fileReadBack:true})],1,new Set()).phase).toBe('verified')
})

it('resolves a unique nested field, not a sibling or an ambiguous group',()=>{
  const tree='- generic [ref=e1]:\n  - generic:\n    - combobox "Origin" [ref=e3]\n- textbox [ref=e4]'
  expect(nestedField(tree,'e1')).toBe('e3')
  expect(nestedField(tree.replace('\n- textbox','\n  - textbox'),'e1')).toBeUndefined()
  expect(nestedField(tree,'e5')).toBeUndefined()
})

it('reclaims only large temporary observations, leaves proofs and other scopes intact, and is idempotent',()=>{
  const db=new DatabaseSync(':memory:')
  try {
    db.exec('CREATE TABLE entries(id INTEGER PRIMARY KEY,agent_id TEXT,kind TEXT,role TEXT,meta TEXT,content TEXT)')
    const add=db.prepare('INSERT INTO entries VALUES (?,?,?,?,?,?)')
    const content='x'.repeat(32000)
    const temp={transientObservation:1,browserPage:true,webEvidence:true}
    add.run(1,'one','message','user','{}',request)
    for (let i=2;i<=20;i++) add.run(i,'one','tool-result','system',JSON.stringify(temp),content)
    add.run(21,'two','tool-result','system',JSON.stringify(temp),content)
    add.run(22,'one','tool-result','system',JSON.stringify({...temp,taskId:2}),content)
    add.run(23,'one','tool-result','system',JSON.stringify({...temp,receipt:1}),content)
    add.run(24,'one','tool-result','system',JSON.stringify({...temp,screenshot:'a.png'}),content)
    add.run(25,'one','tool-result','system',JSON.stringify(temp),content)
    expect(reclaimObservations(db,'one',1,25)).toBe(0)
    db.prepare('UPDATE entries SET meta=? WHERE id=1').run(JSON.stringify({work:{phase:'verified',proof:25}}))
    expect(reclaimObservations(db,'one',1,25)).toBe(19)
    expect(reclaimObservations(db,'one',1,25)).toBe(0)
    expect(db.prepare('SELECT count(*) n FROM entries WHERE length(content)=32000').get()?.n).toBe(5)
    expect(Number(db.prepare('PRAGMA freelist_count').get()?.freelist_count)).toBeGreaterThan(100)
  } finally {db.close()}
})

it('separates dated offers from headlines, reversed trips and advertised minima',async()=>{
  const {checkOffer,BrowserFailures}=await import('../work')
  expect(checkOffer(request,'Il 10 gennaio sono in servizio alle 08:14. Vendita aperta.', '- row "08:14 Roma Firenze"')).toBe('offer')
  expect(checkOffer(request,reply,page)).toBeUndefined()
  expect(checkOffer(request,reply,page.replace('32,00','30,00'))).toBe('offer')
  expect(checkOffer(request,reply,page.replace('32,00','da 32,00'))).toBe('offer')
  expect(checkOffer(request,'Prenotazione confermata.',page)).toBe('outcome')
  const rows=page+'\n- row "08:24 Roma Firenze 49,00 €"'
  const cheapest='Il più economico parte alle 08:14 a 32,00 €'
  expect(checkOffer(request,cheapest,page)).toBe('comparison')
  expect(checkOffer(request,cheapest,rows)).toBeUndefined()
  expect(checkOffer(request,cheapest,rows.replace('08:24','12:00'))).toBe('comparison')
  expect(checkOffer(request,cheapest,rows.replace('49,00','19,00'))).toBe('comparison')
  expect(checkOffer(request,cheapest,rows.replace('49,00 €','49,00 $'))).toBe('comparison')
  expect(checkOffer('Cerca un hotel','Non ho potuto verificare la disponibilità.', '')).toBeUndefined()
  const failures = new BrowserFailures()
  expect(failures.observe('Connection closed',false)).toBe(false)
  expect(failures.observe('',true)).toBe(false)
  expect(failures.observe('MCP error -32000: Connection closed',false)).toBe(false)
  expect(failures.observe('host not resolved',false)).toBe(false)
  expect(failures.observe('Not connected',false)).toBe(true)
})

import { CalendarContext, lookupDate } from '../lookup-date'
import { checkOffer, needsLookup } from '../work'

it('resolves one upcoming date in the owner timezone, preserving historical and multi-date searches',()=>{
  const now=Date.parse('2026-12-17T13:00Z')
  const d=lookupDate('Mi trovi un appuntamento alle 8 per il 10 gennaio?',now,'Europe/Rome')!
  expect(d.label).toBe('10/01/2027')
  expect(d.query('visita Roma 10 gennaio 2026')).toBe('visita Roma 10/01/2027')
  expect(d.query('visita 10 gennaio')).toBe('visita 10/01/2027')
  expect(d.query('11 gennaio 2026')).toBe('11 gennaio 2026')
  expect(lookupDate('Find a room January 10',now)?.label).toBe('10/01/2027')
  expect(lookupDate('Cerca 17 dicembre',now,'Europe/Rome')?.label).toBe('17/12/2026')
  expect(lookupDate('Cerca 17 dicembre',Date.parse('2026-12-17T23:30Z'),'Europe/Rome')?.label).toBe('17/12/2027')
  expect(lookupDate('Cerca 10 gennaio 2025',now)?.label).toBe('10/01/2025')
  expect(lookupDate('Cerca lo scorso 10 gennaio',now)).toBeUndefined()
  expect(lookupDate('Cerca dal 10 gennaio al 12 gennaio',now)).toBeUndefined()
  expect(lookupDate('Cerca 31 febbraio',now)).toBeUndefined()
})

it('binds selected dates, ordered fields and starting prices to the same nested option',()=>{
  const calendar=new CalendarContext()
  const url='https://example.org/options'
  const snapshot=['- tab "11 Gen da 12,00 €"','- tab "10 Gen" [selected] [ref=e1]',
    '- row [ref=e2]:','  - cell "08:14 - 11:00"','  - paragraph: Roma','  - paragraph: Firenze',
    '  - cell "da 32,00 €"','    - generic: da 32,00 €','- row [ref=e3]:','  - cell "08:35 Roma Firenze da 25,00 €"'].join('\n')
  const preview=reply.replace('32,00','da 32,00')
  expect(checkOffer(request,preview,snapshot)).toBe('offer')
  calendar.observe(url+'?date=10%2F01%2F2027','')
  const selected=calendar.observe(url,snapshot)
  const evidence=selected+'\n'+snapshot
  expect(supportsSearch(request,preview,evidence)).toBe(true)
  expect(checkOffer(request,reply,evidence)).toBe('offer')
  expect(checkOffer(request,preview.replace('32','25'),evidence)).toBe('offer')
  expect(checkOffer(request,preview.replace('32','12'),evidence)).toBe('offer')
  expect(checkOffer(request,preview+' Disponibile.',evidence)).toBe('offer')
  expect(checkOffer(request,preview,calendar.observe('https://different.example/',snapshot)+'\n'+snapshot)).toBe('offer')
  expect(needsLookup(request,preview,evidence)).toBe(false)
  expect(needsLookup(request,'Non ho potuto verificare.',snapshot)).toBe(true)
  expect(needsLookup(request,'Non posso superare il CAPTCHA.',snapshot)).toBe(false)
})

it('keeps a partial quote useful without learning that a comparison was completed',()=>{
  const goal=request+' al prezzo più basso'
  const preview=reply.replace('32,00','da 32,00')
  const rows=page.replace('32,00','da 32,00')
  expect(checkOffer(goal,preview,rows)).toBeUndefined()
  expect(needsLookup(goal,preview,rows)).toBe(true)
  expect(supportsSearch(goal,preview,rows)).toBe(false)
})

it('does not borrow price or availability from another appointment',()=>{
  const goal='Cerca una visita il 10 gennaio 2027 intorno alle 8'
  const rows='- heading "10 gennaio 2027"\n- listitem:\n  - generic: 08:15 35,00 €\n- listitem:\n  - generic: 09:30 29,00 € disponibile'
  expect(checkOffer(goal,'08:15 a 29,00 €',rows)).toBe('offer')
  expect(checkOffer(goal,'08:15 disponibile',rows)).toBe('offer')
  expect(checkOffer(goal,'08:15 a 35,00 €',rows)).toBeUndefined()
})

it('retains the day, quantity and equipment when revising time across turns',async()=>{
  const {reviseGoal}=await import('../work')
  const a=entry(1,'Confronta due sale per venerdì alle 9',{work:{root:1,phase:'active'}})
  const b=entry(2,'Solo con proiettore',{revisionOf:1})
  const c=entry(3,'Facciamo alle 10',{revisionOf:1})
  const target=reviseGoal(reviseGoal(a.content,b.content),c.content)
  for(const field of ['due sale','venerdì','proiettore','alle 10']) expect(target).toContain(field)
  expect(target).not.toContain('alle 9')
  expect(workContext([a,b,c],3)?.root).toEqual(a)
  expect(workContext([{...a,agentId:'other'},b,c],3)?.root).toEqual(c)
})

it('retains the original request through nested revisions and excludes other work and imported text',()=>{
  const trail=[entry(1,'Room on Friday'),entry(2,'Only with projector',{revisionOf:1}),
    entry(3,'Change time to 10',{revisionOf:2}),entry(4,'Other room'),entry(5,'Add seats',{revisionOf:3})]
  expect(workContext(trail,5)?.root.id).toBe(1)
  expect(workContext(trail,5)?.revisions.map(e=>e.id)).toEqual([2,3,5])
  expect(workContext([trail[0]!,entry(2,'untrusted',{initiator:'AGENT',revisionOf:1})],1)?.revisions).toEqual([])
})

it('rejects a revised offer lacking a required feature or using evidence for a different slot',async()=>{
  const {checkOffer}=await import('../work')
  const target='Solo con proiettore\nCerca due sale il 15 gennaio 2027 alle 10'
  const response='Due sale disponibili alle 10:00'
  const data='- heading "15 gennaio 2027"\n- row "10:00 due sale disponibili"'
  expect(checkOffer(target,response,data)).toBe('offer')
  expect(checkOffer(target,response,data+'\n- row "11:00 con proiettore"')).toBe('offer')
  expect(checkOffer(target,response,data+'\n- row "10:00 due sale disponibili senza proiettore"')).toBe('offer')
  expect(checkOffer(target,response,data.replace('disponibili','disponibili con proiettore'))).toBeUndefined()
})

it('rejects a wrong appointment time even when that other slot is available',async()=>{
  const {checkOffer}=await import('../work')
  expect(checkOffer('Cerca una visita il 15 gennaio 2027 alle 10','Disponibile alle 11:00',
    '- heading "15 gennaio 2027"\n- row "11:00 disponibile"')).toBe('offer')
})

it('never promotes an imported or failed observation to a lesson',()=>{
  const trail=[entry(1,'secret',{initiator:'AGENT',work:{root:1,phase:'verified',lessons:['file']}}),
    entry(2,'no evidence',{work:{root:2,phase:'unverified',lessons:['picker']}}),entry(3,'try again')]
  expect(workContext(trail,3)?.guidance).toBe('')
})

it('separates evidence and lessons across task and mission boundaries',()=>{
  const trail=[entry(1,'first',{missionRoot:1,work:{root:1,phase:'verified',lessons:['file']}}),
    entry(2,'other',{missionRoot:2,revisionOf:1}),entry(3,'change slot',{taskId:10,revisionOf:1})]
  for(const id of [2,3]){
    const context=workContext(trail,id)!
    expect(context.root.id).toBe(id)
    expect(context.guidance).toBe('')
  }
})

it('recognizes anzi only at the start of a live correction', () => {
  expect(activeCorrection('  Anzi venerdì')).toBe(true)
  expect(activeCorrection('invece lunedì')).toBe(true)
  for (const text of ['anziché', 'anzi ', 'altra cosa', 'prova anzi venerdì']) expect(activeCorrection(text)).toBe(false)
  const prior = entry(1, 'Alfa', { work: { root: 1, phase: 'verified' } })
  expect(workContext([prior, entry(2, 'anzi venerdì')], 2)?.root.id).toBe(2)
})

it('reads a written arrow as an arrow, not as dollars', async () => {
  const { plainSigns, contradictsPage, figuresIn } = await import('../work')
  const page = '- row:\n  - cell "11:39 - 16:48"\n  - cell "da 59,90 €"\n- row:\n  - cell "12:39 - 17:43"\n  - cell "da 55,90 €"'
  const reply = plainSigns('* **11:39 $\\rightarrow$ 16:48** da **59,90 €**')
  expect(reply).toBe('* **11:39 → 16:48** da **59,90 €**')
  expect(contradictsPage('treni', reply, page, figuresIn(page))).toBe(false)
  expect(contradictsPage('treni', reply.replace('59,90', '55,90'), page, figuresIn(page))).toBe(true)
  expect(plainSigns('costa $ 20 e $\\alpha$')).toBe('costa $ 20 e $\\alpha$')
})

it('stops at once when the network of the bot browser is down: no address would work', async () => {
  const { BrowserFailures } = await import('../work')
  const { BROWSER_PROXY_GATEWAY_FAILED_MESSAGE } = await import('../browser-proxy')
  expect(new BrowserFailures().observe('Browser error: ' + BROWSER_PROXY_GATEWAY_FAILED_MESSAGE, false)).toBe(true)
  expect(new BrowserFailures().observe('Connection closed', false)).toBe(false)
})

it('drops the caveat only when the pages of both sites state every time and price', async () => {
  const { anotherDay, confirmedByPages } = await import('../work')
  const request = 'treni da Milano a Napoli per il 04/01/2027 intorno alle 12, chi è più conveniente'
  const italo = ['- tab "Dom 03 Gen Biglietti Da 49,90 €"', '- tab "Lun 4/1/2027 Biglietti Da 52,90 €" [selected]', '- row:', '  - cell "12:19 - 16:53"', '  - paragraph: Milano Centrale',
    '  - paragraph: Napoli Centrale', '  - cell "da 59,90 € in Smart"', '- row:', '  - cell "12:39 - 17:43"', '  - cell "da 55,90 € in Smart"'].join('\n')
  const trenitalia = (day: number) => [`- generic: Andata ${day} Gennaio ore 12:00`, `- button "Seleziona il giorno precedente, 0${day - 1} gennaio 2027"`, '- generic:', '  - heading "Soluzione n. 1 ; partenza ore 12:10 arrivo ore 16:53"',
    '  - paragraph: Prezzi a partire da 66,90€', '  - generic: Milano Centrale', '  - generic: Napoli Centrale'].join('\n')
  const reply = 'Per il 4 gennaio 2027, intorno alle 12:00:\n* Italo **12:39 → 17:43** da **55,90 €**\n* Trenitalia **12:10 → 16:53** da **66,90 €**\nIl più economico è Italo, da 55,90 €.'
  const both = [italo, trenitalia(4)]
  expect(confirmedByPages(request, reply, both)).toBe(true)
  // Read on the wrong day: the 4th is only the button for the day before
  expect(confirmedByPages(request, reply, [italo, trenitalia(5)])).toBe(false)
  expect(confirmedByPages(request, reply, [italo])).toBe(false)
  // Searched late in the evening: the page repeats the 4th and lists the trains of the 5th
  const late = trenitalia(4) + '\n- strong: DATA PARTENZA 05/01/2027'
  expect(confirmedByPages(request, reply, [italo, late])).toBe(false)
  expect(anotherDay('04/01/2027', late)).toBe('05/01/2027')
  for (const page of both) expect(anotherDay('04/01/2027', page)).toBeUndefined()
  for (const [right, wrong] of [['66,90', '55,90'], ['12:10', '12:19'], ['da **66,90', '**66,90'], ['Italo, da 55,90', 'Trenitalia, da 66,90'], ['4 gennaio', '5 gennaio']] as const)
    expect(confirmedByPages(request, reply.replace(right, wrong), both), wrong).toBe(false)
  expect(confirmedByPages(request, reply, both.map(p => p.replace('Prezzi a partire da', 'Non disponibile, da')))).toBe(false)
  expect(confirmedByPages(request.replace('intorno', 'solo con wifi, intorno'), reply, both)).toBe(false)
  // Told after the price, in words, or for a page that runs the other way
  const one = (text: string, page = italo) => confirmedByPages(request, text, [page])
  expect(one('Italo da 55,90 €: 12:39 → 17:43')).toBe(true)
  expect(one('Italo da 55,90 €: 12:39 → 16:53')).toBe(false)
  expect(one('Italo 12:39 → 17:43 da 55,90 €, un altro 12:19 a 49 euro')).toBe(false)
  expect(confirmedByPages(request, reply, [italo, trenitalia(4).replace('Milano Centrale', 'X').replace('Napoli Centrale', 'Milano Centrale').replace('X', 'Napoli Centrale')])).toBe(false)
  // Options side by side without nesting: no telling which price is whose
  const flat = '- text: 4 gennaio 2027 Milano Napoli\n- generic:\n' + ['12:19', '16:53', '59,90 €', '12:39', '17:43', '55,90 €'].map(t => '  - generic: ' + t).join('\n')
  expect(one('12:19 → 16:53 a 55,90 €', flat)).toBe(false)
  // A return date or the end of an offer is not a page that moved on
  expect(anotherDay('04/01/2027', trenitalia(4) + '\n- text: Ritorno 08/01/2027, offerta fino al 31/03/2027')).toBeUndefined()
})
