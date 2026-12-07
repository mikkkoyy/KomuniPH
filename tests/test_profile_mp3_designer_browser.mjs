import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import crypto from 'node:crypto';
import puppeteer from 'puppeteer';

const wait = ms => new Promise(r => setTimeout(r, ms));
const TMP = mkdtempSync(join(tmpdir(), 'komuniph-mp3-browser-'));
const PORT = 20000 + (process.pid % 1000);
const BASE = `http://127.0.0.1:${PORT}`;
const DB = join(TMP, 'browser.db');
const AUDIO_DIR = join(TMP, 'audio');
const BACKGROUND_DIR = join(TMP, 'backgrounds');

process.env.DATABASE_PATH = DB;
process.env.UPLOAD_CREATOR_AUDIO_DIR = AUDIO_DIR;
process.env.UPLOAD_BACKGROUND_DIR = BACKGROUND_DIR;
const mod = rel => pathToFileURL(resolve(rel)).href;
const db = await import(mod('server/database.js'));
await db.initDatabase();
const bcrypt = await import('bcrypt');
const ts = new Date().toISOString();
const adminId = crypto.randomUUID();
const hash = await bcrypt.hash('admin', 10);
db.execute("INSERT INTO users (id,email,username,password_hash,role,account_status,created_at,updated_at) VALUES (?,?,?,?, 'admin','active',?,?)", [adminId,'browser-admin@local.test','browseradmin',hash,ts,ts]);
const profileId = crypto.randomUUID();
db.execute('INSERT INTO profiles (id,user_id,display_name,created_at,updated_at) VALUES (?,?,?,?,?)', [profileId,adminId,'Browser Admin',ts,ts]);
db.closeDatabase();

const server = spawn(process.execPath, ['server/index.js'], { cwd: resolve('.'), env: { ...process.env, DATABASE_PATH: DB, PORT:String(PORT), HOST:'127.0.0.1', SECRET_KEY:'browser-test-secret-key-at-least-32', CORS_ORIGINS:BASE, UPLOAD_CREATOR_AUDIO_DIR:AUDIO_DIR, UPLOAD_BACKGROUND_DIR:BACKGROUND_DIR }, stdio:['ignore','pipe','pipe'] });
let stderr=''; server.stderr.on('data',d=>stderr+=d);
let serverExited=false;
server.once('exit',(code,signal)=>{ serverExited=true; console.log(`BROWSER SERVER EXIT: code=${code===null?'null':code} signal=${signal===null?'null':signal}`); });

async function waitFor(url, timeout=30000) {
  const start=Date.now();
  while(Date.now()-start<timeout){ try{ const r=await fetch(url); if(r.status<500)return; }catch{} await wait(250); }
  throw new Error('Server not ready');
}

let browser;
let logicalPassed=false;
let cleanupFailed=false;
try {
  await waitFor(`${BASE}/api/health`);
  const loginApi=await fetch(`${BASE}/api/auth/login`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({identifier:'browseradmin',password:'admin'})});
  const loginData=await loginApi.json(); assert.equal(loginApi.ok,true,JSON.stringify(loginData));
  const token=loginData.access_token;
  const fixtureCandidates=[join(TMP,'test-tone.mp3'),join(process.env.TEMP||tmpdir(),'lamejs-mp3-11184','test-tone.mp3'),'uploads/creator-audio/f56af9979df9a80e7d677b9765f5c8f5.mp3','uploads/creator-audio/fc002619194f1f622be2774adc4da400.mp3'];
  const fixturePath=fixtureCandidates.map(p=>resolve(p)).find(p=>{try{const b=readFileSync(p);return b.length>=32000 && (b.subarray(0,3).toString()==='ID3' || (b[0]===0xff && (b[1]&0xe0)===0xe0))}catch{return false}});
  assert.ok(fixturePath,'valid MP3 fixture not found');
  const mp3=readFileSync(fixturePath);
  const form=new FormData(); form.append('audio',new Blob([mp3],{type:'audio/mpeg'}),'browser-track.mp3');
  const up=await fetch(`${BASE}/api/profile/mp3`,{method:'POST',headers:{Authorization:`Bearer ${token}`},body:form});
  assert.equal(up.status,201,'track setup failed: '+await up.text());

  const baseline = {
    version: 2, template: 'modern-minimal', backgroundColor: 'rgba(255,255,255,0.82)', textColor: '#1f2937', accentColor: '#42bbaa', progressColor: '#42bbaa',
    borderRadius: 18, backgroundOpacity: 1, overlayOpacity: 0.12, overlayColor: '#000000', playerWidth: 320, playerHeight: 118,
    backgroundImage: '', backgroundFit: 'cover', backgroundPosition: 'center', artwork: { visible: false, url: '', shape: 'rounded', size: 56, radius: 12 },
    elements: [
      { id: 'baseline_title', type: 'title', x: 14, y: 14, width: 180, height: 24, zIndex: 1, visible: true, locked: false, props: { text: 'Baseline track', fontSize: 16, fontWeight: '600', color: '#1f2937', align: 'left', opacity: 1 } },
      { id: 'baseline_controls', type: 'controls', x: 14, y: 58, width: 120, height: 26, zIndex: 2, visible: true, locked: false, props: { color: '#42bbaa', size: 24, opacity: 1 } },
      { id: 'baseline_progress', type: 'progress', x: 14, y: 88, width: 180, height: 8, zIndex: 3, visible: true, locked: false, props: { trackColor: 'rgba(255,255,255,0.2)', progressColor: '#42bbaa', thickness: 6, radius: 999, opacity: 1 } }
    ]
  };
  const baselineSave=await fetch(`${BASE}/api/profile/mp3/player-design`,{method:'PUT',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({config:baseline,publish:true})});
  assert.equal(baselineSave.status,200,'baseline publish failed: '+await baselineSave.text());
  const baselinePublic=await (await fetch(`${BASE}/api/profile/browseradmin`)).json();
  assert.equal(baselinePublic.profile_mp3_player_design?.template,'modern-minimal','baseline published template missing');
  assert.equal(baselinePublic.profile_mp3_player_design?.elements?.[0]?.props?.text,'Baseline track','baseline published element missing');

  browser=await puppeteer.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required']});
  const page=await browser.newPage({}); await page.setViewport({width:1440,height:900});
  page.on('dialog',async dialog=>{if(dialog.type()==='confirm')await dialog.accept();else await dialog.dismiss();});

  const browserErrors=[]; const failedRequests=[];
  page.on('pageerror',e=>browserErrors.push(e?.stack||String(e)));
  page.on('console',m=>{if(m.type()==='error')browserErrors.push(m.text())});
  page.on('requestfailed',r=>failedRequests.push(`${r.url()} ${r.failure()?.errorText||''}`));

  await page.goto(`${BASE}/#/login`,{waitUntil:'domcontentloaded'});
  await page.waitForSelector('#login-identifier',{timeout:15000});
  await page.type('#login-identifier','browseradmin'); await page.type('#login-password','admin');
  await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}).catch(()=>{}),page.click('#login-submit')]);
  await wait(800);
  await page.goto(`${BASE}/#/creator-studio/mp3-player`,{waitUntil:'domcontentloaded'});
  await page.waitForSelector('#mp3-designer',{timeout:15000});
  await page.waitForSelector('#mp3d-player',{timeout:15000});

  await page.select('#mp3d-add-type','subtitle'); await page.click('#mp3d-add-btn');
  await page.waitForSelector('.mp3d-el-subtitle');
  const subtitleRect=await page.$eval('.mp3d-el-subtitle',el=>{const r=el.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height}});
  await page.mouse.move(subtitleRect.x+subtitleRect.width/2,subtitleRect.y+subtitleRect.height/2);
  await page.mouse.down(); await page.mouse.move(subtitleRect.x+subtitleRect.width/2+32,subtitleRect.y+subtitleRect.height/2+18,{steps:8}); await page.mouse.up(); await wait(150);
  const draggedRect=await page.$eval('.mp3d-el-subtitle',el=>{const r=el.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height}});
  assert.ok(draggedRect.x>subtitleRect.x+20,'subtitle drag did not change x coordinate');
  assert.ok(draggedRect.y>subtitleRect.y+10,'subtitle drag did not change y coordinate');
  await page.click('.mp3d-el-subtitle');
  await page.waitForSelector('#mp3d-p-text');
  await page.click('#mp3d-p-text');
  for (let i=0;i<30;i++) await page.keyboard.press('Backspace');
  await wait(100);
  await page.type('#mp3d-p-text','Browser Subtitle');
  await wait(200);
  await page.select('#mp3d-p-fontWeight','700');
  const subtitleCanvasText=await page.$eval('.mp3d-el-subtitle .mp3d-text',el=>el.textContent.trim());
  assert.ok(subtitleCanvasText.includes('Browser Subtitle'),`inspector text did not update canvas: ${subtitleCanvasText}`);

  const subtitleResizeBefore=await page.$eval('.mp3d-el-subtitle',el=>{const r=el.getBoundingClientRect();return{width:r.width,height:r.height}});
  const subtitleHandle=await page.$('.mp3d-el-subtitle .mp3d-handle-se');
  assert.ok(subtitleHandle,'subtitle resize handle missing');
  const subtitleHandleRect=await subtitleHandle.boundingBox();
  await page.mouse.move(subtitleHandleRect.x+subtitleHandleRect.width/2,subtitleHandleRect.y+subtitleHandleRect.height/2);
  await page.mouse.down(); await page.mouse.move(subtitleHandleRect.x+30,subtitleHandleRect.y+20,{steps:8}); await page.mouse.up(); await wait(150);
  const subtitleResizeAfter=await page.$eval('.mp3d-el-subtitle',el=>{const r=el.getBoundingClientRect();return{width:r.width,height:r.height}});
  assert.ok(subtitleResizeAfter.width>subtitleResizeBefore.width+10,'subtitle resize did not increase width');

  await page.click('.mp3d-el-subtitle');
  await wait(100);
  await page.click('#mp3d-prop-locked');
  await wait(100);
  const lockedRect=await page.$eval('.mp3d-el-subtitle',el=>{const r=el.getBoundingClientRect();return{x:r.x,y:r.y}});
  await page.mouse.move(lockedRect.x+10,lockedRect.y+10);
  await page.mouse.down(); await page.mouse.move(lockedRect.x+40,lockedRect.y+30,{steps:5}); await page.mouse.up(); await wait(100);
  const lockedAfter=await page.$eval('.mp3d-el-subtitle',el=>{const r=el.getBoundingClientRect();return{x:r.x,y:r.y}});
  assert.deepEqual(lockedAfter,lockedRect,'locked subtitle moved');
  await page.click('#mp3d-prop-locked');
  await page.click('#mp3d-clear-btn');
  assert.equal(await page.$eval('#mp3d-inspector',el=>el.textContent.includes('Select an element')),true,'clear selection did not reset inspector');
  await page.click('.mp3d-el-subtitle');
  await wait(100);
  await page.$eval('#mp3d-prop-x',el=>{el.value='37';el.dispatchEvent(new Event('change',{bubbles:true}))});
  await wait(100);
  const preciseX=await page.$eval('.mp3d-el-subtitle',el=>Math.round(el.getBoundingClientRect().left-el.parentElement.getBoundingClientRect().left));
  assert.ok(Math.abs(preciseX-37)<=2,`precise X position not applied: ${preciseX}`);
  await page.keyboard.press('Escape');
  await wait(100);
  assert.equal(await page.$eval('#mp3d-inspector',el=>el.textContent.includes('Select an element')),true,'Escape did not clear selection');

  await page.click('.mp3d-el-subtitle');
  await page.waitForSelector('#mp3d-p-text');
  await page.click('#mp3d-p-text');
  for (let i=0;i<30;i++) await page.keyboard.press('Backspace');
  await wait(100);
  await page.type('#mp3d-p-text','Browser Subtitle');
  await wait(200);
  await page.select('#mp3d-p-fontWeight','700');
  const subtitleCanvasText2=await page.$eval('.mp3d-el-subtitle .mp3d-text',el=>el.textContent.trim());
  assert.ok(subtitleCanvasText2.includes('Browser Subtitle'),`inspector text did not update canvas: ${subtitleCanvasText2}`);

  const subtitleResizeBefore2=await page.$eval('.mp3d-el-subtitle',el=>{const r=el.getBoundingClientRect();return{width:r.width,height:r.height}});
  const subtitleHandle2=await page.$('.mp3d-el-subtitle .mp3d-handle-se');
  assert.ok(subtitleHandle2,'subtitle resize handle missing');
  const subtitleHandleRect2=await subtitleHandle2.boundingBox();
  await page.mouse.move(subtitleHandleRect2.x+subtitleHandleRect2.width/2,subtitleHandleRect2.y+subtitleHandleRect2.height/2);
  await page.mouse.down(); await page.mouse.move(subtitleHandleRect2.x+30,subtitleHandleRect2.y+20,{steps:8}); await page.mouse.up(); await wait(150);
  const subtitleResizeAfter2=await page.$eval('.mp3d-el-subtitle',el=>{const r=el.getBoundingClientRect();return{width:r.width,height:r.height}});
  assert.ok(subtitleResizeAfter2.width>subtitleResizeBefore2.width+10,'subtitle resize did not increase width');

  await page.click('.mp3d-el-subtitle');
  await wait(100);
  await page.click('#mp3d-prop-locked');
  await wait(100);
  const lockedRect2=await page.$eval('.mp3d-el-subtitle',el=>{const r=el.getBoundingClientRect();return{x:r.x,y:r.y}});
  await page.mouse.move(lockedRect2.x+10,lockedRect2.y+10);
  await page.mouse.down(); await page.mouse.move(lockedRect2.x+40,lockedRect2.y+30,{steps:5}); await page.mouse.up(); await wait(100);
  const lockedAfter2=await page.$eval('.mp3d-el-subtitle',el=>{const r=el.getBoundingClientRect();return{x:r.x,y:r.y}});
  assert.deepEqual(lockedAfter2,lockedRect2,'locked subtitle moved');
  await page.click('#mp3d-prop-locked');
  await page.click('#mp3d-clear-btn');
  assert.equal(await page.$eval('#mp3d-inspector',el=>el.textContent.includes('Select an element')),true,'clear selection did not reset inspector');
  await page.click('.mp3d-el-subtitle');
  await wait(100);
  await page.$eval('#mp3d-prop-x',el=>{el.value='37';el.dispatchEvent(new Event('change',{bubbles:true}))});
  await wait(100);
  const preciseX2=await page.$eval('.mp3d-el-subtitle',el=>Math.round(el.getBoundingClientRect().left-el.parentElement.getBoundingClientRect().left));
  assert.ok(Math.abs(preciseX2-37)<=2,`precise X position not applied: ${preciseX2}`);
  await page.keyboard.press('Escape');
  await wait(100);
  assert.equal(await page.$eval('#mp3d-inspector',el=>el.textContent.includes('Select an element')),true,'Escape did not clear selection');

  await page.click('.mp3d-el-subtitle');
  await wait(100);

  await page.select('#mp3d-add-type','image'); await page.click('#mp3d-add-btn');
  await page.waitForSelector('.mp3d-el-image'); await page.click('.mp3d-el-image');
  await page.waitForSelector('#mp3d-p-fit'); await page.select('#mp3d-p-fit','cover'); await page.select('#mp3d-p-shape','circle');
  await page.click('.mp3d-el-image');
  await wait(100);
  const artworkBefore=await page.$eval('.mp3d-el-image',el=>{const r=el.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height}});
  await page.mouse.move(artworkBefore.x+artworkBefore.width/2,artworkBefore.y+artworkBefore.height/2);
  await page.mouse.down(); await page.mouse.move(artworkBefore.x+artworkBefore.width/2+24,artworkBefore.y+artworkBefore.height/2+14,{steps:8}); await page.mouse.up(); await wait(150);
  const artworkMoved=await page.$eval('.mp3d-el-image',el=>{const r=el.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height}});
  assert.ok(artworkMoved.x>artworkBefore.x+15,'artwork drag did not change x coordinate');
  await page.click('.mp3d-el-image');
  await wait(100);
  const artworkHandle=await page.$('.mp3d-el-image .mp3d-handle-se');
  assert.ok(artworkHandle,'artwork resize handle missing');
  const artworkHandleRect=await artworkHandle.boundingBox();
  assert.ok(artworkHandleRect,'artwork resize handle has no rendered box');
  const handleStartX=artworkHandleRect.x+1;
  const handleStartY=artworkHandleRect.y+1;
  const handleHit=await page.evaluate(({x,y})=>{const e=document.elementFromPoint(x,y);return{tag:e?.tagName,className:e?.className,dataHandle:e?.getAttribute?.('data-handle')}},{x:handleStartX,y:handleStartY});
  assert.equal(handleHit.dataHandle,'se','artwork southeast resize handle was not the pointer hit target');
  await page.mouse.move(handleStartX,handleStartY);
  await page.mouse.down();
  await page.mouse.move(handleStartX+80,handleStartY+80,{steps:12}); await page.mouse.up(); await wait(150);
  const artworkResized=await page.$eval('.mp3d-el-image',el=>{const r=el.getBoundingClientRect();return{width:r.width,height:r.height}});
  assert.ok((artworkResized.width>artworkMoved.width+8)||(artworkResized.height>artworkMoved.height+8),'artwork resize did not change dimensions');

  const layerIndex=await page.$$eval('.mp3d-layer-select',(buttons)=>buttons.findIndex(b=>b.textContent.includes('Subtitle')));
  assert.ok(layerIndex>=0,'subtitle layer missing');
  const layerButtons=await page.$$('.mp3d-layer-select');
  await layerButtons[layerIndex].click();
  await wait(100);

  await page.click('#mp3d-fwd-btn');
  const zAfterForward=await page.$eval('.mp3d-el-subtitle',el=>Number(getComputedStyle(el).zIndex));
  await page.click('#mp3d-back-btn');
  const zAfterBackward=await page.$eval('.mp3d-el-subtitle',el=>Number(getComputedStyle(el).zIndex));
  assert.notEqual(zAfterForward,zAfterBackward,'layer ordering did not change actual z-index');

  await page.click('#mp3d-vis-btn');
  assert.equal(await page.$eval('.mp3d-el-subtitle',el=>getComputedStyle(el).display),'none','hide did not remove element from canvas visibility');
  await page.click('#mp3d-vis-btn');
  assert.equal(await page.$eval('.mp3d-el-subtitle',el=>getComputedStyle(el).display),'block','show did not restore element visibility');

  await page.click('#mp3d-dup-btn'); await wait(150);
  assert.equal(await page.$$eval('.mp3d-el-subtitle',n=>n.length),2,'subtitle duplicate failed');
  await page.click('#mp3d-vis-btn'); await page.click('#mp3d-vis-btn');
  await page.click('#mp3d-del-btn'); await wait(150); assert.equal(await page.$$eval('.mp3d-el-subtitle',n=>n.length),1,'subtitle delete failed');

  assert.equal(await page.$eval('#mp3d-undo',b=>b.disabled),false,'undo should be enabled after delete');
  await page.click('#mp3d-undo'); await wait(150);
  const undoStatus=await page.$eval('#mp3d-status',el=>el.textContent);
  assert.ok(undoStatus.includes('Undo')||undoStatus.includes('undo'),'undo button did not run');
  assert.equal(await page.$$eval('.mp3d-el-subtitle',n=>n.length),2,'undo did not restore duplicated subtitle state');

  await page.click('#mp3d-redo'); await wait(150);
  assert.equal(await page.$$eval('.mp3d-el-subtitle',n=>n.length),1,'redo did not reapply subtitle delete');

  await page.click('#mp3d-back-btn'); await page.click('#mp3d-fwd-btn');
  await page.click('#mp3d-undo'); await page.click('#mp3d-redo');

  const saveResponsePromise=page.waitForResponse(r=>r.url().includes('/api/profile/mp3/player-design')&&r.request().method()==='PUT',{timeout:15000});
  await page.click('#mp3d-save-draft');
  const saveResponse=await saveResponsePromise;
  assert.equal(saveResponse.status(),200,'save draft PUT failed: '+await saveResponse.text());
  const afterDraftPublic=await (await fetch(`${BASE}/api/profile/browseradmin`)).json();
  assert.deepEqual(afterDraftPublic.profile_mp3_player_design,baselinePublic.profile_mp3_player_design,'saving a draft changed the published public configuration');

  await page.reload({waitUntil:'domcontentloaded'}); await page.waitForSelector('#mp3d-player',{timeout:15000});
  assert.equal(await page.$$eval('.mp3d-el-subtitle',n=>n.length),1,'draft subtitle did not restore');
  assert.equal(await page.$$eval('.mp3d-el-image',n=>n.length),1,'draft artwork did not restore');

  const publishResponsePromise=page.waitForResponse(r=>r.url().includes('/api/profile/mp3/player-design')&&r.request().method()==='PUT',{timeout:15000});
  await page.click('#mp3d-publish');
  const publishResponse=await publishResponsePromise;
  assert.equal(publishResponse.status(),200,'publish PUT failed: '+await publishResponse.text());
  const afterPublishPublic=await (await fetch(`${BASE}/api/profile/browseradmin`)).json();
  const publishedElements=afterPublishPublic.profile_mp3_player_design?.elements||[];
  assert.equal(publishedElements.some(el=>el.type==='subtitle'&&el.props?.text==='Browser Subtitle'),true,'published profile did not contain the modified draft');
  assert.equal(publishedElements.some(el=>el.type==='image'),true,'published profile did not contain independently resized artwork');
  assert.notDeepEqual(afterPublishPublic.profile_mp3_player_design,baselinePublic.profile_mp3_player_design,'publishing the modified draft did not update the public configuration');
  await page.screenshot({path:resolve(TMP,'mp3-designer-published.png'),fullPage:true});

  const visitorContext=await browser.createBrowserContext();
  const visitor=await visitorContext.newPage(); const visitorErrors=[];
  visitor.on('pageerror',e=>visitorErrors.push(String(e))); visitor.on('console',m=>{if(m.type()==='error')visitorErrors.push(m.text())});
  await visitor.goto(`${BASE}/#/profile/browseradmin`,{waitUntil:'domcontentloaded'}); await wait(3000);
  const visitorSnapshot=await visitor.evaluate(()=>({
    url: location.href,
    title: document.title,
    body: (document.body?.innerText||'').slice(0,1000),
    html: (document.querySelector('#app')?.innerHTML||'').slice(0,2000)
  }));
  await visitor.screenshot({path:resolve(TMP,'mp3-public-debug.png'),fullPage:true});
  console.log('VISITOR SNAPSHOT:',JSON.stringify(visitorSnapshot));
  await visitor.waitForSelector('.mp3-public-player',{timeout:15000});
  assert.equal(await visitor.$$eval('.mp3-pub-el',n=>n.length)>0,true,'published public elements missing');
  assert.equal(await visitor.$eval('[data-mp3-role="playBtn"]',b=>getComputedStyle(b).cursor),'pointer','play control unavailable');
  const publicAudio=await visitor.$('.mp3-public-audio');
  assert.ok(publicAudio,'public MP3 audio element missing');
  await visitor.waitForFunction(()=>{const a=document.querySelector('.mp3-public-audio');return a&&a.readyState>=2&&!Number.isNaN(a.duration)&&a.duration>0},{timeout:20000});
  const audioSrc=await visitor.$eval('.mp3-public-audio',a=>a.currentSrc||a.src);
  assert.ok(audioSrc.includes('/uploads/creator-audio/')&&audioSrc.endsWith('.mp3'),`unexpected public track source: ${audioSrc}`);
  await visitor.click('[data-mp3-role="playBtn"]');
  await wait(1200);
  const playPromiseOutcome=await visitor.evaluate(async()=>{const a=document.querySelector('.mp3-public-audio');try{await a.play();return{ok:true,paused:a.paused,ended:a.ended,currentTime:a.currentTime,duration:a.duration}}catch(e){return{ok:false,error:e?.name+': '+e?.message,paused:a.paused,currentTime:a.currentTime,duration:a.duration}}});
  assert.equal(playPromiseOutcome.ok,true,`public audio play promise rejected: ${playPromiseOutcome.error||''}`);
  await wait(1200);
  const playState=await visitor.$eval('.mp3-public-audio',a=>({paused:a.paused,ended:a.ended,error:a.error?{code:a.error.code,message:a.error.message}:null,readyState:a.readyState,networkState:a.networkState,currentTime:a.currentTime,duration:a.duration}));
  assert.equal(playState.error,null,`public audio playback error: ${JSON.stringify(playState.error)}`);
  const playState2=await visitor.$eval('.mp3-public-audio',a=>({paused:a.paused,ended:a.ended,error:a.error?{code:a.error.code}:null,currentTime:a.currentTime,duration:a.duration}));
  assert.equal(playState2.paused,false,'public audio did not enter playing state');
  assert.equal(playState2.ended,false,'public audio unexpectedly ended');
  assert.ok(playState2.currentTime>0,`public playback did not advance: ${playState2.currentTime}`);
  await visitor.click('[data-mp3-role="playBtn"]');
  await visitor.waitForFunction(()=>document.querySelector('.mp3-public-audio')?.paused===true,{timeout:10000});
  const pausedState=await visitor.$eval('.mp3-public-audio',a=>({paused:a.paused,currentTime:a.currentTime}));
  assert.equal(pausedState.paused,true,'public audio did not pause');
  assert.ok(pausedState.currentTime>0,'public progress did not update while playing');
  const progressWidth=await visitor.$eval('[data-mp3-role="progressFill"]',el=>parseFloat(getComputedStyle(el).width));
  assert.ok(progressWidth>0,'public progress fill did not update');
  await visitor.screenshot({path:resolve(TMP,'mp3-public-published.png'),fullPage:true});

  assert.deepEqual(browserErrors,[],`browser console/page errors: ${browserErrors.join(' | ')}`);
  assert.deepEqual(visitorErrors,[],`visitor console/page errors: ${visitorErrors.join(' | ')}`);
  console.log(`BROWSER SCREENSHOTS: ${join(TMP,'mp3-designer-published.png')} | ${join(TMP,'mp3-public-published.png')}`);
  console.log(`BROWSER FAILED REQUESTS: ${failedRequests.length}`);
  logicalPassed=true;
  console.log('MP3 BROWSER INTERACTION: PASS');
} catch(err) {
  console.error('MP3 BROWSER INTERACTION: FAIL'); console.error(err?.stack||String(err)); if(stderr)console.error(stderr.slice(-2000)); process.exitCode=1;
} finally {
  if(browser) await browser.close().catch(()=>{});
  if(!serverExited){ try{server.kill('SIGINT')}catch{} }
  const exit=await new Promise(resolveExit=>{if(server.exitCode!==null||server.signalCode!==null)return resolveExit({code:server.exitCode,signal:server.signalCode});server.once('exit',(code,signal)=>resolveExit({code,signal}))});
  console.log(`BROWSER SERVER EXIT: code=${exit.code===null?'null':exit.code} signal=${exit.signal===null?'null':exit.signal}`);
  const cleanWindowsShutdown=process.platform==='win32'&&exit.code===null&&exit.signal==='SIGINT';
  const cleanUnixShutdown=process.platform!=='win32'&&(exit.code===0||(exit.code===null&&exit.signal==='SIGINT'));
  const cleanExit=cleanWindowsShutdown||cleanUnixShutdown;
  if(!cleanExit){cleanupFailed=true;console.error('BROWSER SERVER SHUTDOWN: FAIL');}
  else console.log('BROWSER SERVER SHUTDOWN: PASS');
  server.stdout?.destroy();server.stderr?.destroy();
  try{rmSync(TMP,{recursive:true,force:true})}catch(e){cleanupFailed=true;console.error('BROWSER TEMP CLEANUP: FAIL',e?.stack||String(e))}
  if(logicalPassed&&!cleanupFailed&&cleanExit){console.log('MP3 BROWSER TEST: PASS');}
  else if(logicalPassed){console.error('MP3 BROWSER TEST: FAIL: cleanup or process termination failed');process.exitCode=2;}
  else process.exitCode=1;
}
