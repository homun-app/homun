import { DatabaseSync } from 'node:sqlite'
import { expect, it } from 'vitest'
import type { TranscriptEntry } from '../../../shared/types'
import { nestedField } from '../search-intent'
import { workContext, verifyWork, supportsSearch, operationalClaim } from '../work'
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
