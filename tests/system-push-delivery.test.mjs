import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp,rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { createECDH,createHash,randomBytes } from 'node:crypto'

test('system push outbox sends due notifications once, retries failures and respects device, account and baby access',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'baby-system-push-')),databaseUrl='file:'+join(directory,'test.db')
  t.after(()=>rm(directory,{recursive:true,force:true}))
  const migration=spawnSync(process.execPath,['scripts/migrate.mjs'],{env:{...process.env,DATABASE_URL:databaseUrl},encoding:'utf8'})
  assert.equal(migration.status,0,migration.stderr)
  const vapid=createECDH('prime256v1');vapid.generateKeys()
  process.env.DATABASE_URL=databaseUrl;process.env.NEXTAUTH_URL='https://baby.example';process.env.REMINDER_ENABLED='true';process.env.WEB_PUSH_PUBLIC_KEY=vapid.getPublicKey().toString('base64url');process.env.WEB_PUSH_PRIVATE_KEY=vapid.getPrivateKey().toString('base64url')
  const {prisma}=await import('../lib/prisma.ts'),{enqueueSystemPush,processSystemPushDeliveries,systemPushConfiguration}=await import('../lib/system-push.ts')
  t.after(()=>prisma.$disconnect())
  assert.ok(systemPushConfiguration())
  const owner=await prisma.user.create({data:{email:'owner@example.invalid',name:'Owner'}}),family=await prisma.user.create({data:{email:'family@example.invalid',name:'Family'}}),outsider=await prisma.user.create({data:{email:'other@example.invalid',name:'Other'}})
  const baby=await prisma.baby.create({data:{name:'宝宝',birthDate:new Date('2026-01-01'),gender:'FEMALE',createdBy:owner.id}})
  await prisma.babyMember.create({data:{babyId:baby.id,userId:family.id,role:'VIEWER'}})
  const deviceKey=createECDH('prime256v1');deviceKey.generateKeys()
  const createDevice=async(user,suffix)=>{const endpoint='https://web.push.apple.com/QF/'+suffix;return prisma.systemPushSubscription.create({data:{userId:user.id,endpoint,endpointHash:createHash('sha256').update(endpoint).digest('hex'),p256dh:deviceKey.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url'),passwordVersion:0}})}
  const device=await createDevice(owner,'owner'),familyDevice=await createDevice(family,'family');await createDevice(outsider,'other')
  const now=new Date(),payload=eventId=>({eventId,babyId:baby.id,title:'喂奶提醒',body:'距离上次喂养已到设定时间',now})
  await enqueueSystemPush(payload('event-1'));await enqueueSystemPush(payload('event-1'))
  assert.equal(await prisma.systemPushDelivery.count(),2)
  const sent=[];const send=async(subscription,payload,options)=>{sent.push({subscription,payload:JSON.parse(payload),options});return{statusCode:201,body:'',headers:{}}}
  const delivered=await processSystemPushDeliveries({send,now:new Date(Date.now()+1000)})
  assert.equal(delivered.sent,2);assert.equal(sent.length,2);assert.ok(sent.every(x=>x.payload.url==='/settings/reminders'&&x.options.TTL<=600&&x.options.vapidDetails.publicKey===process.env.WEB_PUSH_PUBLIC_KEY))
  await processSystemPushDeliveries({send});assert.equal(sent.length,2)
  await enqueueSystemPush(payload('event-2'));await prisma.user.update({where:{id:owner.id},data:{accessEnabled:false}});await prisma.babyMember.deleteMany({where:{babyId:baby.id,userId:family.id}})
  const blocked=await processSystemPushDeliveries({send,now:new Date(Date.now()+1000)});assert.equal(blocked.cancelled,2);assert.equal(sent.length,2)
  await prisma.user.update({where:{id:owner.id},data:{accessEnabled:true}})
  await enqueueSystemPush(payload('event-3'))
  const failure=await processSystemPushDeliveries({send:async()=>{throw Object.assign(new Error('upstream'),{statusCode:503})},now:new Date(Date.now()+1000)})
  assert.equal(failure.failed,1);assert.equal((await prisma.systemPushDelivery.findFirst({where:{eventId:'event-3'}})).status,'PENDING')
  const retried=await processSystemPushDeliveries({send,now:new Date(Date.now()+65000)});assert.equal(retried.sent,1)
  await enqueueSystemPush(payload('event-4'))
  const expired=await processSystemPushDeliveries({send:async()=>{throw Object.assign(new Error('gone'),{statusCode:410})},now:new Date(Date.now()+1000)})
  assert.equal(expired.cancelled,1);assert.equal((await prisma.systemPushSubscription.findUnique({where:{id:device.id}})).enabled,false)
  await prisma.systemPushSubscription.update({where:{id:device.id},data:{enabled:true}})
  await enqueueSystemPush(payload('event-5'));await prisma.user.update({where:{id:owner.id},data:{passwordVersion:1}})
  assert.equal((await processSystemPushDeliveries({send,now:new Date(Date.now()+1000)})).cancelled,1)
  await prisma.systemPushSubscription.update({where:{id:device.id},data:{passwordVersion:1}})
  await enqueueSystemPush(payload('event-6'));assert.equal((await processSystemPushDeliveries({send,now:new Date(Date.now()+601000)})).cancelled,1)
  await prisma.systemPushSubscription.delete({where:{id:familyDevice.id}})
  await prisma.user.delete({where:{id:owner.id}})
  assert.equal(await prisma.systemPushDelivery.count(),0)
})
