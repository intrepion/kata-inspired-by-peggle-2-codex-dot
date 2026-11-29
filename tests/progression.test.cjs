const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function boot() {
  const nodes = new Map(), dashes = [];
  const ctx = new Proxy({ createLinearGradient() { return { addColorStop() {} }; }, setLineDash(v) { if(v.length) dashes.push([...v]); } }, { get: (o,k) => o[k] ?? (() => {}) });
  function element(name) {
    if (!nodes.has(name)) nodes.set(name, {
      style: {}, hidden: false, events: {}, classList: { add() {}, remove() {} },
      addEventListener(k,f) { (this.events[k] ??= []).push(f); },
      emit(k,e={}) { for (const f of this.events[k] ?? []) f({preventDefault(){},...e}); },
      getContext() { return ctx; },
      getBoundingClientRect() { return {left:0,top:0,width:720,height:760}; }
    });
    return nodes.get(name);
  }
  let next;
  const win = element('window');
  const context = vm.createContext({ document: {querySelector:element}, window:win, requestAnimationFrame(f){next=f;} });
  vm.runInContext(fs.readFileSync('game.js','utf8'),context);
  return { win, element, dashes, run:s=>vm.runInContext(s,context), frame(t){next(t);} };
}
test('launch, powered guide and stage completion preserve all three boards', () => {
  const {win,element,dashes,run,frame}=boot();
  element('#start').emit('click');
  frame(16);
  assert.deepEqual(dashes[0],[3,8]);
  win.emit('keydown',{key:'ArrowRight'});assert.ok(run('angle>0'));
  win.emit('keydown',{key:'ArrowLeft'});assert.equal(run('angle'),0);
  for(let level=0;level<3;level++) {
    assert.equal(run('level'),level);
    assert.equal(element('#orange').textContent,'25');
    run('pegs=[{x:360,y:165,r:10,type:"orange",hit:false,id:0}]; guide=2; angle=0;');
    win.emit('keydown',{code:'Space'});
    assert.equal(run('phase'),'flight');
    assert.equal(run('balls'),9);
    assert.equal(run('guide'),1);
    frame(32+17*level);assert.ok(dashes.some(([a])=>a===7));
    for(let i=0;i<1600&&run('ball!==null');i++)run('update(1/60)');
    assert.equal(run('phase'),'won');
    assert.match(element('#start').innerHTML,level===2?/PLAY AGAIN/:/NEXT STAGE/);
    element('#start').emit('click');
  }
  assert.equal(run('level'),0);assert.equal(run('score'),0);
});
test('an exhausted board offers retry, and restart restores the original counters',()=>{
  const {element,win,run}=boot();
  element('#start').emit('click');
  run('pegs=[{x:90,y:165,r:10,type:"orange",hit:false,id:0}]; balls=1; score=300;');
  win.emit('keydown',{code:'Space'});assert.equal(run('balls'),0);
  run('ball.y=H+30; update(1/60)');
  assert.equal(run('phase'),'lost');assert.match(element('#start').innerHTML,/TRY AGAIN/);
  element('#start').emit('click');assert.equal(run('phase'),'aim');assert.equal(run('score'),0);
  run('level=2; score=200;');element('#restart').emit('click');
  assert.equal(run('level'),0);assert.equal(element('#balls').textContent,'10');
});
