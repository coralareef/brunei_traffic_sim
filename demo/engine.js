(function(root){
  'use strict';
  function rng(seed){let a=seed>>>0;return ()=>{a=(a+0x6D2B79F5)|0;let t=Math.imul(a^(a>>>15),1|a);t^=t+Math.imul(t^(t>>>7),61|t);return ((t^(t>>>14))>>>0)/4294967296;};}
  // Independent seeded arrivals on four straight-through approaches. One lane each.
  // A teaching model: infinite point queues, no turn movements, spillback or car-following.
  function create(seed=17,rates=[760,430,760,430],green=30){
    if(rates.length!==4||rates.some(x=>!Number.isFinite(x)||x<0||x>3600)||green<10||green>50)throw Error('Invalid settings');
    return {seed,rates:[...rates],green,t:0,rand:rng(seed),queues:[[],[],[],[]],arrivals:0,served:0,totalDelay:0,service:[0,0,0,0],maxQueue:0,lastServed:[],queueSeconds:0};
  }
  function phase(s){const c=s.t%66;return c<s.green?'NS':c<s.green+3?'ALL RED':c<63?'EW':'ALL RED';}
  function step(s){const p=phase(s);s.lastServed=[];for(let i=0;i<4;i++){
    if(s.rand()<s.rates[i]/3600){s.queues[i].push(s.t);s.arrivals++;}
    const q=s.queues[i];const open=(i%2===0?p==='NS':p==='EW');
    // 1800 veh/h per open lane (one every 2 seconds), no saved capacity during red or idle.
    if(open&&q.length){s.service[i]+=.5;if(s.service[i]>=1){s.service[i]-=1;s.totalDelay+=s.t-q.shift()+1;s.served++;s.lastServed.push(i);}}
    else s.service[i]=0;
  } s.t++;const n=s.queues.reduce((a,q)=>a+q.length,0);s.queueSeconds+=n;s.maxQueue=Math.max(s.maxQueue,n);return s;}
  function stats(s){return {seconds:s.t,arrivals:s.arrivals,served:s.served,queued:s.arrivals-s.served,meanServedWait:s.served?s.totalDelay/s.served:null,queueHours:s.queueSeconds/3600,maxQueue:s.maxQueue};}
  const api={create,step,stats,phase};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.MobilityDemo=api;
})(typeof globalThis!=='undefined'?globalThis:this);
