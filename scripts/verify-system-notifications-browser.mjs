import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {mkdtemp,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {setTimeout as delay} from 'node:timers/promises'

// Platform and permission emulation verifies UI branches, not delivery on a physical iPhone.
export async function verifySystemNotificationsBrowser({origin,cookie,subscription,publicKey}){
 const profile=await mkdtemp(join(tmpdir(),'system-notification-browser-')),chrome=spawn(process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-gpu','--no-first-run','--remote-debugging-port=0','--user-data-dir='+profile],{stdio:['ignore','ignore','pipe']})
 let socket;const checks=[]
 try{
  const port=await new Promise((resolve,reject)=>{let log='';const timer=setTimeout(()=>reject(Error('浏览器启动超时')),15000);chrome.on('error',reject);chrome.stderr.on('data',d=>{log+=d;const m=log.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/);if(m){clearTimeout(timer);resolve(m[1])}})})
  const target=await(await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'})).json();socket=new WebSocket(target.webSocketDebuggerUrl);await new Promise(r=>socket.addEventListener('open',r,{once:true}))
  let counter=0,scriptId;const pending=new Map,errors=[]
  socket.addEventListener('message',e=>{const x=JSON.parse(e.data);if(x.method==='Runtime.exceptionThrown')errors.push(x.params.exceptionDetails.exception?.description || x.params.exceptionDetails.text);if(x.id){const p=pending.get(x.id);pending.delete(x.id);x.error?p.reject(Error(JSON.stringify(x.error))):p.resolve(x.result)}})
  const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++counter;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}))})
  const evaluate=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value}
  const wait=async(expression,label)=>{for(let i=0;i<150;i++){if(await evaluate(expression))return;await delay(100)}throw Error(label+'\n'+await evaluate('document.body.innerText'))}
  const verifyOffSwitch=async()=>{
   const state=await evaluate(`(()=>{const button=document.querySelector('[data-system-notifications] [role=switch]');if(!button)return null;const track=button.firstElementChild,thumb=track.firstElementChild,style=getComputedStyle(track),bounds=track.getBoundingClientRect();return {checked:button.getAttribute('aria-checked'),disabled:button.disabled,width:bounds.width,height:bounds.height,background:style.backgroundColor,thumbBackground:getComputedStyle(thumb).backgroundColor,display:style.display,visibility:style.visibility}})()`)
   assert.ok(state,'系统提示开关应显示')
   assert.equal(state.checked,'false')
   assert.equal(state.disabled,false)
   assert.ok(state.width>=40 && state.height>=20)
   assert.notEqual(state.display,'none')
   assert.equal(state.visibility,'visible')
   assert.notEqual(state.background,'rgba(0, 0, 0, 0)','关闭状态应有可见的轨道底色')
   assert.notEqual(state.background,state.thumbBackground,'关闭状态的轨道与圆点应可区分')
  }
  await send('Page.enable');await send('Runtime.enable');await send('Emulation.setDeviceMetricsOverride',{width:393,height:852,deviceScaleFactor:1,mobile:true})
  const equals=cookie.indexOf('=');await send('Network.setCookie',{name:cookie.slice(0,equals),value:cookie.slice(equals+1),url:origin,httpOnly:true,secure:origin.startsWith('https://'),sameSite:'Lax'})
  async function navigate({ios=true,standalone=true,secure=true,permission='default',saveFails=false,serverEnabled=false}={}){
   if(scriptId)await send('Page.removeScriptToEvaluateOnNewDocument',{identifier:scriptId})
   const source=`(()=>{Object.defineProperty(navigator,'userAgent',{value:${JSON.stringify(ios?'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15':'Mozilla/5.0 (Linux; Android 15)')},configurable:true});Object.defineProperty(navigator,'standalone',{value:${standalone},configurable:true});Object.defineProperty(window,'isSecureContext',{value:${secure},configurable:true});window.__notificationCalls=[];let permission=${JSON.stringify(permission)},existing=${serverEnabled?'true':'false'};const subscription=${JSON.stringify(subscription)};class TestNotification{static get permission(){return permission}static requestPermission(){window.__notificationCalls.push('permission');if(permission!=='denied')permission='granted';return Promise.resolve(permission)}}Object.defineProperty(window,'Notification',{value:TestNotification,configurable:true});Object.defineProperty(window,'PushManager',{value:class {},configurable:true});const device={endpoint:subscription.endpoint,toJSON:()=>subscription,unsubscribe:async()=>{window.__notificationCalls.push('unsubscribe');existing=false;return true}};const worker={active:{},pushManager:{getSubscription:async()=>existing?device:null,subscribe:async(options)=>{window.__notificationCalls.push('subscribe');if(!options.userVisibleOnly)throw Error('visible-required');existing=true;return device}}};Object.defineProperty(navigator,'serviceWorker',{value:{register:async()=>worker,ready:Promise.resolve(worker),getRegistrations:async()=>[]},configurable:true});const originalFetch=window.fetch.bind(window);window.fetch=async(input,options={})=>{if(String(input).startsWith('/api/reminders/system-notifications')){const method=options.method||'GET';window.__notificationCalls.push(method);if(method==='GET')return new Response(JSON.stringify({available:true,publicKey:${JSON.stringify(publicKey)},enabled:${serverEnabled}}),{status:200,headers:{'Content-Type':'application/json'}});if(method==='POST'&&${saveFails})return new Response(JSON.stringify({error:'保存失败'}),{status:500,headers:{'Content-Type':'application/json'}});return new Response(JSON.stringify({enabled:method==='POST'}),{status:200,headers:{'Content-Type':'application/json'}})}return originalFetch(input,options)}})()`
   scriptId=(await send('Page.addScriptToEvaluateOnNewDocument',{source})).identifier
   await send('Page.navigate',{url:origin+'/settings/reminders'});await wait("document.readyState==='complete' && document.body.innerText.includes('提醒管理')",'提醒管理加载失败');await delay(350)
  }
  await navigate({ios:false});assert.equal(await evaluate("document.querySelector('[data-system-notifications]')!==null"),false);checks.push('非iOS不显示系统提示开关')
  await navigate({secure:false});assert.ok(await evaluate("document.querySelector('[data-system-notifications]').textContent.includes('HTTPS')"));assert.equal(await evaluate("document.querySelector('[role=switch]').disabled"),true);checks.push('iOS非HTTPS展示打开方式，不能开启')
  await navigate({standalone:false});assert.ok(await evaluate("document.querySelector('[data-system-notifications]').textContent.includes('添加到主屏幕')"));assert.equal(await evaluate("document.querySelector('[role=switch]').disabled"),true);checks.push('iOS浏览器展示添加到主屏幕引导')
  await navigate({permission:'denied'});await wait("document.querySelector('[role=switch]').disabled",'拒绝权限状态错误');assert.ok(await evaluate("document.querySelector('[data-system-notifications]').textContent.includes('允许 Baby Feed 通知')"));checks.push('拒绝系统权限时引导系统设置')
  await navigate();await wait("!document.querySelector('[role=switch]').disabled",'开关未就绪');await evaluate("document.querySelector('[role=switch]').click()");await wait("document.querySelector('[role=switch]').getAttribute('aria-checked')==='true'",'系统提示未开启');const calls=await evaluate('window.__notificationCalls');assert.ok(calls.indexOf('permission')<calls.indexOf('subscribe')&&calls.indexOf('subscribe')<calls.indexOf('POST'));checks.push('点击开关后请求权限、创建订阅并保存，成功后开启')
  await evaluate("document.querySelector('[role=switch]').click()");await wait("document.querySelector('[role=switch]').getAttribute('aria-checked')==='false' && document.body.innerText.includes('系统提示已关闭')",'系统提示未关闭');await verifyOffSwitch();checks.push('关闭开关后仍显示关闭状态，并取消本机订阅')
  await evaluate("window.dispatchEvent(new Event('focus'))");await delay(350);await verifyOffSwitch();checks.push('返回页面后系统提示开关保持可见和关闭状态')
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:'dark'}]});await verifyOffSwitch();checks.push('深色模式下关闭状态的轨道与圆点清晰可见')
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:'light'}]});await verifyOffSwitch();checks.push('浅色模式下关闭状态的轨道与圆点清晰可见')
  await evaluate("document.querySelector('[role=switch]').click()");await wait("document.querySelector('[role=switch]').getAttribute('aria-checked')==='true'",'系统提示未重新开启');checks.push('关闭后可直接点击开关重新开启')
  await navigate();await wait("!document.querySelector('[role=switch]').disabled",'关闭状态未加载');await verifyOffSwitch();checks.push('重新进入提醒管理时显示关闭状态的开关')
  await navigate({saveFails:true});await wait("!document.querySelector('[role=switch]').disabled",'开关未就绪');await evaluate("document.querySelector('[role=switch]').click()");await wait("document.body.innerText.includes('保存失败')",'保存失败提示未显示');assert.equal(await evaluate("document.querySelector('[role=switch]').getAttribute('aria-checked')"),'false');assert.ok((await evaluate('window.__notificationCalls')).includes('unsubscribe'));checks.push('订阅保存失败时保持关闭并撤销本机订阅')
  assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth'),false);checks.push('393×852手机页面宽度正常')
  assert.deepEqual(errors,[]);return checks
 }finally{socket?.close();chrome.kill('SIGTERM');await Promise.race([new Promise(r=>chrome.once('exit',r)),delay(2000)]);await rm(profile,{recursive:true,force:true})}
}
