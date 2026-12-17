import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

export async function verifyOnlineTimelineInBrowser({origin,cookie,babyId,today,yesterday,older}) {
  const profile=await mkdtemp(join(tmpdir(),'baby-feed-online-timeline-'))
  const chrome=spawn(process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--user-data-dir='+profile],{stdio:['ignore','ignore','pipe']})
  let socket,evaluate
  const checks=[]
  try {
    const port=await new Promise((resolve,reject)=>{
      let log=''
      const timer=setTimeout(()=>reject(new Error('浏览器启动超时')),15000)
      chrome.once('error',error=>{clearTimeout(timer);reject(error)})
      chrome.stderr.on('data',chunk=>{log+=chunk;const match=log.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/);if(match){clearTimeout(timer);resolve(Number(match[1]))}})
    })
    const target=await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'})).json()
    socket=new WebSocket(target.webSocketDebuggerUrl)
    await new Promise(resolve=>socket.addEventListener('open',resolve,{once:true}))
    let counter=0
    const pending=new Map(),errors=[]
    socket.addEventListener('message',event=>{
      const result=JSON.parse(event.data)
      if(result.method==='Runtime.exceptionThrown')errors.push(result.params.exceptionDetails.exception?.description || JSON.stringify(result.params.exceptionDetails))
      if(!result.id)return
      const item=pending.get(result.id);if(!item)return
      pending.delete(result.id)
      if(result.error)item.reject(new Error(JSON.stringify(result.error)));else item.resolve(result.result)
    })
    const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++counter;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}))})
    evaluate=async expression=>{
      const result=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})
      if(result.exceptionDetails)throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text)
      return result.result.value
    }
    const waitFor=async(expression,message)=>{for(let n=0;n<150;n++){if(await evaluate(expression))return;await delay(100)}throw new Error(message)}
    const button=text=>`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()===${JSON.stringify(text)})`
    const click=async expression=>{await waitFor(`!!(${expression})&&!(${expression}).disabled`,'按钮不可用：'+expression);await evaluate(`(${expression}).click()`)}
    await send('Page.enable');await send('Runtime.enable')
    await send('Emulation.setDeviceMetricsOverride',{width:393,height:852,deviceScaleFactor:1,mobile:true})
    await send('Network.setCookie',{name:origin.startsWith('https://')?'__Secure-next-auth.session-token':'next-auth.session-token',value:cookie,url:origin,httpOnly:true,secure:origin.startsWith('https://'),sameSite:'Lax'})
    await send('Page.navigate',{url:origin+`/timeline?babyId=${babyId}&date=${today}`})
    await waitFor(`document.querySelectorAll('[data-timeline-record]').length>=10`,'时间轴记录未加载')
    await waitFor(`document.readyState==='complete' && document.fonts.status==='loaded' && Array.from(document.querySelectorAll('link[rel="stylesheet"]')).every(link=>!!link.sheet)`,'时间轴样式尚未加载完成')
    await waitFor(`!!document.querySelector('[data-record-interval]')`,'距离上次未加载')
    assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth'),false)
    const sleep=await evaluate(`(()=>{const r=Array.from(document.querySelectorAll('[data-record-kind="SLEEP"]')).find(el=>!el.querySelector('[data-record-status]'));return {heading:r.querySelector('[data-record-heading]').textContent,detail:r.querySelector('[data-record-detail-line]').textContent,last:r.querySelector('span.min-w-0.flex-1').lastElementChild.textContent}})()`)
    assert.match(sleep.heading,/睡眠/);assert.doesNotMatch(sleep.heading,/—/);assert.match(sleep.detail,/—/);assert.match(sleep.last,/距离上次/)
    checks.push('线上浏览器：睡眠时长在第一行，起止时间在第二行，距离上次在最后一行')
    const status=await evaluate(`(()=>{const el=document.querySelector('[data-record-status]');return {parent:el.parentElement.textContent,previous:el.previousElementSibling.textContent}})()`)
    assert.equal(status.previous,'睡眠');assert.equal(status.parent,'睡眠未结束')
    checks.push('线上浏览器：未结束状态紧跟睡眠名称')
    await waitFor(`Array.from(document.querySelectorAll('[data-record-note]')).some(el=>el.scrollWidth>el.clientWidth)`,'完整备注未触发单行省略')
    const note=await evaluate(`(()=>{const el=Array.from(document.querySelectorAll('[data-record-note]')).find(el=>el.scrollWidth>el.clientWidth);return {id:el.closest('[data-timeline-record]').getAttribute('data-timeline-record'),text:el.textContent,height:el.getBoundingClientRect().height,line:parseFloat(getComputedStyle(el).lineHeight),ellipsis:getComputedStyle(el).textOverflow}})()`)
    assert.equal(note.height,note.line);assert.equal(note.ellipsis,'ellipsis')
    await click(`document.querySelector('[data-timeline-record="${note.id}"]')`)
    await waitFor(`!!document.querySelector('[role="dialog"]')`,'记录详情未打开')
    assert.ok((await evaluate(`document.querySelector('[role="dialog"]').textContent`)).includes(note.text))
    await click(button('修改记录'))
    await waitFor(`!!document.querySelector('textarea')`,'记录修改未打开')
    const textarea='document.querySelector(\'textarea\')'
    await evaluate(`Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(${textarea},${JSON.stringify(note.text+' 编辑验收成功')});${textarea}.dispatchEvent(new Event('input',{bubbles:true}))`)
    await click(button('保存'))
    await waitFor(`!document.querySelector('textarea')`,'修改保存失败')
    await waitFor(`document.querySelector('[data-timeline-record="${note.id}"]').textContent.includes('编辑验收成功')`,'保存后内容未更新')
    checks.push('线上浏览器：一行备注省略，详情完整，修改保存更新列表')
    await evaluate(`document.querySelector('[data-timeline-sentinel]').scrollIntoView({block:'end'})`)
    await waitFor(`!!document.querySelector('[data-timeline-day="${yesterday}"]')`,'下滑未追加昨天')
    assert.ok(await evaluate(`!!document.querySelector('[data-timeline-day="${today}"]')`))
    checks.push('线上浏览器：下滑追加昨天并保留今天')
    for(let n=0;n<4;n++){
      await evaluate(`document.querySelector('[data-timeline-sentinel]').scrollIntoView({block:'end'})`)
      if(await evaluate(`!!document.querySelector('[data-timeline-day="${older}"]')`))break
      await delay(500)
    }
    await waitFor(`!!document.querySelector('[data-timeline-day="${older}"]')`,'更早历史未加载')
    const dates=await evaluate(`Array.from(document.querySelectorAll('[data-timeline-day]')).map(el=>el.getAttribute('data-timeline-day'))`)
    assert.equal(dates.length,new Set(dates).size)
    checks.push('线上浏览器：连续自然日含空白日期，追加历史无重复')
    const historic=`document.querySelector('[data-timeline-day="${older}"] [data-record-kind="FORMULA"]')`
    await click(historic);await click(button('修改记录'));await click(`document.querySelector('button[aria-label="120 毫升"]')`);await click(button('保存'))
    await waitFor(`!document.querySelector('textarea')`,'历史记录保存失败')
    await waitFor(`(${historic}).textContent.includes('120ml')`,'历史记录修改未回显')
    checks.push('线上浏览器：修改历史记录更新对应日期')
    const feedingTab=`Array.from(document.querySelector('[aria-label="记录分类"]').querySelectorAll('button')).find(b=>b.textContent.startsWith('喂养'))`
    await click(feedingTab)
    assert.equal(await evaluate(`Array.from(document.querySelectorAll('[data-timeline-record]')).every(el=>['BREAST_MILK','BREAST_MILK_BOTTLE','FORMULA','SOLID_FOOD'].includes(el.getAttribute('data-record-kind')))`),true)
    assert.equal(await evaluate(`document.querySelectorAll('[data-timeline-day]').length`),dates.length)
    checks.push('线上浏览器：分类筛选保留已加载日期')
    assert.deepEqual(errors,[])
    console.log(`线上时间轴浏览器流程通过：${checks.length} 项（393×852）`)
    return checks
  } catch(error) {
    const state=await evaluate?.('document.body.innerText').catch(()=> '')
    throw new Error(`${error.message}\n${state?.slice(-2200)}`)
  } finally {
    socket?.close()
    if(chrome.exitCode===null){chrome.kill('SIGTERM');await Promise.race([new Promise(resolve=>chrome.once('exit',resolve)),delay(3000)]);if(chrome.exitCode===null)chrome.kill('SIGKILL')}
    await rm(profile,{recursive:true,force:true})
  }
}
