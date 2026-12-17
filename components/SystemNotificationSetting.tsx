'use client'

import { APP_NAME } from '@/lib/app-brand'

import { useEffect, useRef, useState } from 'react'
import { systemNotificationReadiness } from '@/lib/system-notifications-policy'

function deviceReadiness(){
  return systemNotificationReadiness({
    userAgent:navigator.userAgent,platform:navigator.platform,maxTouchPoints:navigator.maxTouchPoints,
    standalone:window.matchMedia('(display-mode: standalone)').matches || Boolean((navigator as Navigator & {standalone?:boolean}).standalone),
    secure:window.isSecureContext,pushSupported:'PushManager' in window,notificationSupported:'Notification' in window,serviceWorkerSupported:'serviceWorker' in navigator,
  })
}

function applicationServerKey(value:string):Uint8Array<ArrayBuffer>{
  const base64=value.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-value.length%4)%4)
  return Uint8Array.from(atob(base64),char=>char.charCodeAt(0))
}

function withTimeout<T>(promise:Promise<T>,message:string):Promise<T>{
  return new Promise((resolve,reject)=>{const timeout=window.setTimeout(()=>reject(new Error(message)),12_000);promise.then(value=>{window.clearTimeout(timeout);resolve(value)},error=>{window.clearTimeout(timeout);reject(error)})})
}

export default function SystemNotificationSetting(){
  const [readiness,setReadiness]=useState<ReturnType<typeof deviceReadiness>>('hidden')
  const [enabled,setEnabled]=useState(false),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false)
  const [permission,setPermission]=useState<NotificationPermission>('default'),[message,setMessage]=useState(''),[error,setError]=useState('')
  const [publicKey,setPublicKey]=useState<string|null>(null)
  const registration=useRef<ServiceWorkerRegistration|null>(null)
  const changing=useRef(false)
  useEffect(()=>{
    let mounted=true
    async function load(){
      const state=deviceReadiness();setReadiness(state)
      if(state!=='ready'){setLoading(false);return}
      setPermission(Notification.permission)
      try{
        const worker=await withTimeout(navigator.serviceWorker.register('/sw.js'),'通知服务加载超时，请重试')
        if(!worker.active)await withTimeout(navigator.serviceWorker.ready,'通知服务加载超时，请重试')
        const subscription=await worker.pushManager.getSubscription()
        const response=await fetch('/api/reminders/system-notifications'+(subscription?'?endpoint='+encodeURIComponent(subscription.endpoint):''),{cache:'no-store'})
        const data=await response.json()
        if(!response.ok)throw new Error(data.error || '系统提示状态加载失败')
        if(!mounted)return
        registration.current=worker;setPublicKey(data.publicKey);setEnabled(Boolean(data.enabled && subscription && Notification.permission==='granted'))
        if(!data.available)setMessage('系统提示服务暂未配置')
        if(subscription && Notification.permission!=='granted'){
          await fetch('/api/reminders/system-notifications',{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({endpoint:subscription.endpoint})})
        }
      }catch(error){if(mounted)setError(error instanceof Error?error.message:'系统提示状态加载失败')}
      finally{if(mounted)setLoading(false)}
    }
    void load()
    const refresh=()=>{if(document.visibilityState==='visible' && !changing.current)void load()}
    window.addEventListener('focus',refresh)
    document.addEventListener('visibilitychange',refresh)
    return()=>{mounted=false;window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh)}
  },[])

  async function toggle(){
    if(busy || loading || !registration.current)return
    changing.current=true
    setBusy(true);setError('');setMessage('')
    try{
      if(enabled){
        const subscription=await registration.current.pushManager.getSubscription()
        if(subscription){
          const response=await fetch('/api/reminders/system-notifications',{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({endpoint:subscription.endpoint})})
          const data=await response.json();if(!response.ok)throw new Error(data.error || '关闭失败')
          setEnabled(false)
          await subscription.unsubscribe().catch(()=>false)
        }
        setEnabled(false);setMessage('系统提示已关闭，提醒规则保留')
      }else{
        // Request permission directly from the user's switch tap, before awaiting other work.
        const nextPermission=await Notification.requestPermission();setPermission(nextPermission)
        if(nextPermission!=='granted'){setEnabled(false);setError(nextPermission==='denied'?`系统通知权限已关闭，请在 iPhone 设置中允许${APP_NAME}通知`:'尚未允许通知，系统提示未开启');return}
        if(!publicKey)throw new Error('系统提示服务暂未配置')
        let subscription=await registration.current.pushManager.getSubscription()
        if(!subscription)subscription=await registration.current.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:applicationServerKey(publicKey)})
        const response=await fetch('/api/reminders/system-notifications',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({subscription:subscription.toJSON()})})
        const data=await response.json()
        if(!response.ok){await subscription.unsubscribe();throw new Error(data.error || '开启失败')}
        setEnabled(true);setMessage('系统提示已开启，提醒到时将发送系统通知')
      }
    }catch(error){setError(error instanceof Error?error.message:'操作失败，请重试')}
    finally{changing.current=false;setBusy(false)}
  }

  if(readiness==='hidden')return null
  const hint=readiness==='https'?'请通过 HTTPS 地址打开应用，再开启系统提示':readiness==='install'?'请先在 Safari 分享菜单中选择“添加到主屏幕”，再从主屏幕打开':readiness==='unsupported'?'请升级到支持系统通知的 iOS 版本，并从主屏幕打开应用':permission==='denied'?`请在 iPhone 设置中允许${APP_NAME}通知`:'开启后，提醒到时通过本机系统通知推送'
  return <section data-system-notifications="" className="rounded-2xl border border-border-soft bg-surface p-4 sm:p-5">
    <div className="flex items-center justify-between gap-4"><div className="min-w-0 flex-1"><h2 className="text-sm font-medium text-foreground">系统提示</h2><p id="system-notification-hint" className="mt-1 text-xs leading-5 text-foreground-muted">{hint}</p></div>
      <button type="button" role="switch" aria-label="系统提示" aria-checked={enabled} aria-describedby="system-notification-hint" disabled={readiness!=='ready' || loading || busy || !publicKey || permission==='denied'} onClick={()=>void toggle()} className="mobile-touch-target flex shrink-0 items-center justify-center bg-transparent disabled:opacity-50"><span className={`relative inline-flex h-6 w-11 items-center rounded-full border transition-colors ${enabled?'border-brand-500 bg-brand-500':'border-border-strong bg-surface-sunken'}`}><span className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${enabled?'translate-x-6':'translate-x-1'}`}/></span></button>
    </div>
    {error?<p role="alert" className="mt-2 text-xs text-red-700">{error}</p>:message?<p role="status" className="mt-2 text-xs text-foreground-muted">{message}</p>:null}
  </section>
}
