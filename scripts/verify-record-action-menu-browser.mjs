import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {setTimeout as delay} from 'node:timers/promises'

export async function verifyRecordActionMenuBrowser({origin,cookie,babyId,date,firstId,lastId,screenshotPath}) {
  const profile=await mkdtemp(join(tmpdir(),'timeline-menu-browser-'))
  const chrome=spawn(process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-gpu','--no-first-run','--remote-debugging-port=0','--user-data-dir='+profile],{stdio:['ignore','ignore','pipe']})
  let socket,evaluate
  const checks=[]
  try {
    const port=await new Promise((resolve,reject)=>{let log='';const timer=setTimeout(()=>reject(Error('浏览器启动超时')),15000);chrome.once('error',reject);chrome.stderr.on('data',d=>{log+=d;const match=log.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/);if(match){clearTimeout(timer);resolve(match[1])}})})
    const target=await(await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'})).json()
    socket=new WebSocket(target.webSocketDebuggerUrl);await new Promise(r=>socket.addEventListener('open',r,{once:true}))
    let id=0;const pending=new Map(),errors=[]
    socket.addEventListener('message',e=>{const x=JSON.parse(e.data);if(x.method==='Runtime.exceptionThrown')errors.push(x.params.exceptionDetails.exception?.description || x.params.exceptionDetails.text);if(x.id){const p=pending.get(x.id);pending.delete(x.id);if(x.error)p?.reject(Error(JSON.stringify(x.error)));else p?.resolve(x.result)}})
    const send=(method,params={})=>new Promise((resolve,reject)=>{const n=++id;pending.set(n,{resolve,reject});socket.send(JSON.stringify({id:n,method,params}))})
    evaluate=async expression=>{const x=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(x.exceptionDetails)throw Error(x.exceptionDetails.exception?.description||x.exceptionDetails.text);return x.result.value}
    const wait=async(expression,label)=>{for(let n=0;n<150;n++){if(await evaluate(expression))return;await delay(100)}throw Error(label)}
    const click=async expression=>{await wait(`!!(${expression})&&!(${expression}).disabled`,'操作按钮不可用');await evaluate(`(${expression}).click()`)}
    const button=text=>`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()===${JSON.stringify(text)})`
    const trigger=recordId=>`document.querySelector('[data-timeline-record="${recordId}"]').parentElement.querySelector('[aria-haspopup="menu"]')`
    async function open(recordId){await click(trigger(recordId));await wait(`!!document.querySelector('[role="menu"]') && getComputedStyle(document.querySelector('[role="menu"]')).visibility==='visible'`,'菜单未显示')}
    async function verifyVisible(label){
      const state=await evaluate(`(()=>{const menu=document.querySelector('[role="menu"]'),rect=menu.getBoundingClientRect(),navigation=document.querySelector('[data-mobile-bottom-navigation]'),nav=navigation.getBoundingClientRect();return {rect:rect.toJSON(),bottom:nav.height>0?nav.top:innerHeight,items:Array.from(menu.querySelectorAll('[role="menuitem"]')).map(item=>{const r=item.getBoundingClientRect(),visible=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return {name:item.textContent.trim(),visible:!!visible && item.contains(visible)}})}})()`)
      assert.deepEqual(state.items.map(x=>x.name),['编辑','删除'])
      assert.ok(state.items.every(x=>x.visible),label+'：菜单项应完整显示并可点击 '+JSON.stringify(state))
      assert.ok(state.rect.top>=0 && state.rect.left>=0 && state.rect.right<=393 && state.rect.bottom<=state.bottom,label+'：菜单应位于可操作视口内')
      checks.push(label)
    }
    await send('Page.enable');await send('Runtime.enable');await send('Emulation.setDeviceMetricsOverride',{width:393,height:852,deviceScaleFactor:1,mobile:true})
    const split=cookie.indexOf('=');await send('Network.setCookie',{name:cookie.slice(0,split),value:cookie.slice(split+1),url:origin,httpOnly:true,secure:origin.startsWith('https://'),sameSite:'Lax'})
    await send('Page.navigate',{url:origin+`/timeline?babyId=${babyId}&date=${date}`})
    await wait(`document.querySelectorAll('[data-timeline-record]').length===2 && document.readyState==='complete' && document.fonts.status==='loaded' && Array.from(document.querySelectorAll('link[rel="stylesheet"]')).every(link=>!!link.sheet)`,'时间轴未加载')
    await delay(500)
    await open(firstId);await verifyVisible('两条记录时首条菜单完整显示')
    await click(button('编辑'));await wait(`!!document.querySelector('textarea')`,'编辑未打开')
    await evaluate(`(()=>{const el=document.querySelector('textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,'菜单编辑验收');el.dispatchEvent(new Event('input',{bubbles:true}))})()`)
    await click(button('保存'));await wait(`!document.querySelector('textarea') && document.querySelector('[data-timeline-record="${firstId}"]').textContent.includes('菜单编辑验收')`,'编辑保存未完成');checks.push('菜单编辑可保存并更新记录')
    await open(lastId);await verifyVisible('末条记录菜单超出卡片边界仍完整显示')
    if(screenshotPath){const capture=await send('Page.captureScreenshot',{format:'png'});await writeFile(screenshotPath,Buffer.from(capture.data,'base64'))}
    await evaluate(`document.body.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))`);await wait(`!document.querySelector('[role="menu"]')`,'点击外部未关闭菜单');checks.push('点击菜单外部关闭菜单')
    await open(lastId);await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);await wait(`!document.querySelector('[role="menu"]')`,'Escape未关闭菜单');checks.push('Escape关闭菜单并回到触发按钮')
    assert.equal(await evaluate(`document.activeElement===(${trigger(lastId)})`),true)
    await open(lastId);await evaluate('window.dispatchEvent(new Event("scroll"))');await wait(`!document.querySelector('[role="menu"]')`,'滚动未关闭菜单');checks.push('页面滚动时菜单关闭')
    await evaluate(`(()=>{const target=document.querySelector('[data-timeline-record="${lastId}"]').parentElement;target.style.marginTop='600px';(${trigger(lastId)}).scrollIntoView({block:'end'})})()`);await delay(300)
    await open(lastId);await verifyVisible('靠近底部导航时菜单自动向上显示');assert.equal(await evaluate(`document.querySelector('[role="menu"]').dataset.menuPlacement`),'top')
    await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:'dark'}]});await verifyVisible('深色模式下编辑删除菜单可见')
    await click(button('删除'));await wait(`document.body.innerText.includes('确认删除')`,'删除确认未出现');await click(button('取消'));await wait(`!document.body.innerText.includes('确认删除')`,'取消删除未完成');assert.ok(await evaluate(`!!document.querySelector('[data-timeline-record="${lastId}"]')`));checks.push('删除需确认，取消后保留原记录')
    await open(lastId);await click(button('删除'));await wait(`document.body.innerText.includes('确认删除')`,'删除确认未出现');await click(button('删除'));await wait(`!document.querySelector('[data-timeline-record="${lastId}"]')`,'确认删除未更新列表');checks.push('确认删除后更新对应时间轴记录')
    assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth'),false);assert.deepEqual(errors,[])
    return checks
  }catch(error){const state=await evaluate?.('document.body.innerText').catch(()=> '');throw Error(error.message+'\n'+state?.slice(-1600))}
  finally{socket?.close();if(chrome.exitCode===null){chrome.kill('SIGTERM');await Promise.race([new Promise(r=>chrome.once('exit',r)),delay(2000)])}await rm(profile,{recursive:true,force:true})}
}
