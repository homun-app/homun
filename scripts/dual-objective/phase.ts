// Disposable probe (not part of permanent typecheck).
// Run as three separate vitest processes with PHASE=1|2|3 and CASE=<dir under $HOMUN_BUILD_ROOT/dual-case>.
import {it,expect} from 'vitest';
import {existsSync,readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {modelloFinto} from '../../../scripts/lib/modello-finto.mjs';
import {createAgent,updateAgent,db,setDataDir,setSetting} from '../../main/store/db';
import {createGroup,addGroupMessage} from '../../main/store/groups';
import {missionCommand,teamMissions} from '../../main/store/missions';
import {JobWorker} from '../worker';
import {makeJobRunner} from '../run-job';
import {listJobs} from '../../main/store/jobs';

const phase=Number(process.env.PHASE||0);
const dir=process.env.CASE||'';
const buildRoot=process.env.HOMUN_BUILD_ROOT||'';

const pick=(m:any)=>({state:m?.state,version:m?.version,cost:m?.cost,calls:m?.calls,unknown:m?.unknown,result:m?.result});

it('keeps two concurrent missions on one group separate (phase '+phase+')',async()=>{
  expect([1,2,3]).toContain(phase);
  expect(buildRoot).toBeTruthy();
  const base=resolve(buildRoot,'dual-case');
  expect(resolve(dir)).toBe(base);
  expect(existsSync(dir)).toBe(true);
  if(phase===1){
    expect(readdirSync(dir)).toEqual([]);
  }else{
    expect(existsSync(join(dir,'state.json'))).toBe(true);
  }

  setDataDir(dir);
  const prompts:any[]=[];
  const model:any=modelloFinto({inspectMessages:(m:any[])=>{
    prompts.push(m);
    const lastUser=[...m].reverse().find((x:any)=>x.role==='user');
    const userText=lastUser?JSON.stringify(lastUser.content):'';
    const isBeta=phase===1&&userText.includes('BETA_032');
    const last=m[m.length-1];
    if(last&&last.role==='tool'){
      model.script.push({toolCalls:[{name:'pass',args:{}}]});
    }else{
      const result=(isBeta?'BETA_032 [SRC_B032]':'ALFA_032 [SRC_A032]')+(phase===2?' Revised':' Draft');
      model.script.push({toolCalls:[{name:'post_to_group',args:{text:'FINAL: '+result}}]});
    }
  }});
  model.mode='tools';
  const port=await model.avvia();
  setSetting('providers',[{id:'offline',kind:'openai-compatible',enabled:true,name:'Offline',apiKey:'fixture',baseUrl:'http://127.0.0.1:'+port+'/v1'}]);
  const worker=new JobWorker(db(),{now:Date.now,runJob:makeJobRunner(db())},()=>{});
  const drain=async()=>{for(let i=0;i<5;i++){worker.tick();await worker.drain();}};

  try{
    if(phase===1){
      const agent=createAgent('Chief','Coordinator');
      updateAgent(agent.id,{providerId:'offline',model:'fake'});
      const {id}=createGroup('Studio','',agent.id,[],agent.id) as any;
      const info=(root:number)=>teamMissions(id).get(root)!;
      const start=(objective:string,citation:string)=>missionCommand(id,{action:'start',objective,criteria:['COST_'+objective,'Draft'],citation,plan:'Check sources'}) as unknown as number;
      const a=start('ALFA_032','SRC_A032');
      const b=start('BETA_032','SRC_B032');
      addGroupMessage({groupId:id,authorKind:'user',authorId:null,authorName:'user',text:'CHAT_032'});
      await drain();
      expect(info(a).state).toBe('review');
      expect(info(b).state).toBe('review');
      const texts=prompts.map(p=>JSON.stringify(p));
      expect(texts.length).toBeGreaterThan(0);
      const alfaTexts=texts.filter(t=>!t.includes('BETA_032'));
      const betaTexts=texts.filter(t=>t.includes('BETA_032'));
      expect(alfaTexts.length).toBeGreaterThan(0);
      expect(betaTexts.length).toBeGreaterThan(0);
      for(const t of alfaTexts){
        expect(t).toContain('ALFA_032');
        expect(t).toContain('SRC_A032');
        expect(t).not.toContain('BETA_032');
        expect(t).not.toContain('SRC_B032');
        expect(t).not.toContain('CHAT_032');
      }
      for(const t of betaTexts){
        expect(t).toContain('BETA_032');
        expect(t).toContain('SRC_B032');
        expect(t).not.toContain('ALFA_032');
        expect(t).not.toContain('SRC_A032');
        expect(t).not.toContain('CHAT_032');
      }
      const betaSnap=pick(info(b));
      const alfaVersion=info(a).version;
      writeFileSync(join(dir,'state.json'),JSON.stringify({phase:1,group:id,agent:agent.id,alfa:a,beta:b,alfaVersion,betaSnap},null,2));
      console.log('phase1 diagnostics '+JSON.stringify({group:id,alfa:{root:a,state:info(a).state,version:alfaVersion,cost:info(a).cost,calls:info(a).calls},beta:{root:b,state:info(b).state,version:info(b).version,cost:info(b).cost,calls:info(b).calls},requests:{total:prompts.length,alfa:alfaTexts.length,beta:betaTexts.length}}));
    }

    if(phase===2){
      const state=JSON.parse(readFileSync(join(dir,'state.json'),'utf8'));
      const id=state.group;
      const a=state.alfa;
      const b=state.beta;
      const info=(root:number)=>teamMissions(id).get(root)!;
      expect(pick(info(b))).toEqual(state.betaSnap);
      addGroupMessage({groupId:id,rootId:a,authorKind:'agent',authorId:state.agent,authorName:'Chief',text:'ALATE_032 [SRC_A032]',summary:true});
      expect(()=>missionCommand(id,{action:'revise',root:a,targets:[1],checked:[true,false],version:state.alfaVersion,feedback:'FIX_032',plan:'Recheck source'})).toThrow();
      const revised=missionCommand(id,{action:'revise',root:a,targets:[1],checked:[true,false],version:info(a).version,feedback:'FIX_032',plan:'Recheck source'}) as unknown as number;
      await drain();
      expect(info(revised).state).toBe('review');
      const texts=prompts.map(p=>JSON.stringify(p));
      expect(texts.length).toBeGreaterThan(0);
      for(const t of texts){
        expect(t).not.toContain('BETA_032');
        expect(t).not.toContain('SRC_B032');
        expect(t).not.toContain('CHAT_032');
      }
      const fixTexts=texts.filter(t=>t.includes('FIX_032'));
      expect(fixTexts.length).toBeGreaterThan(0);
      for(const t of fixTexts){
        expect(t).toContain('ALATE_032');
        expect(t).toContain('COST_ALFA_032');
        expect(t).toContain('SRC_A032');
      }
      expect(pick(info(b))).toEqual(state.betaSnap);
      const alfaSnap=pick(info(revised));
      writeFileSync(join(dir,'state.json'),JSON.stringify({...state,phase:2,revised,alfaSnap,calls:info(revised).calls,requests:prompts.length},null,2));
      console.log('phase2 diagnostics '+JSON.stringify({revised,state:info(revised).state,version:info(revised).version,cost:info(revised).cost,calls:info(revised).calls,requests:prompts.length,betaUnchanged:true}));
    }

    if(phase===3){
      const state=JSON.parse(readFileSync(join(dir,'state.json'),'utf8'));
      const info=(root:number)=>teamMissions(state.group).get(root)!;
      await drain();
      expect(prompts).toHaveLength(0);
      expect(pick(info(state.beta))).toEqual(state.betaSnap);
      expect(pick(info(state.revised))).toEqual(state.alfaSnap);
      const jobs=listJobs(db()) as any[];
      expect(jobs.length).toBeGreaterThan(0);
      for(const j of jobs){
        expect(j.status??j.state).toBe('done');
      }
      console.log('phase3 diagnostics '+JSON.stringify({jobs:jobs.length,requests:prompts.length,betaUnchanged:true,alfaUnchanged:true}));
    }
  }finally{
    if(existsSync(dir))writeFileSync(join(dir,'prompts-phase'+phase+'.json'),JSON.stringify(prompts,null,2));
    model.chiudi();
    db().close();
  }
});
