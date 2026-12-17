import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

export async function verifyAccountAccessBrowser({origin,ownerToken,existingEmail,password,browserEmail='browser@example.invalid',screenshotPath,ordinaryToken}) {
  const profile=await mkdtemp(join(tmpdir(),'baby-access-browser-'))
  const chrome=spawn(process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-gpu','--no-first-run','--remote-debugging-port=0','--user-data-dir='+profile],{stdio:['ignore','ignore','pipe']})
  let socket,evaluate
  const checks=[]
  try {
    const port=await new Promise((resolve,reject)=>{let log='';const timer=setTimeout(()=>reject(new Error('浏览器启动超时')),15000);chrome.once('error',reject);chrome.stderr.on('data',d=>{log+=d;const m=log.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/);if(m){clearTimeout(timer);resolve(Number(m[1]))}})})
    const target=await(await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'})).json()
    socket=new WebSocket(target.webSocketDebuggerUrl);await new Promise(r=>socket.addEventListener('open',r,{once:true}))
    let id=0;const pending=new Map(),errors=[]
    socket.addEventListener('message',event=>{const r=JSON.parse(event.data);if(r.method==='Runtime.exceptionThrown')errors.push(r.params.exceptionDetails.exception?.description || r.params.exceptionDetails.text);if(r.id){const p=pending.get(r.id);pending.delete(r.id);if(r.error)p?.reject(new Error(JSON.stringify(r.error)));else p?.resolve(r.result)}})
    const send=(method,params={})=>new Promise((resolve,reject)=>{const n=++id;pending.set(n,{resolve,reject});socket.send(JSON.stringify({id:n,method,params}))})
    evaluate=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);return r.result.value}
    const wait=async(expression,message)=>{for(let i=0;i<150;i++){if(await evaluate(expression))return;await delay(100)}throw new Error(message)}
    const button=text=>`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()===${JSON.stringify(text)})`
    const click=async expression=>{await wait(`!!(${expression})&&!(${expression}).disabled`,'按钮不可用 '+expression);await evaluate(`(${expression}).click()`)}
    const input=(selector,value)=>evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event('input',{bubbles:true}))})()`)
    const settled=async()=>{await wait(`document.readyState==='complete' && document.fonts.status==='loaded' && Array.from(document.querySelectorAll('link[rel="stylesheet"]')).every(link=>!!link.sheet)`,'页面资源尚未加载完成');await delay(300)}
    await send('Page.enable');await send('Runtime.enable');await send('Emulation.setDeviceMetricsOverride',{width:393,height:852,deviceScaleFactor:1,mobile:true})
    await send('Network.setCookie',{name:origin.startsWith('https://')?'__Secure-next-auth.session-token':'next-auth.session-token',value:ownerToken,url:origin,httpOnly:true,secure:origin.startsWith('https://'),sameSite:'Lax'})
    await send('Page.navigate',{url:origin+'/settings'})
    await click(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim().startsWith('账号管理'))`);await wait(`location.pathname==='/settings/accounts' && !!document.querySelector('#account-access-email')`,'主账号管理入口未打开')
    checks.push('手机浏览器：主账号设置可进入账号管理')
    await input('#account-access-email',browserEmail);await click(button('添加邮箱'))
    await wait(`!!document.querySelector('[data-access-email="${browserEmail}"]')`,'授权邮箱未显示')
    assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth'),false)
    checks.push('手机浏览器：添加邮箱，列表显示待注册和允许使用')
    const entry=`document.querySelector('[data-access-email="${existingEmail}"]')`
    await click(`(${entry}).querySelector('button')`)
    await wait(`document.body.innerText.includes('关闭使用权限？')`,'二次确认未显示')
    await click(button('保留权限'))
    assert.ok((await evaluate(`(${entry}).textContent`)).includes('允许使用'))
    await click(`(${entry}).querySelector('button')`);await click(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='关闭权限'&&!b.closest('[data-access-email]'))`)
    await wait(`(${entry}).textContent.includes('已关闭权限')`,'关闭权限未生效')
    checks.push('手机浏览器：关闭权限需二次确认，列表状态更新')
    await click(`(${entry}).querySelector('button')`);await wait(`(${entry}).textContent.includes('允许使用')`,'恢复权限失败')
    checks.push('手机浏览器：可重新允许使用')
    const main=`document.querySelector('[data-access-email="chaoren998@163.com"]')`
    assert.equal(await evaluate(`(${main}).querySelectorAll('button').length`),0)
    checks.push('手机浏览器：主账号没有关闭权限按钮')
    await wait(`!document.querySelector('button[type="submit"]').disabled`,'账号管理操作尚未结束');await settled()
    if(screenshotPath){const capture=await send('Page.captureScreenshot',{format:'png'});await writeFile(screenshotPath,Buffer.from(capture.data,'base64'))}
    await send('Network.clearBrowserCookies')
    if(ordinaryToken){
      await send('Network.setCookie',{name:origin.startsWith('https://')?'__Secure-next-auth.session-token':'next-auth.session-token',value:ordinaryToken,url:origin,httpOnly:true,secure:origin.startsWith('https://'),sameSite:'Lax'})
    }else{
      await send('Page.navigate',{url:origin+'/login'})
      await wait(`location.pathname==='/login' && document.readyState==='complete' && !!document.querySelector('#email') && Array.from(document.querySelectorAll('link[rel="stylesheet"]')).every(link=>!!link.sheet)`,'登录页未打开');await delay(300);await input('#email',existingEmail);await input('#password',password);await click(`document.querySelector('button[type="submit"]')`)
      await wait(`location.pathname==='/'`,'普通账号登录失败')
      await settled()
    }
    await send('Page.navigate',{url:origin+'/settings'});await wait(`document.readyState==='complete' && document.body.innerText.includes('账户信息')`,'普通设置页未打开')
    await settled()
    assert.equal(await evaluate(`document.body.innerText.includes('账号管理')`),false)
    checks.push('手机浏览器：普通账号设置不显示账号管理')
    await send('Page.navigate',{url:origin+'/settings/accounts'});await wait(`location.pathname==='/settings'`,'普通账号可访问账号管理')
    await settled()
    checks.push('手机浏览器：普通账号直达管理地址也被拒绝')
    assert.deepEqual(errors,[])
    return checks
  }catch(error){const state=await evaluate?.('document.body.innerText').catch(()=> '');throw new Error(error.message+'\n'+state?.slice(-1500))}
  finally{socket?.close();if(chrome.exitCode===null){chrome.kill('SIGTERM');await Promise.race([new Promise(r=>chrome.once('exit',r)),delay(2000)]);if(chrome.exitCode===null)chrome.kill('SIGKILL')}await rm(profile,{recursive:true,force:true})}
}
