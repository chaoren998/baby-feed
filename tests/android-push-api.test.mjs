import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'

test('Android notification routing shares the reminder outbox and applies account access checks',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'android-push-test-'));t.after(()=>rm(dir,{recursive:true,force:true}));process.env.DATABASE_URL='file:'+join(dir,'test.db');process.env.REMINDER_ENABLED='true';process.env.GETUI_APP_ID='test-app';process.env.GETUI_APP_KEY='test-key';process.env.GETUI_MASTER_SECRET='test-secret';delete process.env.WEB_PUSH_PUBLIC_KEY;delete process.env.WEB_PUSH_PRIVATE_KEY
 const migration=spawnSync(process.execPath,['scripts/migrate.mjs'],{env:process.env,encoding:'utf8'});assert.equal(migration.status,0,migration.stderr)
 const {prisma}=await import('../lib/prisma.ts'),{enqueueSystemPush,processSystemPushDeliveries}=await import('../lib/system-push.ts');t.after(()=>prisma.$disconnect())
 const user=await prisma.user.create({data:{email:'android@example.invalid',name:'Android'}}),baby=await prisma.baby.create({data:{name:'宝宝',birthDate:new Date('2026-01-01'),gender:'FEMALE',createdBy:user.id}}),deviceId='aaaaa123-1234-1234-1234-123456789abc',endpoint='getui:'+deviceId
 const sub=await prisma.systemPushSubscription.create({data:{userId:user.id,platform:'ANDROID',endpoint,endpointHash:createHash('sha256').update(endpoint).digest('hex'),getuiClientId:'c'.repeat(32),p256dh:'',auth:'',passwordVersion:0}})
 const now=new Date();await enqueueSystemPush({eventId:'event',babyId:baby.id,title:'喂养提醒',body:'请查看记录',now});await enqueueSystemPush({eventId:'event',babyId:baby.id,title:'喂养提醒',body:'请查看记录',now});assert.equal(await prisma.systemPushDelivery.count(),1)
 const original=globalThis.fetch,calls=[];globalThis.fetch=async(url,options)=>{calls.push({url,body:JSON.parse(options.body)});return new Response(JSON.stringify(url.endsWith('/auth')?{code:0,data:{token:'token',expire_time:Date.now()+3600000}}:{code:0,data:{taskid:'task'}}))};t.after(()=>globalThis.fetch=original)
 assert.equal((await processSystemPushDeliveries({now:new Date(Date.now()+1000)})).sent,1);assert.equal(calls.length,2);assert.deepEqual(calls[1].body.audience,{cid:['c'.repeat(32)]});assert.equal(calls[1].body.push_message.notification.title,'喂养提醒')
 await enqueueSystemPush({eventId:'blocked',babyId:baby.id,title:'提醒',body:null,now});await prisma.user.update({where:{id:user.id},data:{accessEnabled:false}});assert.equal((await processSystemPushDeliveries({now:new Date(Date.now()+1000)})).cancelled,1);assert.equal(calls.length,2)
 await prisma.systemPushSubscription.delete({where:{id:sub.id}});assert.equal(await prisma.systemPushDelivery.count(),0)
})
