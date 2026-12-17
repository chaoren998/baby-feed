import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {APP_NAME} from '../lib/app-brand.ts'

export async function verifyAppBrandBrowser({origin,cookie}){
 const profile=await mkdtemp(join(tmpdir(),'tutu-brand-browser-')),chrome=spawn(process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-gpu','--no-first-run','--remote-debugging-port=0','--user-data-dir='+profile],{stdio:['ignore','ignore','pipe']})
 let socket;const checks=[]
 try{
  const port=await new Promise((resolve,reject)=>{let log='';const timer=setTimeout(()=>reject(Error('浏览器启动超时')),15000);chrome.once('error',reject);chrome.stderr.on('data',d=>{log+=d;const m=log.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/);if(m){clearTimeout(timer);resolve(m[1])}})})
  const target=await(await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'})).json();socket=new WebSocket(target.webSocketDebuggerUrl);await new Promise(r=>socket.addEventListener('open',r,{once:true}))
  let id=0;const pending=new Map(),errors=[]
  socket.addEventListener('message',e=>{const x=JSON.parse(e.data);if(x.method==='Runtime.exceptionThrown')errors.push(x.params.exceptionDetails.exception?.description||x.params.exceptionDetails.text);if(x.id){const p=pending.get(x.id);pending.delete(x.id);x.error?p?.reject(Error(JSON.stringify(x.error))):p?.resolve(x.result)}})
  const send=(method,params={})=>new Promise((resolve,reject)=>{const n=++id;pending.set(n,{resolve,reject});socket.send(JSON.stringify({id:n,method,params}))})
  const evaluate=async expression=>{const x=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(x.exceptionDetails)throw Error(x.exceptionDetails.exception?.description||x.exceptionDetails.text);return x.result.value}
  const wait=async(expression,label)=>{for(let i=0;i<150;i++){if(await evaluate(expression))return;await delay(100)}throw Error(label)}
  async function page(path,title){await send('Page.navigate',{url:origin+path});await wait(`location.pathname===${JSON.stringify(path)} && document.readyState==='complete' && document.title===${JSON.stringify(title)} && document.fonts.status==='loaded' && Array.from(document.querySelectorAll('link[rel="stylesheet"]')).every(link=>!!link.sheet)`,'页面名称加载失败：'+path);await delay(400)}
  await send('Page.enable');await send('Runtime.enable');await send('Emulation.setDeviceMetricsOverride',{width:393,height:852,deviceScaleFactor:1,mobile:true})
  await page('/login',APP_NAME);assert.equal(await evaluate('document.querySelector("h1").textContent'),APP_NAME);assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth'),false);checks.push('手机登录页面展示途途成长日记，宽度正常')
  const metadata=await evaluate(`(()=>{const get=name=>document.querySelector('meta[name="'+name+'"]').content;return {application:get('application-name'),apple:get('apple-mobile-web-app-title'),splash:document.querySelector('.splash-name').textContent}})()`)
  assert.deepEqual(metadata,{application:APP_NAME,apple:APP_NAME,splash:APP_NAME});checks.push('页面标题、iOS主屏幕名称和启动名称一致')
  const manifest=await evaluate(`fetch('/manifest.json',{cache:'no-store'}).then(r=>r.json())`);assert.equal(manifest.name,APP_NAME);assert.equal(manifest.short_name,APP_NAME);checks.push('安装清单的完整名称与短名称一致')
  await page('/register',APP_NAME);assert.equal(await evaluate('document.querySelector("h1").textContent'),APP_NAME);assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth'),false);checks.push('手机注册页面名称正确')
  const equals=cookie.indexOf('=');await send('Network.setCookie',{name:cookie.slice(0,equals),value:cookie.slice(equals+1),url:origin,httpOnly:true,secure:origin.startsWith('https://'),sameSite:'Lax'})
  await page('/settings/accounts','账号管理 · '+APP_NAME);checks.push('账号管理页面标题正确')
  await page('/nursing','亲喂 · '+APP_NAME);checks.push('亲喂页面标题正确')
  await send('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});await page('/settings',APP_NAME);assert.ok(await evaluate(`document.querySelector('nav').innerText.includes(${JSON.stringify(APP_NAME)})`));checks.push('桌面导航展示途途成长日记')
  const sw=await evaluate(`fetch('/sw.js',{cache:'no-store'}).then(r=>r.text())`);assert.equal(sw.includes('Baby Feed'),false);assert.ok(sw.includes(" : '提醒'"));checks.push('通知兜底标题仅显示提醒内容')
  assert.deepEqual(errors,[]);return checks
 }finally{socket?.close();chrome.kill('SIGTERM');await Promise.race([new Promise(r=>chrome.once('exit',r)),delay(2000)]);await rm(profile,{recursive:true,force:true})}
}
