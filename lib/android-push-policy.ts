export function parseAndroidDevice(value:unknown):{deviceId:string;clientId:string}|null{
 if(!value||typeof value!=='object')return null
 const v=value as Record<string,unknown>
 if(typeof v.deviceId!=='string'||!/^[0-9a-f-]{36}$/i.test(v.deviceId))return null
 if(typeof v.clientId!=='string'||!/^[a-zA-Z0-9_-]{16,128}$/.test(v.clientId))return null
 return {deviceId:v.deviceId.toLowerCase(),clientId:v.clientId}
}
