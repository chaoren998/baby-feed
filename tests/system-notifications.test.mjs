import test from 'node:test'
import assert from 'node:assert/strict'
import { createECDH, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { isIOSDevice, systemNotificationReadiness, parseIOSPushSubscription } from '../lib/system-notifications-policy.ts'

const iphone='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15'
const environment={userAgent:iphone,standalone:true,secure:true,pushSupported:true,notificationSupported:true,serviceWorkerSupported:true}

test('system notification switch is offered only on iOS and checks installation, secure connection and capabilities',()=>{
  assert.equal(systemNotificationReadiness(environment),'ready')
  for(const userAgent of ['Mozilla/5.0 (Linux; Android 15)','Mozilla/5.0 (Windows NT 10.0)','Mozilla/5.0 (Macintosh; Intel Mac OS X)'])assert.equal(systemNotificationReadiness({...environment,userAgent}),'hidden')
  assert.equal(isIOSDevice('Mozilla/5.0 (Macintosh)','MacIntel',5),true)
  assert.equal(systemNotificationReadiness({...environment,secure:false}),'https')
  assert.equal(systemNotificationReadiness({...environment,standalone:false}),'install')
  for(const key of ['pushSupported','notificationSupported','serviceWorkerSupported'])assert.equal(systemNotificationReadiness({...environment,[key]:false}),'unsupported')
})

test('iOS push subscriptions accept only Apple HTTPS endpoints and valid-sized encryption keys',()=>{
  const key=createECDH('prime256v1');key.generateKeys()
  const input={endpoint:'https://web.push.apple.com/QF/test',keys:{p256dh:key.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url')}}
  assert.deepEqual(parseIOSPushSubscription(input),input)
  for(const endpoint of ['http://web.push.apple.com/QF/test','https://web.push.apple.com.evil.test/QF/test','https://127.0.0.1/QF/test','https://web.push.apple.com:8443/QF/test','https://user@web.push.apple.com/QF/test','https://web.push.apple.com/'])assert.equal(parseIOSPushSubscription({...input,endpoint}),null)
  for(const keys of [{p256dh:'bad',auth:input.keys.auth},{p256dh:input.keys.p256dh,auth:'bad'}])assert.equal(parseIOSPushSubscription({...input,keys}),null)
})

test('service worker displays a visible notification with a stable tag and opens the reminder manager',async()=>{
  const handlers=new Map(),notifications=[],opened=[]
  const context={URL,fetch:()=>Promise.resolve({}),caches:{},self:{location:{origin:'https://baby.example'},addEventListener:(name,handler)=>handlers.set(name,handler),registration:{showNotification:async(title,options)=>notifications.push({title,options})},clients:{matchAll:async()=>[],openWindow:async(url)=>opened.push(url)}}}
  runInNewContext(readFileSync(new URL('../public/sw.js',import.meta.url),'utf8'),context)
  let task;handlers.get('push')({data:{json:()=>({title:'该喂奶了',body:'宝宝的定时提醒',tag:'reminder-event',url:'https://malicious.test'})},waitUntil:p=>task=p});await task
  assert.equal(notifications[0].title,'该喂奶了');assert.equal(notifications[0].options.tag,'reminder-event');assert.equal(notifications[0].options.data.url,'/settings/reminders')
  let closed=false;handlers.get('notificationclick')({notification:{close:()=>closed=true,data:{url:'https://malicious.test'}},waitUntil:p=>task=p});await task
  assert.equal(closed,true);assert.deepEqual(opened,['https://baby.example/settings/reminders'])
})

test('permission request starts from switch tap and the switch becomes enabled only after subscription is saved',()=>{
  const component=readFileSync(new URL('../components/SystemNotificationSetting.tsx',import.meta.url),'utf8')
  assert.match(component,/if\(readiness==='hidden'\)return null/)
  assert.match(component,/role="switch" aria-label="系统提示" aria-checked=\{enabled\}/)
  const enable=component.slice(component.indexOf('// Request permission'))
  assert.ok(enable.indexOf('Notification.requestPermission()')<enable.indexOf('pushManager.getSubscription()'))
  assert.ok(enable.indexOf("method:'POST'")<enable.indexOf('setEnabled(true)'))
  assert.match(component,/系统通知权限已关闭/)
})

test('system notification off state keeps a visible bordered track with defined theme colors',()=>{
  const component=readFileSync(new URL('../components/SystemNotificationSetting.tsx',import.meta.url),'utf8')
  const theme=readFileSync(new URL('../tailwind.config.ts',import.meta.url),'utf8')
  assert.match(component,/enabled\?'border-brand-500 bg-brand-500':'border-border-strong bg-surface-sunken'/)
  assert.match(component,/rounded-full border transition-colors/)
  assert.match(component,/enabled\?'translate-x-6':'translate-x-1'/)
  assert.match(theme,/sunken:\s*"var\(--surface-sunken\)"/)
  assert.match(theme,/strong:\s*"var\(--border-strong\)"/)
})
