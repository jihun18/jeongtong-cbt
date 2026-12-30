/* Offline, deterministic study-plan generator. Inputs are snapshots, not live mutable app state. */
(function(root) {
  "use strict";
  const DAY = 86400000;
  const CORE = ["2027-c01","2026-s02","2026-s01","2023-02","2023-01","2025-s02","2025-s01","2024-s01","2022-04","2022-02","2022-01"];
  const clamp = (v, fallback, min, max) => Number.isFinite(Number(v)) && String(v).trim() !== "" ? Math.max(min, Math.min(max, Math.round(Number(v)))) : fallback;
  function validDate(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const d = new Date(s+"T00:00:00Z");
    return !isNaN(d) && d.toISOString().slice(0,10) === s;
  }
  const offset = (s,n) => new Date(Date.parse(s+"T00:00:00Z")+n*DAY).toISOString().slice(0,10);
  function settings(s={}) {
    return { weekday:clamp(s.weekday,120,0,480), weekend:clamp(s.weekend,180,0,480),
      level:["beginner","basic","review"].includes(s.level)?s.level:"basic",
      goal:["quick","safe","full"].includes(s.goal)?s.goal:"safe",
      excluded:[...new Set((Array.isArray(s.excluded)?s.excluded:[]).filter(validDate))].sort() };
  }
  function generate({start, target, settings:raw, questions, concepts, records={}, conceptDone={}, bookmarks={}, exams=[], previous=[]}) {
    if (!validDate(start)||!validDate(target)||target<start) throw Error("시험 날짜를 확인해 주세요.");
    const cfg=settings(raw), span=Math.round((Date.parse(target)-Date.parse(start))/DAY);
    if(span>366) throw Error("시험일은 366일 이내로 설정해 주세요.");
    const days=Array.from({length:span},(_,i)=>offset(start,i)).filter(d=>!cfg.excluded.includes(d)).map(d=>{
      const wd=new Date(d+"T00:00:00Z").getUTCDay();
      return {date:d,cap:wd===0||wd===6?cfg.weekend:cfg.weekday,left:wd===0||wd===6?cfg.weekend:cfg.weekday,groups:new Map()};
    }).filter(d=>d.cap>0);
    const qByKey=new Map(questions.map(q=>[q.key,q]));
    const known=r=>r&&r.ans!==undefined&&r.ans!==null;
    const ok=(q,r)=>known(r)&&(Array.isArray(q.ansList)?q.ansList.includes(r.ans):q.ans===r.ans);
    const stat=Array.from({length:5},(_,i)=>{
      const subj=i+1, qs=questions.filter(q=>q.subj===subj), answered=qs.filter(q=>known(records[q.key]));
      const correct=answered.filter(q=>ok(q,records[q.key])).length;
      const acc=(correct+7)/(answered.length+10);
      const latest=exams[0], latestAnswers=latest&&Array.isArray(latest.answers)?latest.answers:null;
      const mock=latestAnswers?questions.filter(q=>q.session===latest.session&&q.subj===subj):[];
      const mockScore=mock.length?100*mock.filter(q=>ok(q,{ans:latestAnswers[q.n-1]})).length/mock.length:null;
      const risk=(answered.length>=10&&correct/answered.length<0.4)||(mockScore!==null&&mockScore<40);
      return {subj,answered:answered.length,accuracy:answered.length?Math.round(correct/answered.length*100):null,mockScore,risk,
        weight:1+(1-acc)*1.4+(risk?1.2:0)+(mockScore!==null?(100-mockScore)/160:0)};
    });
    const preserved=previous.filter(t=>t&&t.itemKey&&t.action&&t.ymd<target);
    const completedNew=new Set(preserved.filter(t=>t.action.kind==="new").flatMap(t=>t.action.keys||[]));
    const completedConcept=new Set(preserved.flatMap(t=>t.action.ids||[]));
    const mockDone=new Set([...exams.map(e=>e.session),...preserved.filter(t=>t.action.tab==="exam").map(t=>t.action.exam)]);
    const tasks=[], reserved=new Set();
    const preservedKeys=new Set(preserved.map(t=>t.itemKey));
    const capacity=days.reduce((a,d)=>a+d.cap,0);
    const questionMin=q=> /계산|구하시오|얼마|\[dB\]|<tex>|\[Hz\]|\[bps\]/.test(q.q||"")?3:cfg.level==="beginner"?2:cfg.level==="review"?1:2;
    const cMin=cfg.level==="beginner"?5:cfg.level==="review"?3:4;
    const targetMock=cfg.goal==="quick"?1:days.length>=21?2:1;
    // Hold out the least-seen recent complete sets. Place full exams in the latter half only.
    const mockCandidates=["2026-s02","2023-02","2026-s01","2025-s02","2023-01"].filter(s=>!mockDone.has(s)&&questions.filter(q=>q.session===s).length===100)
      .sort((a,b)=>questions.filter(q=>q.session===a&&known(records[q.key])).length-questions.filter(q=>q.session===b&&known(records[q.key])).length);
    if(days.length>=2&&capacity>=300){
      const slots=days.map((d,i)=>({d,i})).filter(x=>x.i>=Math.floor(days.length/2)&&x.d.cap>=150).reverse();
      for(let m=0;m<targetMock&&m<mockCandidates.length;m++){
        const pos=slots.findIndex(x=>!tasks.some(t=>t.action.tab==="exam"&&Math.abs(Date.parse(t.ymd)-Date.parse(x.d.date))<3*DAY));
        if(pos<0)break;
        const {d}=slots.splice(pos,1)[0],exam=mockCandidates[m];
        reserved.add(exam);d.left-=150;
        tasks.push({ymd:d.date,minutes:150,phase:"실전",title:"150분 실전 모의고사",desc:exam+" · 과락 및 시간 배분 진단",itemKey:"exam:"+exam,action:{tab:"exam",exam}});
      }
    }
    const skippedOld=cfg.goal==="quick"?questions.filter(q=>!CORE.includes(q.session)&&!known(records[q.key])&&!completedNew.has(q.key)).length:0;
    const queues=stat.map(s=>{
      const sub=s.subj;
      const cq=concepts.filter(c=>c.subj===sub&&!conceptDone[c.id]&&!completedConcept.has(c.id)).slice();
      const nq=questions.filter(q=>q.subj===sub&&!known(records[q.key])&&!completedNew.has(q.key)&&!reserved.has(q.session)&&(cfg.goal!=="quick"||CORE.includes(q.session))).sort((a,b)=>{
        const ai=CORE.indexOf(a.session),bi=CORE.indexOf(b.session);
        return (ai<0?99:ai)-(bi<0?99:bi)||b.session.localeCompare(a.session)||a.n-b.n;
      });
      const rq=questions.filter(q=>q.subj===sub&&!reserved.has(q.session)&&known(records[q.key])&&!ok(q,records[q.key])).sort((a,b)=>
        Number(!!bookmarks[b.key])-Number(!!bookmarks[a.key])||(records[a.key].ts||0)-(records[b.key].ts||0));
      return {sub,cq,nq,rq,used:0,weight:s.weight};
    });
    const due=[];
    function add(d,kind,q,min,sub,cycle="") {
      const group=kind+":"+sub+":"+cycle;
      if(!d.groups.has(group))d.groups.set(group,{kind,sub,cycle,ids:[],minutes:0});
      const g=d.groups.get(group);g.ids.push(kind==="concept"?q.id:q.key);g.minutes+=min;d.left-=min;
    }
    for(let di=0;di<days.length;di++){
      const d=days[di],final=di>=Math.max(0,days.length-2),ratio=di/Math.max(1,days.length);
      const active=days.length<7?queues:queues.filter(x=>x.cq.length||x.nq.length||x.rq.length).sort((a,b)=>a.used/a.weight-b.used/b.weight||a.sub-b.sub).slice(0,3);
      // A short final cheat-sheet session, not a full mock on an undersized day.
      if(di===days.length-1&&d.left>=15){
        d.left-=15;tasks.push({ymd:d.date,minutes:15,phase:"마무리",title:"치트시트 핵심 복습",desc:"공식·법령·혼동 개념 최종 점검",itemKey:"cheat:"+target,action:{tab:"summary",cSubj:"all",kind:"cheat"}});
      }
      let reviewBudget=Math.min(d.left,Math.floor(d.cap*(final?0.4:0.22)));
      for(const entry of due.filter(x=>!x.used&&x.day<=di)){
        if(reviewBudget<2||d.left<2)break;
        add(d,"review",entry.q,2,entry.q.subj,entry.cycle);entry.used=true;reviewBudget-=2;
      }
      while(reviewBudget>=2&&d.left>=2){
        const s=queues.filter(x=>x.rq.length).sort((a,b)=>a.used/a.weight-b.used/b.weight||a.sub-b.sub)[0];if(!s)break;
        const q=s.rq.shift();add(d,"wrong",q,2,s.sub);s.used+=2;reviewBudget-=2;
        due.push({q,day:di+3,cycle:"wrong2",used:false});
      }
      let conceptBudget=Math.floor(d.left*(ratio<0.35?(cfg.goal==="quick"?0.25:cfg.level==="beginner"||cfg.goal==="full"?0.6:0.4):ratio<0.7?0.22:0.08));
      const possible=()=>{const rank=(a,b)=>a.used/a.weight-b.used/b.weight||a.sub-b.sub;return [...active.slice().sort(rank),...queues.filter(x=>!active.includes(x)).sort(rank)];};
      while(d.left>=Math.min(cMin,2)){
        let pick=null,kind="",min=0;
        const order=possible();
        if(conceptBudget>=cMin&&d.left>=cMin)pick=order.find(s=>s.cq.length),kind="concept",min=cMin;
        if(!pick){pick=order.find(s=>s.nq.length&&questionMin(s.nq[0])<=d.left);kind="new";min=pick?questionMin(pick.nq[0]):0;}
        if(!pick&&d.left>=2){pick=order.find(s=>s.rq.length);kind="wrong";min=2;}
        if(!pick&&d.left>=cMin){pick=order.find(s=>s.cq.length);kind="concept";min=cMin;}
        if(!pick)break;
        const q=(kind==="concept"?pick.cq:kind==="new"?pick.nq:pick.rq).shift();
        add(d,kind,q,min,pick.sub);pick.used+=min;
        if(kind==="concept")conceptBudget-=min;
        if(kind==="wrong"||(kind==="new"&&pick.nq.length%5===0))due.push({q,day:di+3,cycle:kind==="new"?"new2":"wrong2",used:false});
      }
      for(const g of d.groups.values()){
        const ids=g.ids, isConcept=g.kind==="concept", count=ids.length;
        const labels={concept:"개념 학습",new:"미풀이 핵심 문제",wrong:"취약 오답 복습",review:"간격 반복 복습"};
        tasks.push({ymd:d.date,minutes:g.minutes,phase:labels[g.kind],title:g.sub+"과목 · "+labels[g.kind]+" "+count+(isConcept?"장":"문항"),
          desc:(stat[g.sub-1].risk?"과락 위험 우선 · ":"")+(g.kind==="new"?"현행 보충·최신/개편 기출 우선":g.kind==="review"?"이전 학습 3일 이후 반복":"개인 학습 기록 기준"),
          itemKey:"adaptive:"+g.kind+":"+g.cycle+":"+ids.slice().sort().join(","),
          action:isConcept?{tab:"summary",cSubj:String(g.sub),ids,kind:g.kind}:{tab:"practice",exam:"all",subj:String(g.sub),status:"all",keys:ids,kind:g.kind}});
      }
    }
    const phaseOrder=t=>t.action.kind==="concept"?0:t.action.kind==="new"?1:t.action.tab==="exam"?2:t.action.kind==="cheat"?4:3;
    const uniqueKeys=new Set(preservedKeys);
    for(const t of tasks){const base=t.itemKey;let n=1;while(uniqueKeys.has(t.itemKey))t.itemKey=base+":repeat:"+n++;uniqueKeys.add(t.itemKey);}
    tasks.sort((a,b)=>a.ymd.localeCompare(b.ymd)||phaseOrder(a)-phaseOrder(b)||a.itemKey.localeCompare(b.itemKey));
    const planned=tasks.reduce((a,t)=>a+t.minutes,0);
    return {version:1,generatedAt:Date.now(),settings:cfg,tasks:[...preserved,...tasks].sort((a,b)=>a.ymd.localeCompare(b.ymd)||phaseOrder(a)-phaseOrder(b)),analysis:{
      stat,capacity,planned,availableDays:days.length,remainingConcept:queues.reduce((a,s)=>a+s.cq.length,0),
      remainingQuestions:queues.reduce((a,s)=>a+s.nq.length,0)+skippedOld,skippedOld,remainingWrong:queues.reduce((a,s)=>a+s.rq.length,0),
      mockCount:tasks.filter(t=>t.action.tab==="exam").length,holdout:[...reserved],unscheduledReview:due.filter(x=>!x.used).length
    }};
  }
  const api={generate,settings,validDate};
  if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.ICPlanner=api;
})(typeof globalThis!=="undefined"?globalThis:this);
