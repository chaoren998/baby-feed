// 对指定线上地址进行页面、接口和真实浏览器验收。仅操作本次创建的测试账号和宝宝。
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { verifyCareTimersInBrowser } from './verify-care-timers-browser.mjs'
import { verifyOnlineTimelineInBrowser } from './verify-online-timeline-browser.mjs'

const origin = process.env.ONLINE_CARE_ORIGIN
assert.ok(origin && /^https?:\/\//.test(origin), '必须指定 ONLINE_CARE_ORIGIN')
const manifestPath = process.env.ONLINE_CARE_MANIFEST
const reportPath = process.env.ONLINE_CARE_REPORT
assert.ok(manifestPath && reportPath, '必须指定测试账号清单和测试报告路径')
const resumed = process.env.ONLINE_CARE_RESUME === 'true' ? JSON.parse(await readFile(manifestPath,'utf8')) : null
if (resumed) assert.equal(resumed.origin,origin,'恢复测试必须使用相同线上地址')
const runId = resumed?.runId || process.env.ONLINE_CARE_RUN_ID || 'care-' + randomBytes(6).toString('hex')
assert.match(runId,/^[a-z0-9-]+$/,'测试批次名称无效')
const ownerCookiePath = process.env.ONLINE_CARE_OWNER_COOKIE_FILE
const accessManager = ownerCookiePath ? {cookie:(await readFile(ownerCookiePath,'utf8')).trim()} : null
const password = resumed?.accounts[0]?.password || 'Care-' + randomBytes(16).toString('hex') + '-2026'
const accounts = resumed?.accounts || []
const cases = []
const now = Date.now()
const iso = minutes => new Date(now + minutes * 60000).toISOString()
const day = ms => new Date(ms + 8 * 3600000).toISOString().slice(0, 10)
const today = day(now), yesterday = day(now - 86400000), older = day(now - 3 * 86400000)
let babyId, browserBabyId

async function saveManifest() {
  await writeFile(manifestPath, JSON.stringify({runId,origin,accounts,babyId,browserBabyId},null,2), {mode:0o600})
}

async function call(label, path, {method='GET',body,user=accounts[0],expected=200,headers={}}={}) {
  const options={method,redirect:'manual',headers:{Origin:origin,...(user?.cookie?{Cookie:user.cookie}:{}),...(body?{'Content-Type':'application/json'}:{}),...headers},...(body?{body:JSON.stringify(body)}:{})}
  let response
  for(let attempt=0;attempt<3;attempt++) {
    response=await fetch(origin + path,options)
    if(response.status!==429 || expected===429 || attempt===2)break
    const retryAfter=Number(response.headers.get('retry-after'))
    assert.ok(Number.isFinite(retryAfter) && retryAfter>0 && retryAfter<=900,'限流等待时间无效')
    await response.text()
    console.log(`等待接口频率限制：${label}（${retryAfter}秒）`)
    await delay((retryAfter+1)*1000)
  }
  const text = await response.text()
  assert.equal(response.status,expected,`${label}：预期 ${expected}，实际 ${response.status}，${text.slice(0,250)}`)
  cases.push({label,result:'通过'})
  return response.headers.get('content-type')?.includes('application/json') ? JSON.parse(text) : text
}

async function registerAndLogin(role) {
  const email = `${runId}-${role.toLowerCase()}@example.invalid`
  if (accessManager) {
    await call(`测试邮箱授权 ${role}`, '/api/account-access', {method:'POST',user:accessManager,body:{email},expected:201})
  }
  const registered = await call(`测试账号注册 ${role}`, '/api/auth/register', {method:'POST',user:null,body:{email,name:'线上验收'+role,password},expected:201})
  accounts.push({id:registered.id,email,role,password})
  await saveManifest()
  const account = accounts[accounts.length-1]
  const csrfResponse = await fetch(origin+'/api/auth/csrf')
  assert.equal(csrfResponse.status,200)
  const csrf = await csrfResponse.json()
  const cookies = csrfResponse.headers.getSetCookie().map(value=>value.split(';')[0]).join('; ')
  const login = await fetch(origin+'/api/auth/callback/credentials',{method:'POST',redirect:'manual',headers:{Origin:origin,Cookie:cookies,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({csrfToken:csrf.csrfToken,email,password,json:'true',callbackUrl:origin})})
  assert.equal(login.status,200)
  account.cookie=login.headers.getSetCookie().map(value=>value.split(';')[0]).join('; ')
  assert.match(account.cookie,/session-token=/)
  await saveManifest()
  const session = await call(`测试账号登录 ${role}`, '/api/auth/session', {user:account})
  assert.equal(session.user.id,account.id)
  return account
}

try {
  await call('未登录公开注册设置', '/api/site/registration-status', {user:null})
  if (resumed) {
    assert.deepEqual(accounts.map(row=>row.role),['OWNER','EDITOR','VIEWER'])
    for (const account of accounts) assert.equal((await call(`恢复测试会话 ${account.role}`,'/api/auth/session',{user:account})).user.id,account.id)
  } else {
    for (const role of ['OWNER','EDITOR','VIEWER']) await registerAndLogin(role)
  }
  const owner=accounts[0],editor=accounts[1],viewer=accounts[2]
  const baby = await call('建立线上验收宝宝','/api/babies',{method:'POST',body:{name:'线上流程测试宝宝',birthDate:iso(-200*1440),gender:'FEMALE'},expected:201})
  babyId=baby.id
  await saveManifest()
  await call('设置验收宝宝','/api/user/profile',{method:'PUT',body:{activeBabyId:babyId}})
  await call('默认快捷入口','/api/user/quick-records',{method:'PUT',body:{keys:['BREAST_MILK','FORMULA','SLEEP','DIAPER','HEIGHT','SOLID_FOOD']}})
  for (const account of [editor,viewer]) {
    const invitation = await call(`创建${account.role}邀请`, `/api/babies/${babyId}/invites`, {method:'POST',body:{role:account.role,expiresInDays:1},expected:201})
    const joined = await call(`${account.role}加入测试家庭`, '/api/baby-invites/accept', {method:'POST',user:account,body:{code:invitation.code}})
    assert.equal(joined.babyId,babyId)
  }
  const feedPath=`/api/feeding?babyId=${babyId}`,healthPath=`/api/health?babyId=${babyId}`
  for (const path of ['/','/timeline','/nursing','/stats','/settings','/settings/quick-records','/settings/reminders','/settings/rss','/settings/webhooks','/settings/api-keys']) await call(`线上页面 ${path}`,path)
  await call('未登录不可读取记录',feedPath,{user:null,expected:401})
  await call('外部来源不可写入记录','/api/feeding',{method:'POST',headers:{Origin:'https://untrusted.example.invalid'},body:{babyId,type:'FORMULA',startTime:iso(-20),formulaAmount:90},expected:403})
  const formula=await call('奶粉记录','/api/feeding',{method:'POST',body:{babyId,type:'FORMULA',formulaAmount:90,startTime:iso(-20),notes:'线上验收奶粉记录'},expected:201})
  await call('奶粉修改',`/api/feeding/${formula.id}?babyId=${babyId}`,{method:'PUT',body:{formulaAmount:100}})
  await call('瓶喂记录','/api/feeding',{method:'POST',body:{babyId,type:'BREAST_MILK_BOTTLE',breastMilkAmount:120,startTime:iso(-45)},expected:201})
  await call('辅食记录','/api/feeding',{method:'POST',body:{babyId,type:'SOLID_FOOD',solidFoodName:'示例南瓜泥',solidFoodAmount:'两勺',startTime:iso(-70)},expected:201})
  const nursing=await call('亲喂双侧时长','/api/feeding',{method:'POST',body:{babyId,type:'BREAST_MILK',leftBreastSeconds:617,rightBreastSeconds:304,lastBreastSide:'right',startTime:iso(-90)},expected:201})
  assert.equal(Date.parse(nursing.endTime)-Date.parse(nursing.startTime),921000)
  await call('亲喂短时编辑','/api/feeding',{method:'POST',body:{babyId,type:'BREAST_MILK',leftBreastSeconds:24,rightBreastSeconds:0,startTime:iso(-100)},expected:201})
  await call('亲喂历史补记','/api/feeding',{method:'POST',body:{babyId,type:'BREAST_MILK',leftBreastSeconds:600,rightBreastSeconds:300,startTime:`${yesterday}T10:00:00+08:00`},expected:201})
  await call('历史奶粉补记','/api/feeding',{method:'POST',body:{babyId,type:'FORMULA',formulaAmount:80,startTime:`${older}T08:00:00+08:00`,notes:'线上验收历史记录'},expected:201})
  await call('亲喂时长边界','/api/feeding',{method:'POST',body:{babyId,type:'BREAST_MILK',leftBreastSeconds:6000,rightBreastSeconds:0,startTime:iso(-180)},expected:400})
  await call('亲喂结束时间校验','/api/feeding',{method:'POST',body:{babyId,type:'BREAST_MILK',leftBreastSeconds:60,rightBreastSeconds:0,startTime:iso(1)},expected:400})
  for (const [type,fields] of [['WEIGHT',{weight:8.2}],['HEIGHT',{height:70}],['TEMPERATURE',{temperature:36.8}],['MEDICATION',{medicationName:'示例药物',medicationDose:'1ml'}],['VACCINE',{vaccineName:'示例疫苗',vaccineManufacturer:'示例厂家',vaccineDoseNumber:2,vaccineTotalDoses:3}],['AD_VITAMIN',{adGiven:true,vitaminDGiven:true}],['TOOTH_ERUPTION',{toothCodes:['61','71']}],['CUSTOM',{customName:'皮肤观察'}]]) {
    const row=await call(`${type}新增`,'/api/health',{method:'POST',body:{babyId,type,recordedAt:iso(-65),notes:'线上验收：用于检查完整记录内容与一行备注展示。'+ '完整备注。'.repeat(15),...fields},expected:201})
    await call(`${type}修改`,`/api/health/${row.id}?babyId=${babyId}`,{method:'PUT',body:{notes:'线上验收：修改后的完整备注。'+'完整内容。'.repeat(15)}})
  }
  const diaper=await call('尿布完整字段','/api/health',{method:'POST',body:{babyId,type:'DIAPER',diaperType:'BOTH',stoolColor:'黄色',stoolShapes:['糊状','奶瓣'],stoolAmount:'适中',diaperRash:true,recordedAt:iso(-25)},expected:201})
  assert.deepEqual(JSON.parse(diaper.stoolShapes),['糊状','奶瓣'])
  const changedDiaper=await call('尿布颜色修改',`/api/health/${diaper.id}?babyId=${babyId}`,{method:'PUT',body:{stoolColor:'绿色'}})
  assert.equal(changedDiaper.diaperRash,true)
  const firstSleep=await call('睡眠补记','/api/health',{method:'POST',body:{babyId,type:'SLEEP',sleepStartTime:iso(-180),sleepEndTime:iso(-150),recordedAt:iso(-150)},expected:201})
  const secondSleep=await call('重叠睡眠独立补记','/api/health',{method:'POST',body:{babyId,type:'SLEEP',sleepStartTime:iso(-170),sleepEndTime:iso(-140),recordedAt:iso(-140)},expected:201})
  assert.notEqual(firstSleep.id,secondSleep.id)
  const openSleep=await call('实时入睡','/api/health',{method:'POST',body:{babyId,type:'SLEEP',sleepStartTime:iso(-5),recordedAt:iso(-5)},expected:201})
  const duplicateSleep=await call('重复入睡保护','/api/health',{method:'POST',body:{babyId,type:'SLEEP',sleepStartTime:iso(-3),recordedAt:iso(-3)},expected:200})
  assert.equal(openSleep.id,duplicateSleep.id)
  await call('入睡时间可重叠修改',`/api/health/${openSleep.id}?babyId=${babyId}`,{method:'PUT',body:{sleepStartTime:iso(-175),recordedAt:iso(-175)}})
  await call('结束指定睡眠',`/api/health/${openSleep.id}?babyId=${babyId}`,{method:'PUT',body:{sleepEndTime:iso(-2)}})
  await call('倒置睡眠校验','/api/health',{method:'POST',body:{babyId,type:'SLEEP',sleepStartTime:iso(-20),sleepEndTime:iso(-30),recordedAt:iso(-30)},expected:400})
  const ongoingSleep=await call('时间轴未结束睡眠','/api/health',{method:'POST',body:{babyId,type:'SLEEP',sleepStartTime:iso(-1),recordedAt:iso(-1)},expected:201})
  await call('只读可查看家庭记录',feedPath,{user:viewer})
  await call('只读不可新增','/api/feeding',{method:'POST',user:viewer,body:{babyId,type:'FORMULA',formulaAmount:90,startTime:iso(-10)},expected:403})
  await call('只读不可修改',`/api/feeding/${formula.id}?babyId=${babyId}`,{method:'PUT',user:viewer,body:{formulaAmount:120},expected:403})
  await call('只读不可删除',`/api/feeding/${formula.id}?babyId=${babyId}`,{method:'DELETE',user:viewer,expected:403})
  await call('家庭编辑者可修改',`/api/feeding/${formula.id}?babyId=${babyId}`,{method:'PUT',user:editor,body:{formulaAmount:110}})
  const privateBaby=await call('建立隔离测试宝宝','/api/babies',{method:'POST',body:{name:'权限隔离测试',birthDate:iso(-200*1440),gender:'MALE'},expected:201})
  await call('非家庭成员不可读取',`/api/feeding?babyId=${privateBaby.id}`,{user:viewer,expected:404})
  const memo=await call('备忘创建','/api/memo',{method:'POST',body:{babyId,title:'线上测试备忘',content:'完整测试内容',scheduledAt:iso(1440)},expected:201})
  await call('备忘完成',`/api/memo/${memo.id}?babyId=${babyId}`,{method:'PUT',body:{completed:true}})
  await call('备忘读取',`/api/memo?babyId=${babyId}`)
  const rule=await call('提醒创建','/api/reminders',{method:'POST',body:{babyId,name:'线上验收提醒',triggerType:'interval',triggerConfig:{sourceType:'feeding',intervalMinutes:180},notifyTitle:'线上测试',enabled:false},expected:201})
  await call('提醒修改',`/api/reminders/${rule.id}`,{method:'PUT',body:{name:'修改后线上验收提醒',enabled:false}})
  await call('提醒读取',`/api/reminders?babyId=${babyId}`)
  await call('提醒执行日志','/api/reminders/logs')
  const rss=await call('私密日报订阅','/api/rss-subscriptions',{method:'POST',body:{babyId,name:'线上验收日报',feedDays:7,compareDays:3,includeToday:true,active:true},expected:201})
  const rssXml=await call('私密日报读取',`/api/rss/feeding/${rss.id}?token=${rss.token}&format=xml`,{user:null})
  assert.match(rssXml,/<rss/)
  await call('私密日报密钥错误被拒绝',`/api/rss/feeding/${rss.id}?token=invalid`,{user:null,expected:401})
  const rssHtml=await call('日报HTML阅读',`/api/rss/feeding/${rss.id}?token=${rss.token}&format=html`,{user:null})
  assert.match(rssHtml,/日报/)
  const key=await call('API Key创建','/api/user/api-keys',{method:'POST',body:{name:'线上验收临时Key',expiresInDays:1},expected:201})
  await call('API Key读取家庭数据',feedPath,{user:null,headers:{Authorization:'Bearer '+key.key}})
  await call('API Key日志读取','/api/user/api-key-logs')
  await call('API Key吊销','/api/user/api-keys',{method:'DELETE',body:{keyId:key.id}})
  await call('吊销Key不可继续读取',feedPath,{user:null,headers:{Authorization:'Bearer '+key.key},expected:401})
  await call('Webhook配置读取','/api/webhooks')
  await call('Webhook投递日志读取','/api/webhooks/deliveries')
  const stats=await call('统计汇总',`/api/stats?babyId=${babyId}&days=7`)
  assert.ok(stats.lastDays.some(row=>row.date===today))
  await call('每日统计',`/api/stats/day?babyId=${babyId}&date=${today}`)
  await call('睡眠汇总',`/api/sleep-summary?babyId=${babyId}&date=${today}`)
  const context=await call('跨日距离上次',`/api/timeline-context?babyId=${babyId}`)
  assert.ok(context.some(row=>row.id===ongoingSleep.id))
  await call('时间轴日期列表',`/api/timeline-dates?babyId=${babyId}`)
  const ownerToken=owner.cookie.split('; ').find(part=>part.includes('session-token=')).split('=').slice(1).join('=')
  const browserCases=await verifyOnlineTimelineInBrowser({origin,cookie:ownerToken,babyId,today,yesterday,older})
  cases.push(...browserCases.map(label=>({label,result:'通过'})))
  const browserBaby=await call('实时计时浏览器验收宝宝','/api/babies',{method:'POST',body:{name:'计时测试宝宝',birthDate:iso(-200*1440),gender:'FEMALE'},expected:201})
  browserBabyId=browserBaby.id
  await saveManifest()
  await call('切换实时计时验收宝宝','/api/user/profile',{method:'PUT',body:{activeBabyId:browserBabyId}})
  const timerCases=await verifyCareTimersInBrowser({origin,cookie:ownerToken,babyId:browserBabyId})
  cases.push(...timerCases.map(label=>({label,result:'通过'})))
  await call('测试备忘删除',`/api/memo/${memo.id}?babyId=${babyId}`,{method:'DELETE'})
  await call('测试提醒删除',`/api/reminders/${rule.id}`,{method:'DELETE'})
  await call('测试日报删除',`/api/rss-subscriptions/${rss.id}`,{method:'DELETE'})
  await writeFile(reportPath,JSON.stringify({result:'通过',origin,checks:cases.length,cases,runId},null,2),{mode:0o600})
  console.log(`线上整体流程通过：${cases.length} 项`)
} catch (error) {
  await saveManifest()
  await writeFile(reportPath,JSON.stringify({result:'失败',origin,checks:cases.length,cases,error:error.message,runId},null,2),{mode:0o600})
  console.error(`线上流程失败，已通过 ${cases.length} 项：${error.message}`)
  process.exitCode=1
}
