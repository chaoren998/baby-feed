import { createHash, ECDH } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { noStoreHeaders } from '@/lib/api-helpers'
import { safeParseBody, validateSameOrigin } from '@/lib/validation'
import { buildUserActionKey, enforceRateLimit } from '@/lib/rate-limit'
import { parseIOSPushSubscription } from '@/lib/system-notifications-policy'
import { systemPushConfiguration } from '@/lib/system-push'

export const runtime='nodejs'
export const dynamic='force-dynamic'
const json=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:noStoreHeaders})

async function authorize(request:NextRequest,writing=false){
  const session=await auth(request)
  if(!session?.user?.id)return {response:json({error:'未登录'},401)}
  if(writing){const origin=validateSameOrigin(request);if(!origin.valid)return {response:json({error:origin.error},403)}}
  const limit=enforceRateLimit({key:buildUserActionKey('system-notifications-'+(writing?'write':'read'),session.user.id,request),limit:writing?20:60,windowMs:60_000})
  if(!limit.allowed)return {response:json({error:'操作过于频繁，请稍后再试'},429)}
  return {userId:session.user.id}
}

export async function GET(request:NextRequest){
  const access=await authorize(request)
  if(access.response)return access.response
  const configuration=systemPushConfiguration()
  const endpoint=request.nextUrl.searchParams.get('endpoint')
  const subscription=endpoint ? await prisma.systemPushSubscription.findFirst({where:{userId:access.userId,endpoint},select:{enabled:true,passwordVersion:true}}) : null
  const user=await prisma.user.findUnique({where:{id:access.userId},select:{passwordVersion:true}})
  return json({available:Boolean(configuration),publicKey:configuration?.publicKey || null,enabled:Boolean(subscription?.enabled && subscription.passwordVersion===user?.passwordVersion)})
}

export async function POST(request:NextRequest){
  const access=await authorize(request,true)
  if(access.response)return access.response
  if(!systemPushConfiguration())return json({error:'系统提示暂未配置，请稍后再试'},503)
  const {data,error}=await safeParseBody(request)
  if(!data)return json({error},400)
  const subscription=parseIOSPushSubscription(data.subscription)
  if(!subscription)return json({error:'iOS 通知订阅无效'},400)
  try { ECDH.convertKey(Buffer.from(subscription.keys.p256dh,'base64url'),'prime256v1') }
  catch { return json({error:'通知加密密钥无效'},400) }
  const endpointHash=createHash('sha256').update(subscription.endpoint).digest('hex')
  try{
    await prisma.$transaction(async tx=>{
      const user=await tx.user.findUnique({where:{id:access.userId},select:{passwordVersion:true}})
      if(!user)throw new Error('USER_NOT_FOUND')
      const existing=await tx.systemPushSubscription.findUnique({where:{endpointHash},select:{id:true,userId:true}})
      if(existing){
        if(existing.userId!==access.userId)throw new Error('DEVICE_ALREADY_BOUND')
        await tx.systemPushSubscription.update({where:{id:existing.id},data:{p256dh:subscription.keys.p256dh,auth:subscription.keys.auth,enabled:true,passwordVersion:user.passwordVersion}})
      }else{
        const count=await tx.systemPushSubscription.count({where:{userId:access.userId}})
        if(count>=10)throw new Error('DEVICE_LIMIT')
        await tx.systemPushSubscription.create({data:{userId:access.userId!,endpoint:subscription.endpoint,endpointHash,p256dh:subscription.keys.p256dh,auth:subscription.keys.auth,passwordVersion:user.passwordVersion}})
      }
    })
    return json({enabled:true})
  }catch(error){
    if(error instanceof Error && error.message==='DEVICE_ALREADY_BOUND')return json({error:'此设备已绑定其他账号，请先退出原账号'},409)
    if(error instanceof Error && error.message==='DEVICE_LIMIT')return json({error:'通知设备数量已达上限'},400)
    return json({error:'系统提示开启失败，请重试'},500)
  }
}

export async function DELETE(request:NextRequest){
  const access=await authorize(request,true)
  if(access.response)return access.response
  const {data,error}=await safeParseBody(request)
  if(!data || typeof data.endpoint!=='string' || data.endpoint.length>2048)return json({error:error || '设备订阅无效'},400)
  await prisma.systemPushSubscription.deleteMany({where:{userId:access.userId,endpoint:data.endpoint}})
  return json({enabled:false})
}
