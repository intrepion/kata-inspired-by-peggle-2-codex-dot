const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function boot({ missing, noCanvas = false } = {}) {
  const nodes = new Map(), dashes = [], sounds = [], glows = [];
  const ctx = new Proxy({ createLinearGradient() { return { addColorStop() {} }; }, setLineDash(v) { if(v.length) dashes.push([...v]); } }, {
    get: (o,k) => o[k] ?? (() => {}),
    set(o,k,v) { if(k==='shadowBlur' && v===20)glows.push(o.shadowColor); o[k]=v; return true; },
  });
  class AudioContext {
    currentTime = 1;
    destination = {};
    createGain() {
      return {gain:{setValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){}};
    }
    createOscillator() {
      return {frequency:{value:0},connect:gain=>gain,start(){},stop(t){sounds.push([this.frequency.value,t]);}};
    }
  }
  function element(name) {
    if (!nodes.has(name)) nodes.set(name, {
      style: {}, hidden: false, events: {}, classList: { add() {}, remove() {} },
      addEventListener(k,f) { (this.events[k] ??= []).push(f); },
      emit(k,e={}) { for (const f of this.events[k] ?? []) f({preventDefault(){},...e}); },
      getContext() { return noCanvas ? null : ctx; },
      getBoundingClientRect() { return {left:0,top:0,width:720,height:760}; }
    });
    return nodes.get(name);
  }
  let next;
  const win = element('window');
  const context = vm.createContext({ document: {querySelector:name=>name===missing ? null : element(name)}, window:win, AudioContext, requestAnimationFrame(f){next=f;} });
  vm.runInContext(fs.readFileSync('game.js','utf8'),context);
  return { win, element, dashes, glows, sounds, run:s=>vm.runInContext(s,context), frame(t){next(t);} };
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

test('startup identifies a missing game element or unavailable 2D canvas',()=>{
  assert.throws(()=>boot({missing:'#game'}),/Missing Peglight element: #game/);
  assert.throws(()=>boot({noCanvas:true}),/2D canvas unavailable/);
});

test('pointer controls launch exactly one shot; mute suppresses subsequent sound',()=>{
  const {element,win,run,sounds}=boot();
  const canvas=element('#game');
  win.emit('keydown',{code:'Space'});
  canvas.emit('pointerdown',{clientX:680,clientY:150});
  assert.equal(run('phase'),'intro');
  assert.equal(run('balls'),10);
  assert.equal(run('angle'),0);

  element('#start').emit('click');
  canvas.emit('pointermove',{clientX:390,clientY:290});
  assert.ok(run('angle')>0);
  canvas.emit('pointerdown',{clientX:390,clientY:290});
  assert.equal(run('balls'),9);
  assert.deepEqual(sounds,[[440,1.09]]);
  const angle=run('angle');
  canvas.emit('pointerdown',{clientX:200,clientY:270});
  win.emit('keydown',{code:'Space'});
  assert.equal(run('angle'),angle);
  assert.equal(run('balls'),9);
  assert.equal(sounds.length,1);

  element('#sound').emit('click');
  assert.equal(element('#sound span').textContent,'Sound off');
  element('#restart').emit('click');
  win.emit('keydown',{code:'Space'});
  assert.equal(run('phase'),'flight');
  assert.equal(sounds.length,1);
  element('#sound').emit('click');
  assert.equal(element('#sound span').textContent,'Sound on');
  run('beep()');
  assert.deepEqual(sounds.at(-1),[400,1.09]);
});

test('a falling ball near the bucket grants one ball and clears the flight guide',()=>{
  const {element,run,dashes}=boot();
  element('#start').emit('click');
  run('endShot(true); update(1/60)');
  assert.equal(run('balls'),10);
  run('shoot(); pegs=[{x:60,y:165,r:10,type:"orange",hit:false,id:0}]; time=0; ball.x=360; ball.y=704; ball.vx=0; ball.vy=360;');
  run('ball.age=shotGuide.points.at(-1).step/240+1; draw();');
  assert.equal(dashes.length,0);
  run('update(1/60)');
  assert.equal(run('phase'),'aim');
  assert.equal(run('ball'),null);
  assert.equal(run('balls'),10);
  assert.equal(element('#balls').textContent,'10');
  assert.equal(run('popup'),'FREE BALL!');
  run('endShot(true)');
  assert.equal(run('balls'),10);
});

test('middle orange counts select their score tiers and a lit peg glows',()=>{
  for(const [orangeCount,expectedScore] of [[6,50],[10,30]]){
    const {element,run,glows,dashes}=boot();
    element('#start').emit('click');
    run(`pegs=[{x:90,y:165,r:10,type:"blue",hit:false,id:0},...Array.from({length:${orangeCount}},(_,i)=>({x:160+i*32,y:220,r:10,type:"orange",hit:false,id:i+1}))]; lightPeg(pegs[0]); draw();`);
    assert.equal(element('#shot').textContent,String(expectedScore));
    assert.deepEqual(glows,['#62b8ef']);
    const guides=dashes.length;
    run('drawGuide(null,false)');
    assert.equal(dashes.length,guides);
  }
});

test('an overlapping ball already moving away separates without reflecting again',()=>{
  const {run}=boot();
  run('globalThis.body={x:379-.5,y:200,vx:60,vy:0,r:9}; globalThis.overlap={x:360,y:200,r:10,type:"blue",hit:false,id:2};');
  assert.equal(run('physicsStep(body,0,[overlap])'),0);
  assert.equal(run('body.x'),379);
  assert.equal(run('body.vx'),60);
});
