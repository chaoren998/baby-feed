import {createHash,randomBytes,timingSafeEqual} from 'node:crypto'
import {NextRequest,NextResponse} from 'next/server'
import {auth} from '@/lib/auth'
import {prisma} from '@/lib/prisma'
import {noStoreHeaders} from '@/lib/api-helpers'
import {safeParseBody,validateSameOrigin} from '@/lib/validation'
import {buildUserActionKey,enforceRateLimit} from '@/lib/rate-limit'
import {getuiConfiguration,sendGetuiBindingProof} from '@/lib/getui-push'
import {parseAndroidDevice} from '@/lib/android-push-policy'
export const runtime='nodejs'
export const dynamic='force-dynamic'
const json=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:noStoreHeaders})
async function authorize(request:NextRequest,writing=false){const session=await auth(request);if(!session?.user?.id)return{response:json({error:'未登录'},401)};if(writing){const origin=validateSameOrigin(request);if(!origin.valid)return{response:json({error:origin.error},403)}}const limit=enforceRateLimit({key:buildUserActionKey('android-push-'+(writing?'write':'read'),session.user.id,request),limit:writing?20:60,windowMs:60_000});if(!limit.allowed)return{response:json({error:'操作过于频繁，请稍后重试'},429)};return{userId:session.user.id}}
export async function GET(request:NextRequest){const access=await authorize(request);if(access.response)return access.response;const deviceId=request.nextUrl.searchParams.get('deviceId')||'';const entry=await prisma.systemPushSubscription.findFirst({where:{userId:access.userId,platform:'ANDROID',endpoint:'getui:'+deviceId},select:{enabled:true,passwordVersion:true,getuiClientId:true}});const user=await prisma.user.findUnique({where:{id:access.userId},select:{passwordVersion:true}});return json({available:Boolean(getuiConfiguration()&&process.env.REMINDER_ENABLED==='true'),enabled:Boolean(entry?.enabled&&entry.passwordVersion===user?.passwordVersion),clientId:entry?.getuiClientId||null})}
export async function POST(request:NextRequest){
 const access=await authorize(request,true);if(access.response)return access.response
 if(!getuiConfiguration()||process.env.REMINDER_ENABLED!=='true')return json({error:'安卓推送服务暂未配置'},503)
 const {data,error}=await safeParseBody(request);if(!data)return json({error},400);const device=parseAndroidDevice(data);if(!device)return json({error:'设备推送编号无效'},400)
 if(data.action==='challenge'){
  const limit=enforceRateLimit({key:'android-proof:'+access.userId,limit:5,windowMs:120_000});if(!limit.allowed)return json({error:'验证过于频繁，请稍后重试'},429)
  const proof=randomBytes(32).toString('hex'),challenge=await prisma.androidPushChallenge.create({data:{userId:access.userId!,...device,proofHash:createHash('sha256').update(proof).digest('hex'),expiresAt:new Date(Date.now()+120_000)}})
  try{await sendGetuiBindingProof(device.clientId,challenge.id,proof);return json({challengeId:challenge.id})}catch{await prisma.androidPushChallenge.delete({where:{id:challenge.id}});return json({error:'设备验证推送失败，请重试'},502)}
 }
 if(data.action!=='enable'||typeof data.challengeId!=='string'||typeof data.proof!=='string'||!/^[a-f0-9]{64}$/.test(data.proof))return json({error:'设备验证信息无效'},400)
 const challenge=await prisma.androidPushChallenge.findFirst({where:{id:data.challengeId,userId:access.userId,deviceId:device.deviceId,clientId:device.clientId,consumedAt:null,expiresAt:{gt:new Date()}}})
 const hash=createHash('sha256').update(data.proof).digest('hex');if(!challenge||!timingSafeEqual(Buffer.from(hash),Buffer.from(challenge.proofHash)))return json({error:'设备验证失败，请重新开启'},403)
 try{await prisma.$transaction(async tx=>{
  const consumed=await tx.androidPushChallenge.updateMany({where:{id:challenge.id,consumedAt:null,expiresAt:{gt:new Date()}},data:{consumedAt:new Date()}});if(consumed.count!==1)throw Error('PROOF_EXPIRED')
  const user=await tx.user.findUnique({where:{id:access.userId},select:{passwordVersion:true}});if(!user)throw Error('USER_MISSING')
  await tx.systemPushSubscription.deleteMany({where:{OR:[{endpoint:'getui:'+device.deviceId},{getuiClientId:device.clientId}]}})
  const count=await tx.systemPushSubscription.count({where:{userId:access.userId}});if(count>=10)throw Error('DEVICE_LIMIT')
  await tx.systemPushSubscription.create({data:{userId:access.userId!,platform:'ANDROID',endpoint:'getui:'+device.deviceId,endpointHash:createHash('sha256').update('getui:'+device.deviceId).digest('hex'),getuiClientId:device.clientId,p256dh:'',auth:'',passwordVersion:user.passwordVersion,enabled:true}})
 });return json({enabled:true})}catch(error){return json({error:error instanceof Error&&error.message==='DEVICE_LIMIT'?'通知设备数量已达上限':'设备绑定失败，请重试'},409)}
}
export async function DELETE(request:NextRequest){const access=await authorize(request,true);if(access.response)return access.response;const{data}=await safeParseBody(request);if(!data||typeof data.deviceId!=='string'||!/^[0-9a-f-]{36}$/i.test(data.deviceId))return json({error:'设备编号无效'},400);await prisma.systemPushSubscription.deleteMany({where:{userId:access.userId,platform:'ANDROID',endpoint:'getui:'+data.deviceId.toLowerCase()}});return json({enabled:false})}
