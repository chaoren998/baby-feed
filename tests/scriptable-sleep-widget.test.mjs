import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const source=readFileSync(new URL('../scriptable/途途睡眠时间轴.js',import.meta.url),'utf8')
function widgetRuntime(extra={}){
 const images=[],widgets=[],draws=[]
 class Color{constructor(hex){this.hex=hex}static dynamic(light,dark){return{light,dark}}}
 class DrawContext{constructor(){this.ops=[];draws.push(this)}setFillColor(v){this.fill=v}fillRect(r){this.ops.push({kind:'rect',...r,color:this.fill})}setTextColor(v){this.color=v}setFont(v){this.font=v}setTextAlignedRight(){this.align='right'}setTextAlignedLeft(){this.align='left'}drawTextInRect(text,r){this.ops.push({kind:'text',text,rect:r,color:this.color,font:this.font,align:this.align})}getImage(){const image={size:this.size,ops:this.ops};images.push(image);return image}}
 class Rect{constructor(x,y,width,height){Object.assign(this,{x,y,width,height})}}
 class Size{constructor(width,height){Object.assign(this,{width,height})}}
 class ListWidget{constructor(){widgets.push(this)}setPadding(...padding){this.padding=padding}addText(text){return{text}}addSpacer(){}async presentSmall(){}async presentMedium(){}async presentLarge(){}}
 const state=new Map(),files=new Map(),fileManager={documentsDirectory:()=>'/documents',joinPath:(a,b)=>a+'/'+b,fileExists:path=>files.has(path),createDirectory:()=>{},writeString:(path,value)=>files.set(path,value),readString:path=>files.get(path),remove:path=>files.delete(path)}
 const context={Date,Math,JSON,Number,String,Array,Promise,Object,Error,encodeURIComponent,Color,DrawContext,Rect,Size,ListWidget,Font:{boldSystemFont:size=>({size,bold:true}),systemFont:size=>({size,bold:false})},Keychain:{contains:key=>state.has(key),get:key=>state.get(key),set:(key,value)=>state.set(key,value)},FileManager:{local:()=>fileManager},Script:{setWidget:w=>{},complete:()=>{},name:()=> '途途睡眠时间轴'},args:{widgetParameter:'demo'},config:{runsInWidget:true,widgetFamily:'medium'},...extra}
 runInNewContext(source.replace(/await runSleepWidget\(\);\s*$/,''),context)
 return{context,images,widgets,draws,files,state}
}

const timestamp=value=>Date.parse(value),date='2026-12-17',at=time=>`${date}T${time}:00+08:00`
const snapshot=(segments,ongoing=[],asOf=timestamp(at('20:00')))=>({date,asOf,babyName:'途途',summary:{segments:segments.map(([start,end])=>({segmentStart:start,segmentEnd:end}))},ongoing})

test('sleep widget shows the configured 14-hour goal and deterministic example',()=>{
 const{context}=widgetRuntime(),model=context.createSleepModel(context.demoSleepSnapshot(date))
 assert.equal(model.totalMinutes,680);assert.equal(model.remainingMinutes,160);assert.equal(model.activeMinutes,150);assert.equal(model.reached,false);assert.equal(model.demo,true)
 assert.equal(context.sleepDuration(model.totalMinutes),'11时20分');assert.equal(context.sleepDuration(model.remainingMinutes),'2时40分')
})

test('sleep intervals count only the requested Beijing calendar day and deduplicate overlap',()=>{
 const{context}=widgetRuntime(),model=context.createSleepModel(snapshot([['2026-12-16T23:00:00+08:00',at('07:00')],[at('06:00'),at('08:00')],[at('13:00'),at('14:00')]]))
 assert.equal(model.totalMinutes,540);assert.equal(model.count,2);assert.equal(model.remainingMinutes,300)
 assert.equal(context.beijingDay(timestamp('2026-12-16T16:10:00Z')),date)
})

test('ongoing sleep contributes through the refresh instant without double counting',()=>{
 const{context}=widgetRuntime(),model=context.createSleepModel(snapshot([[at('00:00'),at('07:00')],[at('12:00'),at('13:00')]], [{sleepStartTime:at('12:30'),sleepEndTime:null}],timestamp(at('14:00'))))
 assert.equal(model.totalMinutes,540);assert.equal(model.activeMinutes,90);assert.equal(model.count,2)
 const cached=context.createSleepModel({...snapshot([], [{sleepStartTime:at('12:30'),sleepEndTime:null}],timestamp(at('14:00'))),cached:true})
 assert.equal(cached.totalMinutes,90);assert.equal(cached.cached,true)
})

test('empty, invalid and complete-goal states are bounded',()=>{
 const{context}=widgetRuntime();const empty=context.createSleepModel(snapshot([]));assert.equal(empty.totalMinutes,0);assert.equal(empty.remainingMinutes,840)
 const reached=context.createSleepModel(snapshot([[at('00:00'),at('16:00')]]));assert.equal(reached.totalMinutes,960);assert.equal(reached.progress,1);assert.equal(reached.remainingMinutes,0);assert.equal(reached.reached,true)
 const invalid=context.createSleepModel(snapshot([['bad',at('14:00')],[at('16:00'),at('14:00')]]));assert.equal(invalid.totalMinutes,0)
})

test('demo renders using supported Scriptable drawing methods in small, medium and large widgets',async()=>{
 for(const family of['small','medium','large']){
  const{context,images,widgets}=widgetRuntime({config:{runsInWidget:true,widgetFamily:family}})
  await context.runSleepWidget();assert.equal(images.length,1);assert.equal(widgets.length,1);assert.equal(widgets[0].padding.join(','),'0,0,0,0');assert.equal(widgets[0].url,'https://154.8.237.238/')
  assert.ok(images[0].ops.some(op=>op.kind==='text'&&op.text==='11时20分'));assert.ok(images[0].ops.some(op=>op.kind==='text'&&op.text==='还差 2时40分'))
  for(const op of images[0].ops.filter(op=>op.kind==='rect')){assert.ok(op.x>=-0.01&&op.y>=0);assert.ok(op.x+op.width<=images[0].size.width+0.01);assert.ok(op.y+op.height<=images[0].size.height+0.01)}
 }
})

test('sleep widgets open the configured application home in normal and error states',()=>{
 const{context}=widgetRuntime(),model=context.createSleepModel(context.demoSleepSnapshot(date))
 for(const family of['small','medium','large'])assert.equal(context.makeSleepWidget(model,family,'https://app.example///').url,'https://app.example/')
 assert.equal(context.sleepErrorWidget('读取失败','https://app.example/').url,'https://app.example/')
 assert.equal(context.sleepErrorWidget('尚未配置').url,'https://154.8.237.238/')
})

test('live widget navigation uses its configured home even when credentials fail',async()=>{
 class Request{async loadJSON(){this.response={statusCode:401};return{error:'未授权'}}}
 const{context,widgets,state}=widgetRuntime({Request,args:{widgetParameter:'live'}})
 state.set('tutu.sleep-widget.connection.v1',JSON.stringify({baseUrl:'https://app.example',apiKey:'bfk_'+'x'.repeat(32),babyId:'baby',babyName:'途途'}))
 await context.runSleepWidget();assert.equal(widgets.length,1);assert.equal(widgets[0].url,'https://app.example/')
})

test('live data is fetched through separate completed and ongoing endpoints with credentials in headers',async()=>{
 const calls=[];class Request{constructor(url){this.url=url}async loadJSON(){calls.push(this);this.response={statusCode:200};return this.url.includes('/sleep-summary')?{segments:[{segmentStart:at('00:00'),segmentEnd:at('07:00')}]}:[{sleepStartTime:at('12:00'),sleepEndTime:null}]}}
 const{context,files}=widgetRuntime({Request}),connection={baseUrl:'https://app.example',apiKey:'bfk_'+'x'.repeat(32),babyId:'baby',babyName:'途途'},result=await context.readSleepSnapshot(connection,timestamp(at('14:00')))
 assert.equal(calls.length,2);assert.ok(calls.every(c=>c.headers.Authorization==='Bearer '+connection.apiKey&&!c.url.includes(connection.apiKey)));assert.ok(calls.some(c=>c.url.includes('type=SLEEP')));assert.equal(result.demo,undefined)
 assert.ok([...files.values()].every(value=>!value.includes(connection.apiKey)))
})

test('authentication failures do not reuse cached private data; offline cache is labeled and frozen',async()=>{
 let code=200;class Request{constructor(url){this.url=url}async loadJSON(){if(code===0)throw Error('offline');this.response={statusCode:code};return this.url.includes('/sleep-summary')?{segments:[]}:[{sleepStartTime:at('12:00'),sleepEndTime:null}]}}
 const{context,files}=widgetRuntime({Request}),connection={baseUrl:'https://app.example',apiKey:'bfk_'+'x'.repeat(32),babyId:'baby',babyName:'途途'}
 await context.readSleepSnapshot(connection,timestamp(at('14:00')));code=0;const cached=await context.readSleepSnapshot(connection,timestamp(at('14:15')));assert.equal(cached.cached,true);assert.equal(cached.asOf,timestamp(at('14:00')))
 code=401;await assert.rejects(()=>context.readSleepSnapshot(connection,timestamp(at('14:20'))),/API Key/);assert.equal(files.size,0)
})
