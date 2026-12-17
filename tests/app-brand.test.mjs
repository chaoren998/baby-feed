import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {APP_NAME} from '../lib/app-brand.ts'

const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8')

test('application name matches the web app installation and iOS metadata',()=>{
  assert.equal(APP_NAME,'途途成长日记')
  const manifest=JSON.parse(read('public/manifest.json'))
  assert.equal(manifest.name,APP_NAME);assert.equal(manifest.short_name,APP_NAME)
  assert.equal(manifest.start_url,'/');assert.equal(manifest.scope,'/');assert.equal(manifest.display,'standalone')
  const layout=read('app/layout.tsx')
  assert.match(layout,/title: APP_NAME/);assert.match(layout,/applicationName: APP_NAME/)
  assert.match(layout,/appleWebApp:[\s\S]*title: APP_NAME/)
  assert.match(layout,/<p className="splash-name">\{APP_NAME\}<\/p>/)
})

test('visible application headings and pages use the shared brand name',()=>{
  for(const path of ['components/Navbar.tsx','app/login/LoginClient.tsx','app/register/RegisterClient.tsx','app/nursing/page.tsx','app/settings/accounts/page.tsx','lib/feeding-rss-page.ts','components/SystemNotificationSetting.tsx']){
    const source=read(path);assert.match(source,/APP_NAME/,path);assert.equal(source.includes('Baby Feed'),false,path)
  }
  assert.match(read('public/icon.svg'),/aria-label="途途成长日记"/)
  assert.match(read('next.config.mjs'),/source: '\/manifest.json',[\s\S]*'no-cache, max-age=0, must-revalidate'/)
})

test('notification title and body contain only reminder content',async()=>{
  const handlers=new Map(),notifications=[]
  runInNewContext(read('public/sw.js'),{URL,fetch:()=>Promise.resolve({}),caches:{},self:{location:{origin:'https://app.example'},addEventListener:(name,handler)=>handlers.set(name,handler),registration:{showNotification:async(title,options)=>notifications.push({title,options})}}})
  const message={title:'该给途途喂奶了',body:'距离上次喂养已经3小时',tag:'reminder-test'}
  let task;handlers.get('push')({data:{json:()=>message},waitUntil:promise=>task=promise});await task
  assert.equal(notifications[0].title,message.title);assert.equal(notifications[0].options.body,message.body)
  handlers.get('push')({data:null,waitUntil:promise=>task=promise});await task
  assert.equal(notifications[1].title,'提醒');assert.equal(notifications[1].options.body,'')
})
