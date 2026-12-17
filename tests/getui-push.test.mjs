import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {getuiAuthBody,getuiNotificationBody,getuiRequest,ANDROID_APPLICATION_ID} from '../lib/getui-push.ts'
import {parseAndroidDevice} from '../lib/android-push-policy.ts'

test('Getui authentication signs only server configuration and refreshes expired tokens',async()=>{
 const config={appId:'app-id',appKey:'app-key',masterSecret:'master-secret'},timestamp='1700000000000'
 assert.deepEqual(getuiAuthBody(config,timestamp),{appkey:config.appKey,timestamp,sign:createHash('sha256').update(config.appKey+timestamp+config.masterSecret).digest('hex')})
 let auths=0,calls=0;const fetcher=async(url,options)=>{if(url.endsWith('/auth')){auths++;return new Response(JSON.stringify({code:0,data:{token:'token-'+auths,expire_time:Date.now()+3600000}}))}calls++;assert.equal(options.headers.token,'token-'+auths);return new Response(JSON.stringify(calls===1?{code:10001}:{code:0,data:{taskid:'task'}}))}
 assert.deepEqual(await getuiRequest('/push/single/cid',{x:1},{configuration:config,fetcher}),{taskid:'task'});assert.equal(auths,2);assert.equal(calls,2)
})

test('Android notifications use the app channel and open the reminder page with bounded copy',()=>{
 assert.equal(ANDROID_APPLICATION_ID,'com.tutu.growthdiary')
 const body=getuiNotificationBody({clientId:'c'.repeat(32),title:'途'.repeat(70),body:'字'.repeat(300),requestId:'r'.repeat(32),ttl:700000})
 assert.equal(body.settings.ttl,600000);assert.equal(Array.from(body.push_message.notification.title).length,50);assert.equal(Array.from(body.push_message.notification.body).length,256)
 assert.equal(body.push_message.notification.channel_id,'tutu_care_reminders');assert.equal(body.push_message.notification.click_type,'intent');assert.ok(body.push_message.notification.intent.includes('com.tutu.growthdiary.MainActivity'))
})

test('Android device input is restricted to valid device and push identifiers',()=>{
 const valid={deviceId:'abcde123-1234-1234-1234-123456789abc',clientId:'c'.repeat(32)};assert.deepEqual(parseAndroidDevice(valid),valid)
 for(const value of [{...valid,deviceId:'invalid'},{...valid,clientId:'x'},{...valid,clientId:'https://private'},null])assert.equal(parseAndroidDevice(value),null)
})

test('Android wrapper exposes push only to the trusted main-frame origin after user consent',()=>{
 const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8'),activity=read('android/app/src/main/java/com/tutu/growthdiary/MainActivity.java'),application=read('android/app/src/main/java/com/tutu/growthdiary/TutuApplication.java')
 assert.match(activity,/WebViewCompat.addWebMessageListener/);assert.match(activity,/!isMainFrame\|\|!BuildConfig.APP_ORIGIN.equals/);assert.match(activity,/MIXED_CONTENT_NEVER_ALLOW/);assert.match(activity,/POST_NOTIFICATIONS/);assert.match(activity,/同意并开启/);assert.match(application,/getBoolean\("consent", false\)/)
 assert.doesNotMatch(read('android/app/build.gradle'),/MASTERSECRET|MASTER_SECRET|APP_SECRET/)
 assert.match(read('app/api/reminders/android-notifications/route.ts'),/timingSafeEqual/);assert.match(read('app/api/reminders/android-notifications/route.ts'),/sendGetuiBindingProof/)
})
