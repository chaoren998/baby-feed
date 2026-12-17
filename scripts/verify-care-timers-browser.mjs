import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

/** 独立浏览器与测试数据库，按实际页面入口验证计时流程。 */
export async function verifyCareTimersInBrowser({ origin, cookie, babyId }) {
  const profile = await mkdtemp(join(tmpdir(), 'baby-feed-care-timers-browser-'))
  const executable = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  const chrome = spawn(executable, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0', '--user-data-dir=' + profile], { stdio: ['ignore', 'ignore', 'pipe'] })
  let socket
  const checks = []
  let evaluate
  try {
    const port = await new Promise((resolve, reject) => {
      let log = ''
      const timeout = setTimeout(() => reject(new Error('测试浏览器启动超时')), 15000)
      chrome.once('error', error => { clearTimeout(timeout); reject(error) })
      chrome.stderr.on('data', chunk => {
        log += chunk.toString()
        const match = log.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)
        if (match) { clearTimeout(timeout); resolve(Number(match[1])) }
      })
    })
    const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json()
    socket = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise(resolve => socket.addEventListener('open', resolve, { once: true }))
    let counter = 0
    const pending = new Map()
    const dialogs = []
    const errors = []
    socket.addEventListener('message', event => {
      const result = JSON.parse(event.data)
      if (result.method === 'Page.javascriptDialogOpening') dialogs.push(result.params)
      if (result.method === 'Runtime.exceptionThrown') errors.push(result.params.exceptionDetails.text)
      if (!result.id) return
      const item = pending.get(result.id)
      if (!item) return
      pending.delete(result.id)
      if (result.error) item.reject(new Error(JSON.stringify(result.error)))
      else item.resolve(result.result)
    })
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++counter
      pending.set(id, { resolve, reject })
      socket.send(JSON.stringify({ id, method, params }))
    })
    evaluate = async expression => {
      const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text)
      return result.result.value
    }
    const waitFor = async (expression, message) => {
      for (let attempt = 0; attempt < 150; attempt++) {
        if (await evaluate(expression)) return
        await delay(100)
      }
      throw new Error(message)
    }
    const waitDialog = async () => {
      for (let attempt = 0; attempt < 100; attempt++) {
        if (dialogs.length) return dialogs.shift()
        await delay(50)
      }
      throw new Error('未出现取消确认')
    }
    const button = text => `Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === ${JSON.stringify(text)})`
    const ariaButton = label => `document.querySelector('button[aria-label=${JSON.stringify(label)}]')`
    const click = async expression => {
      await waitFor(`!!(${expression}) && !(${expression}).disabled`, '操作按钮不可用：' + expression)
      console.log('页面操作：' + expression)
      await evaluate(`(${expression}).click()`)
    }
    const confirmClick = async (expression, accept, expected) => {
      await waitFor(`!!(${expression}) && !(${expression}).disabled`, '确认按钮不可用：' + expression)
      // confirm 会阻塞当前页面执行；先监听弹窗，再响应确认。
      console.log('页面确认：' + expression + ' · ' + accept)
      const action = evaluate(`(${expression}).click()`).then(() => null, error => error)
      const dialog = await waitDialog()
      assert.equal(dialog.type, 'confirm')
      assert.match(dialog.message, expected)
      await send('Page.handleJavaScriptDialog', { accept })
      const error = await action
      if (error) throw error
    }
    const stored = () => evaluate(`JSON.parse(Array.from({length:localStorage.length},(_,i)=>localStorage.key(i)).filter(k=>k.startsWith('baby-feed:user:')&&k.endsWith(':record-composer-active-timer')).map(k=>localStorage.getItem(k))[0] || '{}')`)
    const waitTimers = async expression => waitFor(`(()=>{const v=JSON.parse(Array.from({length:localStorage.length},(_,i)=>localStorage.key(i)).filter(k=>k.startsWith('baby-feed:user:')&&k.endsWith(':record-composer-active-timer')).map(k=>localStorage.getItem(k))[0] || '{}');return ${expression}})()`, '计时状态不符合预期：' + expression)
    const getSleeps = () => evaluate(`fetch('/api/health?babyId=${babyId}&type=SLEEP',{cache:'no-store'}).then(r=>r.json())`)
    const goHome = async () => {
      await send('Page.navigate', { url: origin + '/' })
      await waitFor(`!!${button('睡眠')}`, '首页未加载')
      await waitFor(`document.readyState==='complete' && document.fonts.status==='loaded' && Array.from(document.querySelectorAll('link[rel="stylesheet"]')).every(link=>!!link.sheet)`, '首页资源尚未加载完成')
      await evaluate(`fetch('/api/auth/session').then(r=>r.json())`)
      await delay(1000)
    }
    const openSleep = () => click(button('睡眠'))
    const closeSleep = () => click(ariaButton('关闭记录面板'))
    const openNursing = () => click(button('亲喂'))
    const backNursing = async () => {
      await click(ariaButton('返回'))
      await waitFor(`location.pathname !== '/nursing' && !!${button('睡眠')}`, '未返回首页')
    }
    await send('Page.enable')
    await send('Runtime.enable')
    await send('Emulation.setDeviceMetricsOverride', { width: 393, height: 852, deviceScaleFactor: 1, mobile: true })
    await send('Network.setCookie', { name: origin.startsWith('https://') ? '__Secure-next-auth.session-token' : 'next-auth.session-token', value: cookie, url: origin, httpOnly: true, secure: origin.startsWith('https://'), sameSite: 'Lax' })
    await goHome()
    await openSleep()
    await click(button('开始睡眠'))
    await waitTimers('!!v.sleep')
    const firstSleep = (await stored()).sleep
    await confirmClick(button('取消本次入睡'), false, /取消本次入睡/)
    assert.equal((await stored()).sleep.recordId, firstSleep.recordId)
    checks.push('浏览器：放弃取消睡眠后继续原计时')
    await confirmClick(button('取消本次入睡'), true, /取消本次入睡/)
    await waitTimers('!v.sleep')
    assert.ok(!(await getSleeps()).some(row => row.id === firstSleep.recordId))
    await waitFor(`!!${button('开始睡眠')}`, '取消后未恢复开始入口')
    const restartAt = await evaluate('Date.now()')
    await click(button('开始睡眠'))
    await waitTimers('!!v.sleep')
    const restartedSleep = (await stored()).sleep
    assert.notEqual(restartedSleep.recordId, firstSleep.recordId)
    assert.ok(restartedSleep.startedAt >= restartAt, '新记录必须采用本次点击的精确时间')
    assert.ok((await evaluate('Date.now()')) - restartedSleep.startedAt < 3000)
    assert.match(await evaluate(`document.body.innerText`), /00:0[0-2]/)
    checks.push('浏览器：确认取消删除睡眠，重新开始从零计时')
    await closeSleep()
    await openNursing()
    await click(ariaButton('开始左侧亲喂'))
    await waitTimers('!!v.breast && !!v.sleep')
    assert.equal((await stored()).sleep.recordId, restartedSleep.recordId)
    checks.push('浏览器：睡眠中可开始亲喂，两项计时独立')
    await delay(1500)
    await click(ariaButton('暂停左侧亲喂'))
    const pausedBreast = (await stored()).breast
    await confirmClick(button('取消记录'), false, /取消本次亲喂/)
    assert.deepEqual((await stored()).breast, pausedBreast)
    checks.push('浏览器：亲喂取消二次确认，放弃取消保留左右侧时长')
    await confirmClick(button('取消记录'), true, /取消本次亲喂/)
    await waitTimers('!v.breast && !!v.sleep')
    assert.equal(await evaluate(`document.querySelector('[role=timer]').textContent`), '00:00')
    assert.equal((await stored()).sleep.recordId, restartedSleep.recordId)
    checks.push('浏览器：确认取消亲喂清零，睡眠继续')
    await click(ariaButton('开始右侧亲喂'))
    await delay(1500)
    await click(ariaButton('暂停右侧亲喂'))
    await click(button('保存亲喂'))
    await waitFor(`!!document.querySelector('[data-record-toast]')`, '未出现记录成功提示')
    const toast = await evaluate(`(()=>{const el=document.querySelector('[data-record-toast]');const text=el.querySelector('span');const action=el.querySelector('button');return {text:text.textContent,action:action?.textContent.trim(),buttons:el.querySelectorAll('button').length,height:el.getBoundingClientRect().height,textHeight:text.getBoundingClientRect().height,lineHeight:parseFloat(getComputedStyle(text).lineHeight),top:el.getBoundingClientRect().top,actionRight:action?.getBoundingClientRect().right,textRight:text.getBoundingClientRect().right}})()`)
    assert.equal(toast.text, '记录成功')
    assert.equal(toast.action, '撤回')
    assert.equal(toast.buttons, 1)
    assert.equal(toast.textHeight, toast.lineHeight)
    assert.ok(toast.actionRight > toast.textRight)
    assert.ok(toast.top >= 12)
    checks.push('浏览器：成功提示一行显示记录成功，撤回位于最右侧')
    await waitFor(`location.pathname !== '/nursing'`, '保存亲喂未返回')
    await waitTimers('!v.breast && !!v.sleep')
    assert.equal((await stored()).sleep.recordId, restartedSleep.recordId)
    checks.push('浏览器：保存亲喂保留正在进行的睡眠')
    await openNursing()
    await click(ariaButton('开始左侧亲喂'))
    await delay(1200)
    await backNursing()
    assert.match(await evaluate('document.body.innerText'), /正在亲喂/)
    assert.match(await evaluate('document.body.innerText'), /正在睡觉/)
    checks.push('浏览器：首页同时显示亲喂与睡眠状态')
    await send('Page.reload')
    await waitFor(`!!${button('睡眠')}`, '刷新未恢复首页')
    await waitTimers('!!v.breast && !!v.sleep')
    await delay(500)
    assert.match(await evaluate('document.body.innerText'), /正在亲喂/)
    assert.match(await evaluate('document.body.innerText'), /正在睡觉/)
    checks.push('浏览器：刷新后两项活动恢复且继续计时')
    await openSleep()
    const beforeAdjust = await stored()
    const overlapNow = await evaluate('Date.now()')
    const overlapResponse = await evaluate(`fetch('/api/health',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({babyId:${JSON.stringify(babyId)},type:'SLEEP',sleepStartTime:new Date(${overlapNow}-120000).toISOString(),sleepEndTime:new Date(${overlapNow}-60000).toISOString(),recordedAt:new Date(${overlapNow}-60000).toISOString()})}).then(async r=>({status:r.status,row:await r.json()}))`)
    assert.equal(overlapResponse.status, 201)
    await click(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim().startsWith('入睡时间'))`)
    await waitFor(`!!document.querySelector('dialog[open]')`, '入睡时间选择器未打开')
    await click(`Array.from(document.querySelector('dialog[open]').querySelectorAll('button')).find(b=>b.textContent.trim()==='提前5分')`)
    await click(`Array.from(document.querySelector('dialog[open]').querySelectorAll('button')).find(b=>b.textContent.trim()==='确定')`)
    await waitTimers(`!!v.sleep && v.sleep.startedAt < ${beforeAdjust.sleep.startedAt}`)
    assert.deepEqual((await stored()).breast, beforeAdjust.breast)
    checks.push('浏览器：亲喂中修改入睡时间，亲喂计时保留')
    const adjustedSleep = (await stored()).sleep
    assert.ok(adjustedSleep.startedAt < Date.parse(overlapResponse.row.sleepEndTime))
    checks.push('浏览器：修改入睡时间可与其他睡眠重叠')
    await closeSleep()
    await click(button('记录'))
    await click(button('补记'))
    await waitFor(`Array.from(document.querySelectorAll('button')).some(b=>b.textContent.trim().startsWith('补记 · ') && b.getAttribute('aria-pressed')==='true')`, '未切换到补记模式')
    await click(`Array.from(document.querySelector('[role="dialog"]').querySelectorAll('button')).find(b=>b.textContent.trim()==='睡眠')`)
    await click(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim().startsWith('只记得睡了多久'))`)
    await click(button('30分钟'))
    await click(button('保存睡眠记录'))
    await waitFor(`!document.querySelector('[role="dialog"]')`, '重叠睡眠补记未保存')
    await waitTimers('!!v.breast && !!v.sleep')
    assert.equal((await stored()).sleep.recordId, adjustedSleep.recordId)
    const overlappingRows = await getSleeps()
    assert.equal(overlappingRows.find(row=>row.id===adjustedSleep.recordId).sleepEndTime, null)
    assert.ok(overlappingRows.some(row=>row.id!==adjustedSleep.recordId && row.sleepEndTime && Date.parse(row.sleepStartTime)<adjustedSleep.startedAt && Date.parse(row.sleepEndTime)>adjustedSleep.startedAt))
    checks.push('浏览器：补记重叠睡眠独立保存，实时亲喂和睡眠保持')
    await openSleep()
    const beforeCancelBreast = (await stored()).breast
    await confirmClick(button('取消本次入睡'), true, /取消本次入睡/)
    await waitTimers('!!v.breast && !v.sleep')
    assert.deepEqual((await stored()).breast, beforeCancelBreast)
    await click(button('开始睡眠'))
    await waitTimers('!!v.breast && !!v.sleep')
    const secondSleep = (await stored()).sleep
    assert.notEqual(secondSleep.recordId, restartedSleep.recordId)
    checks.push('浏览器：亲喂中可取消并重新开始睡眠，亲喂计时保留')
    await click(button('醒了，确认时间'))
    await click(button('确认醒来并保存'))
    await waitFor(`!!document.querySelector('[data-record-toast]')`, '更新睡眠未出现成功提示')
    assert.equal(await evaluate(`document.querySelector('[data-record-toast]').textContent.trim()`), '记录成功')
    assert.equal(await evaluate(`document.querySelector('[data-record-toast]').querySelectorAll('button').length`), 0)
    checks.push('浏览器：更新睡眠只显示记录成功，不提供删除式撤回')
    await waitTimers('!!v.breast && !v.sleep')
    const completed = (await getSleeps()).find(row => row.id === secondSleep.recordId)
    assert.ok(completed.sleepEndTime)
    assert.equal(Date.parse(completed.sleepStartTime), secondSleep.startedAt)
    assert.ok(Date.parse(completed.sleepEndTime) > secondSleep.startedAt)
    checks.push('浏览器：短时睡眠可保存，保留精确起止时间和亲喂活动')
    await openSleep()
    await click(button('开始睡眠'))
    await waitTimers('!!v.breast && !!v.sleep')
    await closeSleep()
    const navigate = () => evaluate(`document.querySelector('a[href="/timeline"]').click()`)
    await navigate()
    await waitFor(`location.pathname === '/timeline' && document.querySelectorAll('[data-active-timer-bar]').length === 2`, '两项快捷计时入口未展示')
    assert.equal(await evaluate(`Array.from(document.querySelectorAll('[data-active-timer-bar]')).every(el=>el.tagName==='BUTTON'&&!el.querySelector('button'))`), true)
    assert.equal(await evaluate(`document.documentElement.scrollWidth <= innerWidth`), true)
    checks.push('浏览器：时间轴同时显示两个仅图标与时间的快捷入口')
    await click(`document.querySelector('[data-timer-kind="breast"]')`)
    await waitFor(`location.pathname === '/nursing' && !!document.querySelector('[role=timer]')`, '亲喂快捷入口未打开')
    const liveBeforeManual = await stored()
    await click(button('手动输入'))
    await click(ariaButton('左侧 5 分钟'))
    await confirmClick(button('取消记录'), true, /取消本次亲喂/)
    assert.deepEqual(await stored(), liveBeforeManual)
    assert.equal(await evaluate(`document.querySelector('[role=timer]').textContent`), '00:00')
    checks.push('浏览器：取消手动补记清空填写，保留两项实时计时')
    await click(button('计时'))
    if (await evaluate(`!!${ariaButton('暂停左侧亲喂')}`)) await click(ariaButton('暂停左侧亲喂'))
    await click(button('保存亲喂'))
    await waitTimers('!v.breast && !!v.sleep')
    await waitFor(`location.pathname === '/timeline' && document.querySelectorAll('[data-active-timer-bar]').length === 1`, '保存后睡眠快捷入口未保留')
    await click(`document.querySelector('[data-timer-kind="sleep"]')`)
    await waitFor(`!!${button('取消本次入睡')}`, '睡眠快捷入口未打开')
    // 验证服务端取消失败时，页面和计时状态均保留，随后可以重试。
    await evaluate(`window.originalFetch=window.fetch;window.fetch=(url,options)=>options?.method==='DELETE'?Promise.resolve(new Response(JSON.stringify({error:'测试取消失败'}),{status:500,headers:{'Content-Type':'application/json'}})):window.originalFetch(url,options)`)
    const failedSleep = (await stored()).sleep
    await confirmClick(button('取消本次入睡'), true, /取消本次入睡/)
    await waitFor(`document.body.innerText.includes('测试取消失败')`, '取消失败未提示')
    assert.equal((await stored()).sleep.recordId, failedSleep.recordId)
    await evaluate('window.fetch=window.originalFetch')
    checks.push('浏览器：取消睡眠失败保留记录和计时，展示错误')
    await confirmClick(button('取消本次入睡'), true, /取消本次入睡/)
    await waitTimers('!v.breast && !v.sleep')
    await closeSleep()
    await waitFor(`!document.querySelector('[data-active-timer-bar]')`, '取消后快捷计时未消失')
    await goHome()
    await openNursing()
    await click(ariaButton('开始左侧亲喂'))
    await delay(1200)
    await click(ariaButton('暂停左侧亲喂'))
    await click(button('保存亲喂'))
    await waitFor(`!!document.querySelector('[data-record-toast] button')`, '保存后未提供撤回')
    const feeds = await evaluate(`fetch('/api/feeding?babyId=${babyId}').then(r=>r.json())`)
    const withdrawnId = feeds[0].id
    await click(`document.querySelector('[data-record-toast] button')`)
    await waitFor(`!document.querySelector('[data-record-toast]')`, '撤回后提示未消失')
    const remainingFeeds = await evaluate(`fetch('/api/feeding?babyId=${babyId}',{cache:'no-store'}).then(r=>r.json())`)
    assert.ok(!remainingFeeds.some(row => row.id === withdrawnId))
    checks.push('浏览器：最右侧撤回可删除刚保存的记录，并更新页面')
    assert.deepEqual(errors, [])
    checks.push('浏览器：取消重试成功，记录删除且快捷入口消失')
    console.log(`亲喂与睡眠浏览器流程通过：${checks.length} 项（393×852）`)
    return checks
  } catch (error) {
    const text = await evaluate?.('document.body.innerText').catch(() => '')
    throw new Error(`${error.message}\n当前页面：${text?.slice(-3500)}`, { cause: error })
  } finally {
    socket?.close()
    if (chrome.exitCode === null) {
      chrome.kill('SIGTERM')
      await Promise.race([new Promise(resolve => chrome.once('exit', resolve)), delay(3000)])
      if (chrome.exitCode === null) chrome.kill('SIGKILL')
    }
    await rm(profile, { recursive: true, force: true })
  }
}
