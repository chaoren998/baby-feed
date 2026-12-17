import { createHash, randomBytes } from 'node:crypto'

export const ANDROID_APPLICATION_ID='com.tutu.growthdiary'
export const ANDROID_NOTIFICATION_CHANNEL='tutu_care_reminders'
export interface GetuiConfiguration {appId:string;appKey:string;masterSecret:string}
export function getuiConfiguration():GetuiConfiguration|null{
 const appId=process.env.GETUI_APP_ID||'',appKey=process.env.GETUI_APP_KEY||'',masterSecret=process.env.GETUI_MASTER_SECRET||''
 return appId&&appKey&&masterSecret?{appId,appKey,masterSecret}:null
}
export function getuiAuthBody(config:GetuiConfiguration,timestamp=String(Date.now())){
 return {appkey:config.appKey,timestamp,sign:createHash('sha256').update(config.appKey+timestamp+config.masterSecret).digest('hex')}
}
let token:{value:string;expires:number;appId:string}|null=null
let tokenRequest:Promise<string>|null=null
export class GetuiPushError extends Error {code:number;constructor(code:number,message:string){super(message);this.code=code;this.name='GetuiPushError'}}
export async function getuiRequest(path:string,body:unknown,options:{fetcher?:typeof fetch;configuration?:GetuiConfiguration;refresh?:boolean}={}):Promise<Record<string,unknown>>{
 const config=options.configuration||getuiConfiguration();if(!config)throw new GetuiPushError(503,'个推服务暂未配置')
 const fetcher=options.fetcher||fetch,base='https://restapi.getui.com/v2/'+encodeURIComponent(config.appId)
 const getToken=async()=>{
  if(!options.refresh&&token&&token.appId===config.appId&&token.expires>Date.now()+60_000)return token.value
  if(!tokenRequest)tokenRequest=(async()=>{
   const r=await fetcher(base+'/auth',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(getuiAuthBody(config)),signal:AbortSignal.timeout(10_000)})
   const data=await r.json();if(!r.ok||data.code!==0||typeof data.data?.token!=='string')throw new GetuiPushError(Number(data.code)||r.status,'个推鉴权失败')
   token={value:data.data.token,expires:Number(data.data.expire_time)||Date.now()+3600_000,appId:config.appId};return token.value
  })().finally(()=>{tokenRequest=null})
  return tokenRequest
 }
 const authToken=await getToken(),r=await fetcher(base+path,{method:'POST',headers:{'Content-Type':'application/json',token:authToken},body:JSON.stringify(body),signal:AbortSignal.timeout(10_000)})
 const result=await r.json();if(result.code===10001&&!options.refresh){token=null;return getuiRequest(path,body,{...options,refresh:true})}
 if(!r.ok||result.code!==0)throw new GetuiPushError(Number(result.code)||r.status,'个推请求失败')
 return result.data||{}
}
export function getuiNotificationBody(input:{clientId:string;title:string;body:string|null;requestId:string;ttl:number}){
 const intent=`intent://reminders#Intent;scheme=tutu;package=${ANDROID_APPLICATION_ID};component=${ANDROID_APPLICATION_ID}/${ANDROID_APPLICATION_ID}.MainActivity;launchFlags=0x14000000;end`
 return {request_id:input.requestId,settings:{ttl:Math.max(1,Math.min(600_000,input.ttl))},audience:{cid:[input.clientId]},push_message:{notification:{title:Array.from(input.title).slice(0,50).join(''),body:Array.from(input.body||'打开应用查看提醒').slice(0,256).join(''),click_type:'intent',intent,channel_id:ANDROID_NOTIFICATION_CHANNEL,channel_name:'成长提醒',channel_level:4}}}
}
export async function sendGetuiNotification(input:{clientId:string;title:string;body:string|null;eventId:string;subscriptionId:string;attempt:number;ttl:number}){
 const requestId=createHash('sha256').update(input.subscriptionId+':'+input.eventId+':'+input.attempt).digest('hex').slice(0,32)
 return getuiRequest('/push/single/cid',getuiNotificationBody({...input,requestId}))
}
export async function sendGetuiBindingProof(clientId:string,challengeId:string,proof:string){
 return getuiRequest('/push/single/cid',{request_id:randomBytes(16).toString('hex'),settings:{ttl:120_000},audience:{cid:[clientId]},push_message:{transmission:JSON.stringify({kind:'tutu-bind',challengeId,proof})}})
}
