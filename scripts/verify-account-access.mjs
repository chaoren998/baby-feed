// 独立数据库验证白名单注册、主账号管理、权限即时生效和手机页面。
import assert from 'node:assert/strict'
import { createHash, createHmac, randomBytes } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import { verifyAccountAccessBrowser } from './verify-account-access-browser.mjs'

const require=createRequire(import.meta.url),Database=require('better-sqlite3'),{encode}=require('next-auth/jwt'),bcrypt=require('bcryptjs')
const dir=await mkdtemp(join(tmpdir(),'baby-account-access-')),database=join(dir,'test.db'),net=createServer()
await new Promise(resolve=>net.listen(0,'127.0.0.1',resolve));const port=net.address().port;await new Promise(resolve=>net.close(resolve))
const origin='http://127.0.0.1:'+port,secret=randomBytes(32).toString('hex'),password='Access-test-2026',id=()=> 'c'+randomBytes(12).toString('hex')
const env={...process.env,DATABASE_URL:'file:'+database,NEXTAUTH_URL:origin,NEXTAUTH_SECRET:secret,CORS_ALLOWED_ORIGIN:origin,REMINDER_ENABLED:'false',NODE_ENV:'production'}
const results=[]
let server,db,log=''
try {
  const migration=spawnSync(process.execPath,['scripts/migrate.mjs'],{env,encoding:'utf8'});assert.equal(migration.status,0,migration.stderr)
  db=new Database(database)
  const now=new Date().toISOString().replace('Z','+00:00'),owner={id:id(),email:'chaoren998@163.com'},existing={id:id(),email:'existing@example.invalid'}
  for(const user of [owner,existing]){
    db.prepare('INSERT INTO User(id,email,name,password,role,createdAt,updatedAt) VALUES (?,?,?,?,?,?,?)').run(user.id,user.email,'测试账号',''+bcrypt.hashSync(password,4),'USER',now,now)
    db.prepare('INSERT OR IGNORE INTO EmailAccess(email,enabled,createdAt,updatedAt) VALUES (?,?,?,?)').run(user.email,1,now,now)
    user.token=await encode({secret,token:{id:user.id,sub:user.id,email:user.email,name:'测试账号',role:'USER',passwordVersion:0},maxAge:3600})
  }
  server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p',String(port)],{env,stdio:['ignore','pipe','pipe']})
  server.stdout.on('data',d=>log+=d);server.stderr.on('data',d=>log+=d)
  for(let n=0;n<100;n++){try{if((await fetch(origin+'/api/site/registration-status')).ok)break}catch{}await delay(100)}
  const call=async(label,path,{method='GET',body,user=owner,status=200,headers={}}={})=>{
    const response=await fetch(origin+path,{method,redirect:'manual',headers:{Origin:origin,...(user?{Cookie:'next-auth.session-token='+user.token}:{}),...(body?{'Content-Type':'application/json'}:{}),...headers},...(body?{body:JSON.stringify(body)}:{})})
    const text=await response.text();assert.equal(response.status,status,`${label}: ${response.status}: ${text.slice(0,300)}`);results.push(label)
    return response.headers.get('content-type')?.includes('application/json')?JSON.parse(text):text
  }
  const payload=email=>({email,name:'新用户',password})
  await call('未授权邮箱注册被拒绝','/api/auth/register',{method:'POST',body:payload('blocked@example.invalid'),user:null,status:403})
  await call('邀请无法绕过白名单','/api/auth/register?code=123456789abc',{method:'POST',body:payload('blocked@example.invalid'),user:null,status:403})
  const list=await call('主账号读取授权列表','/api/account-access')
  assert.ok(list.some(row=>row.email===existing.email && row.enabled && row.registered))
  assert.ok(list.some(row=>row.main))
  await call('普通账号不可读账号列表','/api/account-access',{user:existing,status:403})
  await call('普通账号不可添加邮箱','/api/account-access',{method:'POST',user:existing,body:{email:'other@example.invalid'},status:403})
  await call('普通账号不可关闭权限','/api/account-access',{method:'PUT',user:existing,body:{email:owner.email,enabled:false},status:403})
  await call('未登录不可管理账号','/api/account-access',{user:null,status:401})
  await call('无效邮箱被拒绝','/api/account-access',{method:'POST',body:{email:'invalid'},status:400})
  await call('添加邮箱归一化','/api/account-access',{method:'POST',body:{email:' NEW@EXAMPLE.INVALID '},status:201})
  await call('重复邮箱被拒绝','/api/account-access',{method:'POST',body:{email:'new@example.invalid'},status:409})
  await call('已授权邮箱可注册','/api/auth/register',{method:'POST',body:payload('NEW@EXAMPLE.INVALID'),user:null,status:201})
  const registeredList=await call('注册后列表更新','/api/account-access')
  assert.ok(registeredList.some(row=>row.email==='new@example.invalid' && row.registered && row.enabled))
  await call('同源检查保留','/api/account-access',{method:'POST',body:{email:'unsafe@example.invalid'},headers:{Origin:'https://untrusted.example.invalid'},status:403})
  await call('主账号不能关闭自己','/api/account-access',{method:'PUT',body:{email:owner.email,enabled:false},status:400})
  const key=await call('现有账号API Key','/api/user/api-keys',{method:'POST',user:existing,body:{name:'测试Key'},status:201})
  const baby=await call('现有账号宝宝资料','/api/babies',{method:'POST',user:existing,body:{name:'权限测试宝宝',birthDate:'2026-01-01T00:00:00+08:00',gender:'FEMALE'},status:201})
  const feed=await call('现有账号照护记录','/api/feeding',{method:'POST',user:existing,body:{babyId:baby.id,type:'FORMULA',formulaAmount:90,startTime:new Date(Date.now()-60000).toISOString()},status:201})
  const rss=await call('现有账号私密日报','/api/rss-subscriptions',{method:'POST',user:existing,body:{babyId:baby.id,name:'权限测试日报',feedDays:7,compareDays:3,includeToday:true,active:true},status:201})
  const refresh=randomBytes(32).toString('hex')
  db.prepare('INSERT INTO RefreshToken(id,userId,tokenHash,expiresAt,createdAt) VALUES (?,?,?,?,?)').run(id(),existing.id,createHash('sha256').update(refresh).digest('hex'),new Date(Date.now()+3600000).toISOString(),now)
  const header=Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url'),body=Buffer.from(JSON.stringify({purpose:'access',sub:existing.id,pv:0,iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')
  const miniToken=header+'.'+body+'.'+createHmac('sha256',secret).update(header+'.'+body).digest('base64url')
  await call('现有小程序凭证有效','/api/babies',{user:null,headers:{Authorization:'Bearer '+miniToken}})
  await call('现有账号初始可访问','/api/babies',{user:existing})
  await call('主账号关闭已注册账号','/api/account-access',{method:'PUT',body:{email:existing.email,enabled:false}})
  await call('关闭后旧会话无效','/api/babies',{user:existing,status:401})
  const disabledSession=await call('关闭后会话不暴露用户','/api/auth/session',{user:existing})
  assert.ok(!disabledSession.user)
  await call('关闭后API Key无效','/api/babies',{user:null,headers:{Authorization:'Bearer '+key.key},status:401})
  await call('关闭后小程序凭证无效','/api/babies',{user:null,headers:{Authorization:'Bearer '+miniToken},status:401})
  await call('关闭后刷新凭证无效','/api/auth/wechat/refresh',{method:'POST',user:null,body:{refreshToken:refresh},status:401})
  await call('关闭后私密日报不可访问',`/api/rss/feeding/${rss.id}?token=${rss.token}&format=xml`,{user:null,status:401})
  await call('关闭后已登录页面不可用','/settings',{user:existing,status:307})
  assert.equal(db.prepare('SELECT password FROM User WHERE id=?').get(existing.id).password.startsWith('$2'),true)
  await call('重新允许使用','/api/account-access',{method:'PUT',body:{email:existing.email,enabled:true}})
  await call('恢复权限后旧刷新凭证仍不可用','/api/auth/wechat/refresh',{method:'POST',user:null,body:{refreshToken:refresh},status:401})
  await call('重新允许后旧会话仍要求重新登录','/api/babies',{user:existing,status:401})
  existing.token=await encode({secret,token:{id:existing.id,sub:existing.id,email:existing.email,role:'USER',passwordVersion:1},maxAge:3600})
  await call('重新登录后恢复访问','/api/babies',{user:existing})
  const restored=await call('恢复权限后原照护数据保留',`/api/feeding?babyId=${baby.id}`,{user:existing})
  assert.ok(restored.some(row=>row.id===feed.id && row.formulaAmount===90))
  const forged={...existing,token:await encode({secret,token:{id:existing.id,email:owner.email,role:'ADMIN',passwordVersion:1},maxAge:3600})}
  await call('会话中的旧邮箱不授予管理权','/api/account-access',{user:forged,status:403})
  await call('普通账号不能打开管理页面','/settings/accounts',{user:existing,status:307})
  const settings=await call('主账号设置入口','/settings')
  assert.match(settings, /"canManageAccounts":true|canManageAccounts\\":true/)
  await call('主账号管理页面','/settings/accounts')
  await call('待注册邮箱关闭','/api/account-access',{method:'POST',body:{email:'pending@example.invalid'},status:201})
  await call('待注册邮箱权限关闭','/api/account-access',{method:'PUT',body:{email:'pending@example.invalid',enabled:false}})
  await call('关闭邮箱不能注册','/api/auth/register',{method:'POST',body:payload('pending@example.invalid'),user:null,status:403})
  await call('微信无邮箱注册不可绕过','/api/auth/wechat/register',{method:'POST',body:{name:'微信测试'},user:null,status:403})
  const legacy={id:id(),token:''}
  db.prepare('INSERT INTO User(id,name,createdAt,updatedAt) VALUES (?,?,?,?)').run(legacy.id,'已有微信账号',now,now)
  legacy.token=await encode({secret,token:{id:legacy.id,role:'USER',passwordVersion:0},maxAge:3600})
  await call('已有微信账号不能补填主账号邮箱','/api/user/password',{method:'PUT',user:legacy,body:{confirm:true,newPassword:password,email:owner.email},status:403})
  await call('已有微信账号补填邮箱需要授权','/api/user/password',{method:'PUT',user:legacy,body:{confirm:true,newPassword:password,email:'legacy@example.invalid'},status:403})
  await call('授权已有微信账号的邮箱','/api/account-access',{method:'POST',body:{email:'legacy@example.invalid'},status:201})
  await call('已有微信账号可补填授权邮箱','/api/user/password',{method:'PUT',user:legacy,body:{confirm:true,newPassword:password,email:'legacy@example.invalid'}})
  db.prepare('UPDATE User SET role=? WHERE id=?').run('ADMIN',existing.id)
  await call('站点管理员不能关闭主账号注册规则','/api/admin/settings',{method:'PUT',user:existing,body:{allowRegistration:false},status:403})
  await call('站点管理员不能修改主账号','/api/admin/users',{method:'PUT',user:existing,body:{userId:owner.id,role:'USER'},status:403})
  await call('站点管理员不能删除主账号','/api/admin/users',{method:'DELETE',user:existing,body:{userId:owner.id},status:403})
  db.prepare('UPDATE User SET role=? WHERE id=?').run('USER',existing.id)
  const browserResults=await verifyAccountAccessBrowser({origin,ownerToken:owner.token,existingEmail:existing.email,password})
  results.push(...browserResults)
  console.log(`邮箱白名单流程通过：${results.length}项`)
  if(process.env.ACCOUNT_ACCESS_REPORT)await writeFile(process.env.ACCOUNT_ACCESS_REPORT,JSON.stringify({result:'通过',checks:results.length,cases:results},null,2))
} catch(error) {console.error(error.message);console.error(log.slice(-2000));process.exitCode=1}
finally {if(server&&server.exitCode===null){server.kill('SIGTERM');await Promise.race([new Promise(r=>server.once('exit',r)),delay(2000)]);if(server.exitCode===null)server.kill('SIGKILL')}db?.close();await rm(dir,{recursive:true,force:true})}
