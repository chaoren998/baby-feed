export interface AndroidPushStatus {platform:'android';supported:boolean;notificationsEnabled:boolean;consent:boolean;enabled:boolean;clientId:string;deviceId:string;proofId:string;proof:string}
interface AndroidTransport {postMessage:(message:string)=>void;onmessage:((event:{data:string})=>void)|null}
declare global {interface Window{TutuNative?:AndroidTransport}}
const pending=new Map<string,{resolve:(value:AndroidPushStatus)=>void;reject:(error:Error)=>void;timer:ReturnType<typeof setTimeout>}>()
let initialized=false
export function hasAndroidNativePush(){return typeof window!=='undefined' && typeof window.TutuNative?.postMessage==='function'}
export function androidNativeRequest(action:'status'|'enable'|'activate'|'disable'|'settings'):Promise<AndroidPushStatus>{
 if(!hasAndroidNativePush())return Promise.reject(new Error('请在安卓安装包中使用系统提示'))
 if(!initialized){window.TutuNative!.onmessage=event=>{try{const data=JSON.parse(event.data),item=pending.get(data.id);if(!item)return;clearTimeout(item.timer);pending.delete(data.id);if(data.error)item.reject(new Error(data.error));else item.resolve(data.result)}catch{}};initialized=true}
 const id=crypto.randomUUID();return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{pending.delete(id);reject(new Error('设备操作超时，请重试'))},action==='enable'?120_000:10_000);pending.set(id,{resolve,reject,timer});window.TutuNative!.postMessage(JSON.stringify({id,action}))})
}
