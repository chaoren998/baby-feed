import assert from 'node:assert/strict'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawn,spawnSync} from 'node:child_process'
import {createServer} from 'node:net'
import {randomBytes} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import Database from 'better-sqlite3'
import {encode} from 'next-auth/jwt'
import {verifyRecordActionMenuBrowser} from './verify-record-action-menu-browser.mjs'
const dir=await mkdtemp(join(tmpdir(),'timeline-menu-flows-')),database=join(dir,'test.db'),listener=createServer();await new Promise(r=>listener.listen(0,'127.0.0.1',r));const port=listener.address().port;await new Promise(r=>listener.close(r))
const origin='http://127.0.0.1:'+port,secret=randomBytes(32).toString('hex'),env={...process.env,DATABASE_URL:'file:'+database,NEXTAUTH_URL:origin,NEXTAUTH_SECRET:secret,REMINDER_ENABLED:'false',NODE_ENV:'production'};let db,server,log=''
try{
 const migration=spawnSync(process.execPath,['scripts/migrate.mjs'],{env,encoding:'utf8'});assert.equal(migration.status,0,migration.stderr);db=new Database(database)
 const uid=()=> 'c'+randomBytes(12).toString('hex'),userId=uid(),babyId=uid(),firstId=uid(),lastId=uid(),now=new Date().toISOString().replace('Z','+00:00'),date=new Date(Date.now()+8*3600000).toISOString().slice(0,10)
 db.prepare('INSERT INTO User(id,email,name,activeBabyId,createdAt,updatedAt) VALUES (?,?,?,?,?,?)').run(userId,'menu-test@example.invalid','菜单验收',babyId,now,now)
 db.prepare('INSERT INTO Baby(id,name,birthDate,gender,createdBy,createdAt,updatedAt) VALUES (?,?,?,?,?,?,?)').run(babyId,'菜单验收宝宝','2026-01-01T00:00:00+08:00','FEMALE',userId,now,now)
 db.prepare('INSERT INTO BabyMember(id,babyId,userId,role,createdAt,updatedAt) VALUES (?,?,?,?,?,?)').run(uid(),babyId,userId,'OWNER',now,now)
 for(const [id,minutes]of [[firstId,1],[lastId,5]])db.prepare('INSERT INTO FeedingRecord(id,babyId,type,formulaAmount,startTime,createdBy,createdAt,updatedAt) VALUES (?,?,?,?,?,?,?,?)').run(id,babyId,'FORMULA',60,new Date(Date.now()-minutes*60000).toISOString(),userId,now,now)
 const cookie='next-auth.session-token='+await encode({secret,token:{id:userId,sub:userId,email:'menu-test@example.invalid',role:'USER',passwordVersion:0},maxAge:3600})
 server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p',String(port)],{env,stdio:['ignore','pipe','pipe']});for(const stream of [server.stdout,server.stderr])stream.on('data',d=>log+=d)
 for(let i=0;i<150;i++){try{if((await fetch(origin+'/api/site/registration-status')).ok)break}catch{}await delay(100)}
 const cases=await verifyRecordActionMenuBrowser({origin,cookie,babyId,date,firstId,lastId,screenshotPath:process.env.RECORD_MENU_SCREENSHOT})
 console.log('记录操作菜单流程通过：'+cases.length+'项');if(process.env.RECORD_MENU_REPORT)await writeFile(process.env.RECORD_MENU_REPORT,JSON.stringify({result:'通过',checks:cases.length,cases},null,2))
}catch(error){console.error(error.message);console.error(log.slice(-1200));process.exitCode=1}finally{server?.kill('SIGTERM');await delay(200);db?.close();await rm(dir,{recursive:true,force:true})}
