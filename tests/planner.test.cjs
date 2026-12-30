const fs=require('fs'),vm=require('vm'),assert=require('assert');
const path=require('path');const h=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8'),p=require('../planner.js');
const scripts=[...h.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(x=>x[1]);
const data=scripts.filter(x=>x.includes('const EXAM_META')||/^\s*EXAM_BANK\[/.test(x)).join('\n');
const j=scripts.find(x=>x.includes('function buildCurriculum'));
const concept=j.slice(j.indexOf("const CONCEPT_BANK"),j.indexOf("const CHEAT_SHEETS"));
const {questions,concepts}=new Function(data+'\n'+concept+'\nreturn {questions:Object.entries(EXAM_BANK).flatMap(([session,qs])=>qs.map(q=>({...q,session,key:session+"-"+q.n}))),concepts:CONCEPT_BANK};')();
assert.equal(questions.length,2000);assert.equal(concepts.length,88);
const start='2027-01-04',date=n=>new Date(Date.parse(start)+n*86400000).toISOString().slice(0,10);
let checks=0, example=null;
for(const span of [0,1,3,7,14,30,50,90])for(const wk of [0,30,60,120,180])for(const state of ['new','weak','mostly'])for(const goal of ['quick','safe','full']){
 const records={},conceptDone={}; if(state==='weak'){questions.filter(q=>q.subj===3).slice(0,30).forEach(q=>records[q.key]={ans:(q.ans+1)%4,ts:1});}
 if(state==='mostly'){questions.slice(0,1900).forEach(q=>records[q.key]={ans:q.ans,ts:1});concepts.slice(0,80).forEach(c=>conceptDone[c.id]=true)}
 const result=p.generate({start,target:date(span),settings:{weekday:wk,weekend:wk,excluded:[date(2)],goal},questions,concepts,records,conceptDone});
 const counts={},keys=new Set(),newKeys=new Set(),conceptIds=new Set();let total=0;
 for(const t of result.tasks){assert(t.ymd>=start&&t.ymd<date(span));assert(t.ymd!==date(2));assert(!keys.has(t.itemKey));keys.add(t.itemKey);counts[t.ymd]=(counts[t.ymd]||0)+t.minutes;total+=t.minutes;assert(counts[t.ymd]<=wk);
  if(t.action.tab==='exam')assert.equal(t.minutes,150);
  if(t.action.kind==='new')for(const key of t.action.keys){assert(!newKeys.has(key));assert(!records[key]);newKeys.add(key)}
  if(t.action.ids)for(const id of t.action.ids){assert(!conceptIds.has(id));assert(!conceptDone[id]);conceptIds.add(id)}
 }
 assert.equal(total,result.analysis.planned);if(state==='weak')assert(result.analysis.stat[2].risk);
 if(span===14&&wk===120&&state==='new'&&goal==='safe')example=result;
 checks++;
}
console.log({checks,example:{tasks:example.tasks.length,analysis:example.analysis,first:example.tasks.slice(0,4).map(t=>[t.ymd,t.title,t.minutes])}});

const baseline=p.generate({start,target:date(14),settings:{weekday:120,weekend:180},questions,concepts});
assert(baseline.analysis.mockCount>=1);
const mock=baseline.tasks.find(t=>t.action.tab==="exam");
assert(mock.minutes===150);
assert(baseline.tasks.filter(t=>t.action.kind==="new").every(t=>t.action.keys.every(k=>!k.startsWith(mock.action.exam+"-"))));
const done=baseline.tasks[0];
const again=p.generate({start,target:date(14),settings:{weekday:60,weekend:180},questions,concepts,previous:[done]});
assert(again.tasks.some(t=>t.itemKey===done.itemKey));
assert.equal(new Set(again.tasks.map(t=>t.itemKey)).size,again.tasks.length);
console.log("mixed weekday/weekend, holdout, replan completion: PASS");
