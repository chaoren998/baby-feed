import { createECDH, createHash, randomUUID } from 'node:crypto'
import * as webPush from 'web-push'
import { prisma } from './prisma.ts'
import { isMainAccount } from './account-access-policy.ts'
import { parseIOSPushSubscription } from './system-notifications-policy.ts'
import {getuiConfiguration,sendGetuiNotification} from './getui-push.ts'

const DELIVERY_LIFETIME_MS = 10 * 60_000

export function systemPushConfiguration() {
  const publicKey = process.env.WEB_PUSH_PUBLIC_KEY || ''
  const privateKey = process.env.WEB_PUSH_PRIVATE_KEY || ''
  const subject = process.env.WEB_PUSH_SUBJECT || 'mailto:chaoren998@163.com'
  try {
    if (!/^https:\/\//.test(process.env.NEXTAUTH_URL || '') || process.env.REMINDER_ENABLED !== 'true') return null
    if (!/^[A-Za-z0-9_-]{87}$/.test(publicKey) || !/^[A-Za-z0-9_-]{43}$/.test(privateKey)) return null
    const key = createECDH('prime256v1')
    key.setPrivateKey(Buffer.from(privateKey, 'base64url'))
    if (key.getPublicKey().toString('base64url') !== publicKey || !/^(mailto:|https:\/\/)/.test(subject)) return null
    return { publicKey, privateKey, subject }
  } catch { return null }
}

export async function enqueueSystemPush(input: {eventId:string; babyId:string; ruleId?:string; title:string; body:string|null; now:Date}) {
  const ios=systemPushConfiguration(),android=getuiConfiguration()
  if ((!ios&&!android) || Date.now() - input.now.getTime() > DELIVERY_LIFETIME_MS) return
  const members = await prisma.babyMember.findMany({ where: { babyId: input.babyId }, select: { userId: true } })
  const baby = await prisma.baby.findUnique({where:{id:input.babyId},select:{createdBy:true}})
  if (!baby) return
  const subscribers = await prisma.systemPushSubscription.findMany({
    where: { enabled:true, userId:{in:[...members.map(member=>member.userId),baby.createdBy]} },
    include: { user: {select:{accessEnabled:true,email:true,passwordVersion:true}} },
  })
  for (const subscription of subscribers) {
    if(subscription.platform==='ANDROID'?!android:!ios)continue
    if ((!subscription.user.accessEnabled && !isMainAccount(subscription.user.email)) || subscription.passwordVersion !== subscription.user.passwordVersion) continue
    try {
      await prisma.systemPushDelivery.create({data:{
        subscriptionId:subscription.id,eventId:input.eventId,userId:subscription.userId,babyId:input.babyId,ruleId:input.ruleId,
        title:input.title.slice(0,200),body:input.body?.slice(0,500),url:'/settings/reminders',createdAt:input.now,
      }})
    } catch (error) {
      if (!error || typeof error!=='object' || !('code' in error) || error.code!=='P2002') throw error
    }
  }
}

type PushSender = typeof webPush.sendNotification

export async function processSystemPushDeliveries(options: {send?:PushSender; now?:Date} = {}) {
  const configuration=systemPushConfiguration()
  const androidConfiguration=getuiConfiguration()
  if (!configuration&&!androidConfiguration) return {sent:0,failed:0,cancelled:0}
  const now=options.now || new Date(),result={sent:0,failed:0,cancelled:0}
  const expired=await prisma.systemPushDelivery.updateMany({
    where:{status:'PENDING',createdAt:{lte:new Date(now.getTime()-DELIVERY_LIFETIME_MS)}},
    data:{status:'CANCELLED',errorMessage:'提醒已超过推送时效'},
  })
  result.cancelled+=expired.count
  const rows=await prisma.systemPushDelivery.findMany({
    where:{subscription:{platform:{in:[...(configuration?['IOS']:[]),...(androidConfiguration?['ANDROID']:[])]}},OR:[{status:'PENDING',nextAttemptAt:{lte:now}},{status:'PROCESSING',leaseUntil:{lte:now}}]},
    orderBy:{nextAttemptAt:'asc'},take:20,
  })
  for (const row of rows) {
    const leaseToken=randomUUID()
    const claim=await prisma.systemPushDelivery.updateMany({
      where:{id:row.id,status:row.status,updatedAt:row.updatedAt},
      data:{status:'PROCESSING',leaseToken,leaseUntil:new Date(now.getTime()+30_000),attempts:{increment:1}},
    })
    if(claim.count!==1)continue
    const finish=async(data:{status:string;errorMessage?:string|null;nextAttemptAt?:Date;sentAt?:Date})=>
      prisma.systemPushDelivery.updateMany({where:{id:row.id,status:'PROCESSING',leaseToken},data:{...data,leaseToken:null,leaseUntil:null}})
    const subscription=await prisma.systemPushSubscription.findUnique({where:{id:row.subscriptionId},include:{user:{select:{accessEnabled:true,email:true,passwordVersion:true}}}})
    const [membership,baby,rule]=await Promise.all([
      prisma.babyMember.findUnique({where:{babyId_userId:{babyId:row.babyId,userId:row.userId}},select:{id:true}}),
      prisma.baby.findUnique({where:{id:row.babyId},select:{createdBy:true}}),
      row.ruleId ? prisma.reminderRule.findUnique({where:{id:row.ruleId},select:{enabled:true,babyId:true}}) : null,
    ])
    const valid=subscription && subscription.enabled && subscription.userId===row.userId
      && (subscription.user.accessEnabled || isMainAccount(subscription.user.email))
      && subscription.passwordVersion===subscription.user.passwordVersion && baby
      && (membership || baby.createdBy===row.userId) && now.getTime()-row.createdAt.getTime()<DELIVERY_LIFETIME_MS
      && (!row.ruleId || (rule?.enabled && rule.babyId===row.babyId))
    if(!valid){await finish({status:'CANCELLED',errorMessage:'接收权限或提醒已失效'});result.cancelled++;continue}
    const isAndroid=subscription.platform==='ANDROID'
    const parsed=isAndroid?null:parseIOSPushSubscription({endpoint:subscription.endpoint,keys:{p256dh:subscription.p256dh,auth:subscription.auth}})
    if(isAndroid?!subscription.getuiClientId:!parsed){await finish({status:'CANCELLED',errorMessage:'设备订阅无效'});result.cancelled++;continue}
    try {
      if(isAndroid){await sendGetuiNotification({clientId:subscription.getuiClientId!,title:row.title,body:row.body,eventId:row.eventId,subscriptionId:subscription.id,attempt:row.attempts,ttl:DELIVERY_LIFETIME_MS-(now.getTime()-row.createdAt.getTime())})}
      else await (options.send || webPush.sendNotification)(parsed!,JSON.stringify({
        title:row.title,body:row.body || '',url:row.url,tag:'reminder-'+row.eventId,
      }),{vapidDetails:configuration!,TTL:Math.max(1,Math.floor((DELIVERY_LIFETIME_MS-(now.getTime()-row.createdAt.getTime()))/1000)),urgency:'normal',timeout:10_000,topic:createHash('sha256').update(row.eventId).digest('base64url').slice(0,32)})
      await finish({status:'SENT',sentAt:new Date(),errorMessage:null});result.sent++
    } catch(error) {
      const statusCode=error && typeof error==='object' && 'statusCode' in error ? Number(error.statusCode) : 0
      if(statusCode===404 || statusCode===410){
        await prisma.systemPushSubscription.updateMany({where:{id:subscription.id,updatedAt:subscription.updatedAt},data:{enabled:false}})
        await finish({status:'CANCELLED',errorMessage:'设备通知订阅已过期'});result.cancelled++
      }else{
        const retry=(statusCode===0 || statusCode===429 || statusCode>=500) && row.attempts<3
        await finish({status:retry?'PENDING':'FAILED',nextAttemptAt:new Date(now.getTime()+60_000),errorMessage:statusCode?`推送服务返回 ${statusCode}`:'推送服务暂时无法连接'})
        result.failed++
      }
    }
  }
  return result
}
