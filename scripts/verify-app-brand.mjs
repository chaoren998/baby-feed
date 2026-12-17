import assert from 'node:assert/strict'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawn,spawnSync} from 'node:child_process'
import {createServer} from 'node:net'
import {randomBytes} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import Database from 'better-sqlite3'
import {encode} from 'next-auth/jwt'
import {APP_NAME} from '../lib/app-brand.ts'
import {verifyAppBrandBrowser} from './verify-app-brand-browser.mjs'
const dir=await mkdtemp(join(tmpdir(),'tutu-brand-flows-')),database=join(dir,'test.db'),net=createServer();await new Promise(r=>net.listen(0,'127.0.0.1',r));const port=net.address().port;await new Promise(r=>net.close(r))
const origin='http://127.0.0.1:'+port,secret=randomBytes(32).toString('hex'),env={...process.env,DATABASE_URL:'file:'+database,NEXTAUTH_URL:origin,NEXTAUTH_SECRET:secret,REMINDER_ENABLED:'false',NODE_ENV:'production'};let db,server,log=''
try{
 const migration=spawnSync(process.execPath,['scripts/migrate.mjs'],{env,encoding:'utf8'});assert.equal(migration.status,0,migration.stderr);db=new Database(database);const id='c'+randomBytes(12).toString('hex'),now=new Date().toISOString().replace('Z','+00:00');db.prepare('INSERT INTO User(id,email,name,createdAt,updatedAt) VALUES (?,?,?,?,?)').run(id,'chaoren998@163.com','测试主账号',now,now)
 const cookie='next-auth.session-token='+await encode({secret,token:{id,sub:id,email:'chaoren998@163.com',role:'USER',passwordVersion:0},maxAge:3600})
 server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p',String(port)],{env,stdio:['ignore','pipe','pipe']});for(const stream of [server.stdout,server.stderr])stream.on('data',d=>log+=d)
 for(let i=0;i<150;i++){try{if((await fetch(origin+'/api/site/registration-status')).ok)break}catch{}await delay(100)}
 const checks=[];for(const path of ['/manifest.json','/sw.js']){const response=await fetch(origin+path);assert.equal(response.status,200);assert.match(response.headers.get('cache-control'),/no-cache/);if(path==='/manifest.json')assert.equal((await response.json()).name,APP_NAME);checks.push('应用资源名称与更新策略：'+path)}
 checks.push(...await verifyAppBrandBrowser({origin,cookie}));console.log('应用名称流程通过：'+checks.length+'项');if(process.env.APP_BRAND_REPORT)await writeFile(process.env.APP_BRAND_REPORT,JSON.stringify({result:'通过',checks:checks.length,cases:checks},null,2))
}catch(error){console.error(error.message);console.error(log.slice(-1400));process.exitCode=1}finally{server?.kill('SIGTERM');await delay(200);db?.close();await rm(dir,{recursive:true,force:true})}
