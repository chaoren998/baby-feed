'use client'

import {useCallback,useEffect,useRef,useState} from 'react'
import {androidNativeRequest,type AndroidPushStatus} from '@/lib/android-native-push'
import {APP_NAME} from '@/lib/app-brand'

const wait=(ms:number)=>new Promise(r=>window.setTimeout(r,ms))
export default function AndroidNotificationSetting(){
 const[status,setStatus]=useState<AndroidPushStatus|null>(null),[enabled,setEnabled]=useState(false),[available,setAvailable]=useState(false),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('')
 const changing=useRef(false)
 const load=useCallback(async()=>{
  const native=await androidNativeRequest('status');setStatus(native)
  const response=await fetch('/api/reminders/android-notifications?deviceId='+encodeURIComponent(native.deviceId),{cache:'no-store'}),data=await response.json();if(!response.ok)throw Error(data.error||'通知状态加载失败')
  setAvailable(Boolean(data.available));setEnabled(Boolean(native.enabled&&native.notificationsEnabled&&data.enabled&&(!data.clientId||data.clientId===native.clientId)));setLoading(false)
 },[])
 useEffect(()=>{let mounted=true;const refresh=()=>{if(!changing.current&&mounted)void load().catch(e=>{if(mounted){setError(e.message);setLoading(false)}})};refresh();window.addEventListener('tutu:native-push-change',refresh);window.addEventListener('focus',refresh);return()=>{mounted=false;window.removeEventListener('tutu:native-push-change',refresh);window.removeEventListener('focus',refresh)}},[load])
 async function toggle(){
  if(busy||loading||!status)return;changing.current=true;setBusy(true);setError('');setMessage('');let boundDeviceId=''
  try{
   if(enabled){await androidNativeRequest('disable');setEnabled(false);const r=await fetch('/api/reminders/android-notifications',{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({deviceId:status.deviceId})});if(!r.ok)throw Error('设备已关闭通知，服务端状态同步失败');setMessage('系统提示已关闭，提醒规则保留')}
   else{
    let native=await androidNativeRequest('enable');setStatus(native)
    for(let i=0;!native.clientId&&i<30;i++){await wait(1000);native=await androidNativeRequest('status')}
    if(!native.clientId)throw Error('设备推送编号尚未就绪，请稍后重试')
    const challengeResponse=await fetch('/api/reminders/android-notifications',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'challenge',deviceId:native.deviceId,clientId:native.clientId})}),challenge=await challengeResponse.json();if(!challengeResponse.ok)throw Error(challenge.error||'设备验证失败')
    for(let i=0;i<90;i++){native=await androidNativeRequest('status');if(native.proofId===challenge.challengeId&&native.proof)break;if(i===89)throw Error('设备验证超时，请重试');await wait(1000)}
    const r=await fetch('/api/reminders/android-notifications',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'enable',deviceId:native.deviceId,clientId:native.clientId,challengeId:native.proofId,proof:native.proof})}),data=await r.json();if(!r.ok)throw Error(data.error||'设备绑定失败')
    boundDeviceId=native.deviceId;const active=await androidNativeRequest('activate');setStatus(active);setEnabled(true);setMessage('系统提示已开启，提醒到时将发送系统通知')
   }
  }catch(e){if(!enabled){await androidNativeRequest('disable').catch(()=>{});if(boundDeviceId)await fetch('/api/reminders/android-notifications',{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({deviceId:boundDeviceId})}).catch(()=>{})}setError(e instanceof Error?e.message:'操作失败，请重试')}finally{changing.current=false;setBusy(false)}
 }
 return <section data-system-notifications="android" className="rounded-2xl border border-border-soft bg-surface p-4 sm:p-5"><div className="flex items-center justify-between gap-4"><div className="min-w-0 flex-1"><h2 className="text-sm font-medium text-foreground">系统提示</h2><p id="android-notification-hint" className="mt-1 text-xs leading-5 text-foreground-muted">{status&&!status.notificationsEnabled?`请在系统设置中允许${APP_NAME}通知`:'开启后，提醒到时通过本机系统通知推送'}</p></div><button type="button" role="switch" aria-label="系统提示" aria-checked={enabled} aria-describedby="android-notification-hint" disabled={loading||busy||!available} onClick={()=>void toggle()} className="mobile-touch-target flex shrink-0 items-center justify-center bg-transparent disabled:opacity-50"><span className={`relative inline-flex h-6 w-11 items-center rounded-full border transition-colors ${enabled?'border-brand-500 bg-brand-500':'border-border-strong bg-surface-sunken'}`}><span className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${enabled?'translate-x-6':'translate-x-1'}`}/></span></button></div>{status&&!status.notificationsEnabled&&<button type="button" onClick={()=>void androidNativeRequest('settings')} className="mt-2 min-h-11 text-sm text-brand-600">打开系统通知设置</button>}{error?<p role="alert" className="mt-2 text-xs text-red-700">{error}</p>:message?<p role="status" className="mt-2 text-xs text-foreground-muted">{message}</p>:!loading&&!available?<p className="mt-2 text-xs text-foreground-muted">安卓推送服务暂未配置</p>:null}</section>
}
