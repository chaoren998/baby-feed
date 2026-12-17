import assert from 'node:assert/strict'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawn,spawnSync} from 'node:child_process'
import {createServer} from 'node:net'
import {createECDH,randomBytes} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import Database from 'better-sqlite3'
import {encode} from 'next-auth/jwt'
import {verifySystemNotificationsBrowser} from './verify-system-notifications-browser.mjs'
import {verifyAndroidPushBrowser} from './verify-android-push-browser.mjs'
const dir=await mkdtemp(join(tmpdir(),'system-notification-flows-')),database=join(dir,'test.db'),net=createServer(),checks=[]
await new Promise(r=>net.listen(0,'127.0.0.1',r));const port=net.address().port;await new Promise(r=>net.close(r))
const origin='http://127.0.0.1:'+port,secret=randomBytes(32).toString('hex'),key=createECDH('prime256v1');key.generateKeys()
const env={...process.env,DATABASE_URL:'file:'+database,NEXTAUTH_URL:origin,NEXTAUTH_SECRET:secret,TRUSTED_ORIGINS:origin,REMINDER_ENABLED:'false',WEB_PUSH_PUBLIC_KEY:key.getPublicKey().toString('base64url'),WEB_PUSH_PRIVATE_KEY:key.getPrivateKey().toString('base64url'),NODE_ENV:'production'}
let db,server,log=''
try{
 const migration=spawnSync(process.execPath,['scripts/migrate.mjs'],{env,encoding:'utf8'});assert.equal(migration.status,0,migration.stderr);db=new Database(database)
 const id=()=> 'c'+randomBytes(12).toString('hex'),now=new Date().toISOString(),owner={id:id(),email:'owner@example.invalid'},other={id:id(),email:'other@example.invalid'}
 for(const u of [owner,other]){db.prepare('INSERT INTO User(id,email,name,createdAt,updatedAt) VALUES (?,?,?,?,?)').run(u.id,u.email,'测试用户',now,now);u.cookie='next-auth.session-token='+await encode({secret,token:{id:u.id,sub:u.id,email:u.email,role:'USER',passwordVersion:0},maxAge:3600})}
 server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p',String(port)],{env,stdio:['ignore','pipe','pipe']});server.stdout.on('data',d=>log+=d);server.stderr.on('data',d=>log+=d)
 for(let i=0;i<150;i++){try{if((await fetch(origin+'/api/site/registration-status')).ok)break}catch{}await delay(100)}
 async function call(label,{method='GET',body,user=owner,status=200,headers={}}={}){const r=await fetch(origin+'/api/reminders/system-notifications',{method,headers:{Origin:origin,...(user?{Cookie:user.cookie}:{}),...(body?{'Content-Type':'application/json'}:{}),...headers},...(body?{body:JSON.stringify(body)}:{})}),data=await r.json();assert.equal(r.status,status,label+' '+JSON.stringify(data));checks.push(label);return data}
 assert.equal((await call('未配置HTTPS时如实返回不可用')).available,false)
 await call('未登录不可读取通知设置',{user:null,status:401})
 await call('未配置服务不能创建订阅',{method:'POST',body:{subscription:{}},status:503})
 await call('跨站请求不可修改设置',{method:'DELETE',body:{endpoint:'x'},headers:{Origin:'https://external.invalid'},status:403})
 await call('关闭订阅需要有效设备地址',{method:'DELETE',body:{},status:400})
 const deviceKey=createECDH('prime256v1');deviceKey.generateKeys();const subscription={endpoint:'https://web.push.apple.com/QF/flow-'+randomBytes(8).toString('hex'),keys:{p256dh:deviceKey.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url')}}
 const {createHash}=await import('node:crypto');db.prepare('INSERT INTO SystemPushSubscription(id,userId,endpoint,endpointHash,p256dh,auth,passwordVersion,enabled,createdAt,updatedAt) VALUES (?,?,?,?,?,?,?,?,?,?)').run(id(),owner.id,subscription.endpoint,createHash('sha256').update(subscription.endpoint).digest('hex'),subscription.keys.p256dh,subscription.keys.auth,0,1,now,now)
 await call('其他账号不能取消本机订阅',{method:'DELETE',user:other,body:{endpoint:subscription.endpoint}});assert.equal(db.prepare('SELECT count(*) AS n FROM SystemPushSubscription').get().n,1)
 await call('本人可关闭通知订阅',{method:'DELETE',body:{endpoint:subscription.endpoint}});assert.equal(db.prepare('SELECT count(*) AS n FROM SystemPushSubscription').get().n,0)
 checks.push(...await verifySystemNotificationsBrowser({origin,cookie:owner.cookie,subscription,publicKey:env.WEB_PUSH_PUBLIC_KEY}))
 if(process.argv.includes('--android'))checks.push(...await verifyAndroidPushBrowser({origin,cookie:owner.cookie}));if(process.env.SYSTEM_NOTIFICATION_REPORT)await writeFile(process.env.SYSTEM_NOTIFICATION_REPORT,JSON.stringify({result:'通过',checks:checks.length,cases:checks},null,2));console.log('系统提示流程通过：'+checks.length+'项')
}catch(error){console.error(error.message);console.error(log.slice(-1500));process.exitCode=1}finally{server?.kill('SIGTERM');await delay(200);db?.close();await rm(dir,{recursive:true,force:true})}
