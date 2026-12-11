const test=require('node:test'),assert=require('node:assert/strict'),E=require('../demo/engine.js');
function run(g,seed=17,rates){let s=E.create(seed,rates,g);for(let t=0;t<3600;t++)E.step(s);return s;}
test('same seed and demand give same arrivals across interventions',()=>{assert.equal(run(30).arrivals,run(40).arrivals)});
test('conservation and nonnegative queues',()=>{for(let g of [10,30,40,50]){const s=run(g);assert.equal(s.arrivals,s.served+s.queues.reduce((n,q)=>n+q.length,0));assert.ok(s.queueSeconds>=0);assert.ok(s.totalDelay>=0)}});
test('deterministic replay',()=>assert.deepEqual(E.stats(run(30)),E.stats(run(30))));
test('zero demand stays empty',()=>{let s=run(30,17,[0,0,0,0]);assert.equal(s.arrivals,0);assert.equal(s.served,0);assert.equal(E.stats(s).meanServedWait,null)});
test('red phase prevents discharge',()=>{let s=E.create(17,[0,0,0,0],30);s.t=30;s.queues[0].push(0);s.queues[1].push(0);E.step(s);assert.equal(s.served,0)});
test('intervention changes outcomes',()=>assert.notDeepEqual(E.stats(run(30)),E.stats(run(40))));
