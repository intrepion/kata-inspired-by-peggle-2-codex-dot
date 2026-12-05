const a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),os=require('node:os'),{execFileSync}=require('node:child_process');
const {chromium}=require('playwright'),ts=require('typescript');
const {createInstrumenter}=require('istanbul-lib-instrument');
const {createCoverageMap}=require('istanbul-lib-coverage');
const root=path.resolve(__dirname,'../..'),src=fs.readFileSync(path.join(root,'game.ts'),'utf8'),stock=fs.readFileSync(path.join(root,'game.js'),'utf8');
const i=createInstrumenter({esModules:false,parserPlugins:['typescript'],compact:false,coverageGlobalScope:'globalThis',coverageGlobalScopeFunc:false});
const emit=code=>ts.transpileModule(code,{fileName:'game.ts',compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None,strict:true}}).outputText;
a.equal(emit(src),stock);
const measuredJS=emit(i.instrumentSync(src,'game.ts'));
const baseline=JSON.parse(JSON.stringify(i.lastFileCoverage()));
function checkedMerge(map,c){
 for(const name of Object.keys(c)){
  a.equal(name,'game.ts');
  for(const key of ['statementMap','fnMap','branchMap'])a.deepEqual(c[name][key],baseline[key]);
 }
 map.merge(c);
}
function combinedReport(browser){
 const map=createCoverageMap({'game.ts':baseline}),work=fs.mkdtempSync(path.join(os.tmpdir(),'peglight-loopback-'));
 try{
  const tests=fs.readdirSync(path.join(root,'tests')).filter(name=>name.includes('test')&&!name.startsWith('.')).map(name=>path.join('tests',name));
  a.ok(tests.length);
  execFileSync(process.execPath,['--require','./scripts/coverage.cjs','--test',...tests],{cwd:root,env:{...process.env,PEGLIGHT_COVERAGE_DIR:work},stdio:'inherit',timeout:30000});
  let observed=false;
  for(const name of fs.readdirSync(work)){
   const collected=JSON.parse(fs.readFileSync(path.join(work,name),'utf8'));
   if(Object.keys(collected).length)observed=true;
   checkedMerge(map,collected);
  }
  a.ok(observed,'model and simulated DOM counters must be present');
  checkedMerge(map,browser);
  const {lines,branches}=map.getCoverageSummary().toJSON();
  console.log(JSON.stringify({scope:['game.ts'],lines,branches,browserOnly:false}));
 }finally{fs.rmSync(work,{recursive:true,force:true});}
}
const routes={'/':['text/html','index.html'],'/style.css':['text/css','style.css'],'/game.js':['text/javascript','game.js']};
(async()=>{
 for(const measured of [false,true]){
  const server=http.createServer((req,res)=>{
   const route=routes[new URL(req.url,'http://127.0.0.1').pathname];if(!route){res.writeHead(404).end();return}
   const [type,name]=route;
   res.writeHead(200,{'content-type':type,'cache-control':'no-store'}).end(name==='game.js'?(measured?measuredJS:stock):fs.readFileSync(path.join(root,name)));
  });
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  const url='http://127.0.0.1:'+server.address().port;
  let browser;
  try{
   browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE || undefined});
   const cx=await browser.newContext({viewport:{width:1280,height:1000},locale:'en-US',reducedMotion:'reduce'});
   await cx.route('**/*',r=>r.request().url().startsWith(url+'/')?r.continue():r.abort());
   const page=await cx.newPage();page.setDefaultTimeout(8000);
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(url);
   const canvas=page.locator('#game'),balls=page.locator('#balls');
   await page.keyboard.press('Space');a.equal(await balls.textContent(),'10');
   await page.locator('#sound').click();a.match(await page.locator('#sound').innerText(),/Sound off/);
   await page.locator('#start').click();a.ok(await page.locator('#overlay').isHidden());
   await page.waitForFunction(()=>document.querySelector('#game').getContext('2d').getImageData(350,65,1,1).data[3]>0);
   await page.keyboard.press('ArrowRight');await page.keyboard.press('Space');a.equal(await balls.textContent(),'9');
   await page.keyboard.press('Space');a.equal(await balls.textContent(),'9');
   await page.waitForFunction(()=>Number(document.querySelector('#score').textContent.replace(/,/g,''))>0,{},{timeout:12000});
   await page.locator('#restart').click();a.equal(await balls.textContent(),'10');a.equal(await page.locator('#score').textContent(),'0');a.equal(await page.locator('#orange').textContent(),'25');
   await canvas.click({position:{x:200,y:190}});a.equal(await balls.textContent(),'9');
   await page.locator('#sound').click();a.match(await page.locator('#sound').innerText(),/Sound on/);
   a.deepEqual(errors,[]);
   if(measured){
    const c=await page.evaluate(()=>JSON.parse(JSON.stringify(globalThis.__coverage__)));
    const baseline=JSON.parse(JSON.stringify(i.lastFileCoverage()));a.deepEqual(Object.keys(c),['game.ts']);
    for(const k of ['statementMap','fnMap','branchMap'])a.deepEqual(c['game.ts'][k],baseline[k]);
    combinedReport(c);
    const {lines,branches}=createCoverageMap(c).getCoverageSummary().toJSON();console.log(JSON.stringify({lines,branches,browserOnly:true}));
   }
   console.log((measured?'Instrumented':'Shipped')+' Peglight Party localhost: start gate, keyboard and pointer shots, shot-in-flight guard, score, reset and audio toggle passed.');
  }finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
 }
})().catch(e=>{console.error(e);process.exitCode=1;});
