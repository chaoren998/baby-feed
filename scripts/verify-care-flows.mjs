// 在独立数据库和生产服务器中验证记录、编辑、补记、汇总及家庭权限。
import assert from 'node:assert/strict'
import { mkdtemp, access, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:net'
import { createRequire } from 'node:module'
import { setTimeout as delay } from 'node:timers/promises'
import { verifyCareTimersInBrowser } from './verify-care-timers-browser.mjs'

const root = process.cwd()
const buildRoot = resolve(process.env.CARE_BUILD_ROOT || root)
await access(join(buildRoot,'.next/BUILD_ID')).catch(()=>{throw new Error('请先完成生产构建')})
const require = createRequire(import.meta.url)
const Database = require('better-sqlite3')
const {encode} = require('next-auth/jwt')
const loginPassword = 'Flow-test-password-2026'
const loginHash = require('bcryptjs').hashSync(loginPassword,4)
const directory = await mkdtemp(join(tmpdir(),'baby-feed-flow-tests-'))
const database = join(directory,'flows.db')
const listener = createServer()
await new Promise(resolve=>listener.listen(0,'127.0.0.1',resolve))
const port = listener.address().port
await new Promise(resolve=>listener.close(resolve))
const origin = `http://127.0.0.1:${port}`
const secret = randomBytes(32).toString('hex')
const env = {...process.env,DATABASE_URL:`file:${database}`,NEXTAUTH_URL:origin,NEXTAUTH_SECRET:secret,CORS_ALLOWED_ORIGIN:origin,REMINDER_ENABLED:'false',NODE_ENV:'production'}
const uid = ()=>`c${randomBytes(12).toString('hex')}`
const now = Date.now()
const date = timestamp=>new Date(timestamp+8*3600000).toISOString().slice(0,10)
const today = date(now)
const yesterday = date(now-86400000)
const iso = mins=>new Date(now+mins*60000).toISOString()
const results=[]
let server, db, serverLog=''
try {
  for(let i=0;i<2;i++){
    const migration=spawnSync(process.execPath,['scripts/migrate.mjs'],{cwd:root,env,encoding:'utf8'})
    assert.equal(migration.status,0,migration.stderr)
  }
  db=new Database(database)
  const roles=['OWNER','EDITOR','VIEWER','OUTSIDER']
  const users=[]
  for(const role of roles){
    const id=uid()
    db.prepare('INSERT INTO User(id,name,email,password,createdAt,updatedAt) VALUES (?,?,?,?,?,?)').run(id,role,`${role.toLowerCase()}@example.invalid`,loginHash,iso(0),iso(0))
    const token=await encode({secret,token:{id,sub:id,role:'USER',passwordVersion:0},maxAge:3600})
    users.push({id,role,cookie:`next-auth.session-token=${token}`})
  }
  const babyId=uid()
  db.prepare('INSERT INTO Baby(id,name,birthDate,gender,createdBy,createdAt,updatedAt) VALUES (?,?,?,?,?,?,?)').run(babyId,'流程测试宝宝',iso(-180*1440),'FEMALE',users[0].id,iso(0),iso(0))
  for(const user of users.slice(0,3)){
    db.prepare('INSERT INTO BabyMember(id,babyId,userId,role,createdAt,updatedAt) VALUES (?,?,?,?,?,?)').run(uid(),babyId,user.id,user.role,iso(0),iso(0))
    db.prepare('UPDATE User SET activeBabyId=? WHERE id=?').run(babyId,user.id)
  }
  server=spawn(process.execPath,[join(root,'node_modules/next/dist/bin/next'),'start','-H','127.0.0.1','-p',String(port)],{cwd:buildRoot,env,stdio:['ignore','pipe','pipe']})
  for(const stream of [server.stdout,server.stderr]) stream.on('data',chunk=>{serverLog=(serverLog+String(chunk)).slice(-12000)})
  let ready=false
  for(let i=0;i<150;i++){
    if(server.exitCode!==null)throw new Error(serverLog)
    try{ready=(await fetch(origin+'/api/site/registration-status')).ok}catch{}
    if(ready)break
    await delay(100)
  }
  assert.ok(ready,'生产测试服务器启动失败')
  async function call(label,path,{method='GET',body,user=users[0],expected=200,headers={}}={}){
    const response=await fetch(origin+path,{method,redirect:'manual',headers:{...(user?{Cookie:user.cookie}:{}),Origin:origin,...(body?{'Content-Type':'application/json'}:{}),...headers},...(body?{body:JSON.stringify(body)}:{})})
    const text=await response.text()
    assert.equal(response.status,expected,`${label}: ${method} ${path}: expected ${expected}, got ${response.status}: ${text.slice(0,500)}`)
    results.push({label,status:'通过'})
    return response.headers.get('content-type')?.includes('application/json')?JSON.parse(text):text
  }
  const feedingPath=`/api/feeding?babyId=${babyId}`
  const healthPath=`/api/health?babyId=${babyId}`
  const fpath=id=>`/api/feeding/${id}?babyId=${babyId}`
  const hpath=id=>`/api/health/${id}?babyId=${babyId}`
  const mpath=id=>`/api/memo/${id}?babyId=${babyId}`
  for(const path of ['/','/nursing','/timeline','/stats','/settings','/settings/quick-records','/settings/reminders','/settings/rss','/settings/webhooks','/settings/api-keys']){
    await call(`页面可访问 ${path}`,path)
  }
  await call('未登录无法读取记录',feedingPath,{user:null,expected:401})
  await call('未登录页面跳转到登录','/nursing',{user:null,expected:307})
  await call('登录页面可访问','/login',{user:null})
  const csrfResponse = await fetch(origin+'/api/auth/csrf')
  assert.equal(csrfResponse.status,200)
  const csrf = await csrfResponse.json()
  const csrfCookies = csrfResponse.headers.getSetCookie().map(value=>value.split(';')[0]).join('; ')
  results.push({label:'登录防跨站令牌读取',status:'通过'})
  const signedIn = await fetch(origin+'/api/auth/callback/credentials',{method:'POST',redirect:'manual',headers:{Origin:origin,Cookie:csrfCookies,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({csrfToken:csrf.csrfToken,email:'owner@example.invalid',password:loginPassword,json:'true',callbackUrl:origin})})
  assert.equal(signedIn.status,200,'账号密码登录成功')
  const sessionCookie = signedIn.headers.getSetCookie().map(value=>value.split(';')[0]).join('; ')
  assert.match(sessionCookie,/next-auth.session-token=/)
  results.push({label:'账号密码登录',status:'通过'})
  const sessionResponse = await fetch(origin+'/api/auth/session',{headers:{Cookie:sessionCookie}})
  assert.equal(sessionResponse.status,200)
  assert.equal((await sessionResponse.json()).user.id,users[0].id)
  results.push({label:'登录后会话有效',status:'通过'})
  await call('账户信息读取','/api/user/profile')
  await call('家庭成员权限读取',`/api/babies/${babyId}/members`)
  await call('外部来源无法提交','/api/feeding',{method:'POST',body:{babyId,type:'FORMULA',startTime:iso(-20),formulaAmount:80},headers:{Origin:'https://untrusted.example.invalid'},expected:403})
  for(const user of users.slice(1,3))await call(`${user.role} 可以读取家庭记录`,feedingPath,{user})
  await call('非家庭成员无法读取',feedingPath,{user:users[3],expected:404})
  await call('只读成员无法新增','/api/feeding',{method:'POST',user:users[2],body:{babyId,type:'FORMULA',formulaAmount:80,startTime:iso(-20)},expected:403})
  const formula=await call('奶粉实时记录','/api/feeding',{method:'POST',body:{babyId,type:'FORMULA',formulaAmount:90,startTime:iso(-20)},expected:201})
  await call('奶粉编辑时不能改入其他家庭记录',`/api/feeding/${formula.id}?babyId=${uid()}`,{method:'PUT',body:{formulaAmount:90},expected:404})
  const bottle=await call('瓶喂母乳记录','/api/feeding',{method:'POST',body:{babyId,type:'BREAST_MILK_BOTTLE',breastMilkAmount:75,startTime:iso(-35)},expected:201})
  const solid=await call('辅食记录','/api/feeding',{method:'POST',body:{babyId,type:'SOLID_FOOD',solidFoodName:'南瓜泥',solidFoodAmount:'两勺',startTime:iso(-40)},expected:201})
  const nursing=await call('亲喂左右侧秒数记录','/api/feeding',{method:'POST',body:{babyId,type:'BREAST_MILK',leftBreastSeconds:617,rightBreastSeconds:304,lastBreastSide:'right',startTime:iso(-60)},expected:201})
  assert.equal(nursing.leftBreastSeconds,617);assert.equal(nursing.rightBreastSeconds,304)
  assert.equal(Date.parse(nursing.endTime)-Date.parse(nursing.startTime),921000)
  const short=await call('不足一分钟亲喂','/api/feeding',{method:'POST',body:{babyId,type:'BREAST_MILK',leftBreastSeconds:5,rightBreastSeconds:0,startTime:iso(-8)},expected:201})
  await call('亲喂备注编辑保留秒数',fpath(short.id),{method:'PUT',body:{notes:'短时亲喂'}})
  await call('家庭编辑者修改记录',fpath(formula.id),{method:'PUT',user:users[1],body:{formulaAmount:100}})
  await call('全新的亲喂上次侧别读取',feedingPath+'&latestNursing=1')
  const edited=await call('单侧修改保留另一侧秒数',fpath(nursing.id),{method:'PUT',body:{leftBreastSeconds:480}})
  assert.equal(edited.rightBreastSeconds,304)
  assert.equal(Date.parse(edited.endTime)-Date.parse(edited.startTime),784000)
  await call('只读成员无法编辑',fpath(formula.id),{method:'PUT',user:users[2],body:{formulaAmount:90},expected:403})
  await call('非家庭成员无法编辑',fpath(formula.id),{method:'PUT',user:users[3],body:{formulaAmount:90},expected:404})
  for(const body of [{leftBreastSeconds:6000},{leftBreastSeconds:-1},{leftBreastSeconds:1.5},{leftBreastSeconds:5000,rightBreastSeconds:1000},{lastBreastSide:'invalid'}]){
    await call(`亲喂非法输入被拒绝 ${JSON.stringify(body)}`,'/api/feeding',{method:'POST',body:{babyId,type:'BREAST_MILK',startTime:iso(-120),...body},expected:400})
  }
  await call('亲喂结束不能晚于现在','/api/feeding',{method:'POST',body:{babyId,type:'BREAST_MILK',startTime:iso(20),leftBreastSeconds:60},expected:400})
  const limit=await call('亲喂99分59秒边界','/api/feeding',{method:'POST',body:{babyId,type:'BREAST_MILK',leftBreastSeconds:5999,rightBreastSeconds:0,startTime:iso(-180)},expected:201})
  assert.equal(limit.leftBreastDuration+limit.rightBreastDuration,99)
  const backfill=await call('亲喂补记到昨天','/api/feeding',{method:'POST',body:{babyId,type:'BREAST_MILK',leftBreastSeconds:600,rightBreastSeconds:300,startTime:`${yesterday}T14:00:00+08:00`},expected:201})
  const latest=await call('上次亲喂不受旧补记覆盖',feedingPath+'&latestNursing=1')
  assert.equal(latest.id,short.id)
  await call('历史时间轴能查到补记',feedingPath+'&date='+yesterday)
  for(const [type,fields] of [['WEIGHT',{weight:7.8}],['HEIGHT',{height:68.5}],['TEMPERATURE',{temperature:36.8}],['MEDICATION',{medicationName:'测试药物',medicationDose:'1ml'}],['VACCINE',{vaccineName:'测试疫苗',vaccineDoseNumber:1,vaccineTotalDoses:3}],['AD_VITAMIN',{adGiven:true,vitaminDGiven:false}],['TOOTH_ERUPTION',{toothCodes:['61']}],['CUSTOM',{customName:'测试观察'}]]){
    const row=await call(`${type} 新增`,'/api/health',{method:'POST',body:{babyId,type,recordedAt:iso(-45),...fields},expected:201})
    await call(`${type} 编辑`,hpath(row.id),{method:'PUT',body:{notes:'流程测试备注'}})
  }
  const diaper=await call('臭臭颜色形状量级红屁股独立保存','/api/health',{method:'POST',body:{babyId,type:'DIAPER',diaperType:'BOTH',stoolColor:'黄色',stoolShapes:['糊状','奶瓣'],stoolAmount:'适中',diaperRash:true,recordedAt:iso(-15)},expected:201})
  assert.deepEqual(JSON.parse(diaper.stoolShapes),['糊状','奶瓣']);assert.equal(diaper.diaperRash,true)
  const changed=await call('编辑臭臭颜色保留其他字段',hpath(diaper.id),{method:'PUT',body:{stoolColor:'绿色'}})
  assert.deepEqual(JSON.parse(changed.stoolShapes),['糊状','奶瓣']);assert.equal(changed.diaperRash,true)
  const pee=await call('切回嘘嘘清除臭臭保留红屁股',hpath(diaper.id),{method:'PUT',body:{diaperType:'PEE'}})
  assert.equal(pee.stoolColor,null);assert.equal(pee.stoolShapes,null);assert.equal(pee.diaperRash,true)
  const legacy=await call('旧尿布状态文本兼容','/api/health',{method:'POST',body:{babyId,type:'DIAPER',diaperType:'BOTH',diaperStatus:'黄色 · 糊状 · 适中 · 红屁股：没有',recordedAt:iso(-30)},expected:201})
  assert.equal(legacy.stoolColor,'黄色');assert.equal(legacy.diaperRash,false)
  await call('形状重复被拒绝','/api/health',{method:'POST',body:{babyId,type:'DIAPER',diaperType:'POOP',stoolShapes:['糊状','糊状'],recordedAt:iso(-5)},expected:400})
  await call('非法颜色被拒绝',hpath(legacy.id),{method:'PUT',body:{stoolColor:'蓝色'},expected:400})
  const cleared=await call('清除臭臭独立字段',hpath(legacy.id),{method:'PUT',body:{stoolColor:null,stoolShapes:[],stoolAmount:null,diaperRash:null}})
  assert.equal(cleared.stoolColor,null);assert.equal(cleared.stoolShapes,null);assert.equal(cleared.diaperRash,null)
  const sleep=await call('实时入睡创建','/api/health',{method:'POST',body:{babyId,type:'SLEEP',sleepStartTime:iso(-4),recordedAt:iso(-4)},expected:201})
  const sameSleep=await call('重复点击入睡保持同一睡眠','/api/health',{method:'POST',body:{babyId,type:'SLEEP',sleepStartTime:iso(-4),recordedAt:iso(-4)},expected:200})
  assert.equal(sameSleep.id,sleep.id)
  const adjusted=await call('入睡时间向前校正',hpath(sleep.id),{method:'PUT',body:{sleepStartTime:iso(-14),recordedAt:iso(-14)}})
  assert.equal(adjusted.sleepEndTime,null)
  const closed=await call('醒来保存结束同一条睡眠',hpath(sleep.id),{method:'PUT',body:{sleepEndTime:iso(-1)}})
  assert.equal(closed.id,sleep.id);assert.equal(closed.recordedAt,closed.sleepEndTime)
  await call('倒置睡眠时间被拒绝',hpath(sleep.id),{method:'PUT',body:{sleepEndTime:iso(-30)},expected:400})
  const crossSleep=await call('睡眠跨午夜补记','/api/health',{method:'POST',body:{babyId,type:'SLEEP',sleepStartTime:`${yesterday}T23:40:00+08:00`,sleepEndTime:`${today}T05:35:00+08:00`,recordedAt:`${today}T05:35:00+08:00`},expected:201})
  const previousDay=await call('入睡日可查看跨日睡眠',healthPath+'&date='+yesterday)
  const currentDay=await call('醒来日可查看跨日睡眠',healthPath+'&date='+today)
  assert.ok(previousDay.some(r=>r.id===crossSleep.id));assert.ok(currentDay.some(r=>r.id===crossSleep.id))
  const memo=await call('备忘安排未来时间','/api/memo',{method:'POST',body:{babyId,title:'明天带尿布',content:'两片',scheduledAt:iso(1440)},expected:201})
  await call('备忘列表读取',`/api/memo?babyId=${babyId}`)
  const complete=await call('备忘标记完成',mpath(memo.id),{method:'PUT',body:{completed:true}})
  assert.equal(complete.completed,true)
  const keys=['BREAST_MILK','FORMULA','SLEEP','DIAPER','HEIGHT','SOLID_FOOD']
  const quick=await call('自定义快捷记录保存','/api/user/quick-records',{method:'PUT',body:{keys}})
  assert.deepEqual(quick.keys,keys)
  const restored=await call('自定义快捷记录重新读取','/api/user/quick-records')
  assert.deepEqual(restored.keys,keys)
  await call('无效快捷项目被拒绝','/api/user/quick-records',{method:'PUT',body:{keys:['invalid']},expected:400})
  const stats=await call('统计汇总读取',`/api/stats?babyId=${babyId}&days=7`)
  const todayStats=stats.lastDays.find(d=>d.date===today)
  assert.equal(todayStats.formulaCount,1);assert.equal(todayStats.totalFormulaAmount,100)
  assert.equal(todayStats.peeCount,2);assert.equal(todayStats.poopCount,1);assert.equal(todayStats.diaperCount,2)
  assert.equal(todayStats.breastFeedingCount,3)
  await call('时间轴可用日期',`/api/timeline-dates?babyId=${babyId}`)
  const context = await call('跨日距离上次上下文', `/api/timeline-context?babyId=${babyId}`)
  assert.ok(context.some(row => row.id === formula.id))
  assert.ok(context.every(row => Object.keys(row).sort().join(',') === 'id,recordType,time,type'))
  await call('只读成员可读距离上次', `/api/timeline-context?babyId=${babyId}`, {user:users[2]})
  await call('其他家庭不可读距离上次', `/api/timeline-context?babyId=${babyId}`, {user:users[3],expected:404})
  await call('未登录不可读距离上次', `/api/timeline-context?babyId=${babyId}`, {user:null,expected:401})
  const reminder = await call('提醒规则创建', '/api/reminders', {method:'POST',body:{babyId,name:'喂养间隔测试',triggerType:'interval',triggerConfig:{sourceType:'feeding',intervalMinutes:180},notifyTitle:'测试提醒',enabled:false},expected:201})
  const reminders = await call('提醒列表读取', `/api/reminders?babyId=${babyId}`)
  assert.ok(reminders.some(row=>row.id===reminder.id))
  await call('提醒规则编辑', `/api/reminders/${reminder.id}`, {method:'PUT',body:{name:'更新测试提醒',enabled:false}})
  await call('只读成员不能创建提醒', '/api/reminders', {method:'POST',user:users[2],body:{babyId,name:'无权限',triggerType:'interval',triggerConfig:{sourceType:'feeding',intervalMinutes:180},notifyTitle:'测试',enabled:false},expected:403})
  await call('提醒规则删除', `/api/reminders/${reminder.id}`, {method:'DELETE'})
  const remindersAfterDelete = await call('删除后提醒列表一致', `/api/reminders?babyId=${babyId}`)
  assert.ok(!remindersAfterDelete.some(row=>row.id===reminder.id))
  await call('只读成员可以读取统计',`/api/stats?babyId=${babyId}&days=7`,{user:users[2]})
  await call('非家庭成员不能读取统计',`/api/stats?babyId=${babyId}&days=7`,{user:users[3],expected:404})
  await call('只读成员不能删除',fpath(formula.id),{method:'DELETE',user:users[2],expected:403})
  await call('删除辅食测试记录',fpath(solid.id),{method:'DELETE'})
  await call('删除尿布测试记录',hpath(legacy.id),{method:'DELETE'})
  await call('删除备忘测试记录',mpath(memo.id),{method:'DELETE'})
  const feedAfterDelete=await call('删除后记录列表一致',feedingPath)
  assert.ok(!feedAfterDelete.some(r=>r.id===solid.id))
  await call('已删除记录无法编辑',fpath(solid.id),{method:'PUT',body:{notes:'不存在'},expected:404})
  const overlapBabyId=uid()
  db.prepare('INSERT INTO Baby(id,name,birthDate,gender,createdBy,createdAt,updatedAt) VALUES (?,?,?,?,?,?,?)').run(overlapBabyId,'睡眠时间测试宝宝',iso(-180*1440),'FEMALE',users[0].id,iso(0),iso(0))
  db.prepare('INSERT INTO BabyMember(id,babyId,userId,role,createdAt,updatedAt) VALUES (?,?,?,?,?,?)').run(uid(),overlapBabyId,users[0].id,'OWNER',iso(0),iso(0))
  const sleepBody=(start,end)=>({babyId:overlapBabyId,type:'SLEEP',sleepStartTime:iso(start),sleepEndTime:iso(end),recordedAt:iso(end)})
  const completedSleep=await call('完成睡眠独立保存','/api/health',{method:'POST',body:sleepBody(-45,-20),expected:201})
  const overlappedSleep=await call('同一时段睡眠可分别保存','/api/health',{method:'POST',body:sleepBody(-40,-15),expected:201})
  assert.notEqual(overlappedSleep.id,completedSleep.id)
  const openSleep=await call('已有完成睡眠时可开始新睡眠','/api/health',{method:'POST',body:{babyId:overlapBabyId,type:'SLEEP',sleepStartTime:iso(-25),recordedAt:iso(-25)},expected:201})
  const duplicateStart=await call('相近入睡时间复用当前睡眠','/api/health',{method:'POST',body:{babyId:overlapBabyId,type:'SLEEP',sleepStartTime:iso(-20),recordedAt:iso(-20)},expected:200})
  assert.equal(duplicateStart.id,openSleep.id)
  await call('正在睡眠可调整为与完成睡眠重叠',`/api/health/${openSleep.id}?babyId=${overlapBabyId}`,{method:'PUT',body:{sleepStartTime:iso(-35),recordedAt:iso(-35)}})
  const savedOverlap=await call('补记重叠睡眠保留当前活动','/api/health',{method:'POST',body:sleepBody(-30,-10),expected:201})
  assert.notEqual(savedOverlap.id,openSleep.id)
  const sleepRows=await call('重叠补记后的记录核对',`/api/health?babyId=${overlapBabyId}&type=SLEEP`)
  assert.equal(sleepRows.find(row=>row.id===openSleep.id).sleepEndTime,null)
  assert.equal(sleepRows.filter(row=>row.id===openSleep.id).length,1)
  await call('重叠睡眠仍可结束指定记录',`/api/health/${openSleep.id}?babyId=${overlapBabyId}`,{method:'PUT',body:{sleepEndTime:iso(-5)}})
  await call('睡眠倒置时间仍被拒绝','/api/health',{method:'POST',body:sleepBody(-10,-20),expected:400})
  await call('亲喂99分59秒仍被限制','/api/feeding',{method:'POST',body:{babyId:overlapBabyId,type:'BREAST_MILK',startTime:iso(-180),leftBreastSeconds:6000,rightBreastSeconds:0},expected:400})
  await call('亲喂结束不能晚于现在仍被限制','/api/feeding',{method:'POST',body:{babyId:overlapBabyId,type:'BREAST_MILK',startTime:iso(1),leftBreastSeconds:60,rightBreastSeconds:0},expected:400})
  if (process.argv.includes('--browser')) {
    const browserBabyId = uid()
    db.prepare('INSERT INTO Baby(id,name,birthDate,gender,createdBy,createdAt,updatedAt) VALUES (?,?,?,?,?,?,?)').run(browserBabyId,'计时测试宝宝',iso(-180*1440),'FEMALE',users[0].id,iso(0),iso(0))
    db.prepare('INSERT INTO BabyMember(id,babyId,userId,role,createdAt,updatedAt) VALUES (?,?,?,?,?,?)').run(uid(),browserBabyId,users[0].id,'OWNER',iso(0),iso(0))
    db.prepare('UPDATE User SET activeBabyId=? WHERE id=?').run(browserBabyId,users[0].id)
    const checks = await verifyCareTimersInBrowser({ origin, cookie: users[0].cookie.split('=').slice(1).join('='), babyId: browserBabyId })
    results.push(...checks.map(label => ({ label, status: '通过' })))
  }
  console.log(`流程集成测试通过：${results.length} 项`)
  if(process.env.CARE_FLOW_REPORT)await writeFile(process.env.CARE_FLOW_REPORT,JSON.stringify({result:'通过',checks:results.length,cases:results},null,2)+'\n')
} catch(error) {
  console.error(`流程集成测试失败，已通过 ${results.length} 项：${error.message}`)
  if(process.env.CARE_FLOW_REPORT)await writeFile(process.env.CARE_FLOW_REPORT,JSON.stringify({result:'失败',checks:results.length,cases:results,error:error.message},null,2)+'\n')
  process.exitCode=1
} finally {
  if(server && server.exitCode===null){server.kill('SIGTERM');await Promise.race([new Promise(r=>server.once('exit',r)),delay(3000)]);if(server.exitCode===null)server.kill('SIGKILL')}
  db?.close()
  await rm(directory,{recursive:true,force:true})
}
