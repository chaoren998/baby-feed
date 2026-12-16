import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { normalizeNursingInput, nursingSeconds, nursingInputError, nursingEndTime, lastNursingSide, formatNursingSide, nursingEditError, nursingSecondsForEdit } from '../lib/nursing-records.ts'
import { normalizeDiaperInput, diaperStatusText, withStoolDefaults, diaperInputError } from '../lib/diaper-details.ts'
import { touchSide, measure, setSideSeconds, originOf, timeLabel } from '../components/record-composer/breast-clock.ts'
import { latestCareTimes } from '../lib/recent-care.ts'

// 新记录保留秒数，同时兼容现有按分钟汇总的接口。
test('nursing seconds survive normalization and end time matches effective duration', () => {
  const record = normalizeNursingInput({leftBreastSeconds: 617, rightBreastSeconds: 304, lastBreastSide: 'left'})
  assert.deepEqual(nursingSeconds(record), {left:617,right:304,total:921})
  assert.equal(record.leftBreastDuration + record.rightBreastDuration, 15)
  assert.equal(nursingEndTime('2026-12-16T23:55:00+08:00',record),'2026-12-16T16:10:21.000Z')
  assert.equal(lastNursingSide(record),'left')
  assert.equal(formatNursingSide('左侧',record.leftBreastSeconds,record.leftBreastDuration),'左侧10分17秒')
})

test('partial edits preserve the other side and explicit minute edits replace seconds', () => {
  const previous = normalizeNursingInput({leftBreastSeconds:617,rightBreastSeconds:304,lastBreastSide:'right'})
  const notesOnly = normalizeNursingInput({notes:'安稳'},previous)
  assert.deepEqual(notesOnly,previous)
  const changed = normalizeNursingInput({leftBreastDuration:8},previous)
  assert.deepEqual(nursingSeconds(changed),{left:480,right:304,total:784})
  assert.equal(changed.leftBreastSeconds,null)
  assert.equal(changed.lastBreastSide,'right')
})

test('nursing rejects invalid seconds and total beyond 99:59 and handles unknown historical side', () => {
  assert.equal(nursingInputError({type:'BREAST_MILK',leftBreastSeconds:5900,rightBreastSeconds:99}),'')
  for (const value of [-1,1.5,6000,NaN,'10']) assert.ok(nursingInputError({leftBreastSeconds:value}))
  assert.ok(nursingInputError({type:'BREAST_MILK',leftBreastSeconds:5000,rightBreastSeconds:1000}))
  assert.equal(lastNursingSide({leftBreastDuration:10,rightBreastDuration:5}),null)
  assert.equal(lastNursingSide({leftBreastDuration:10,rightBreastDuration:0}),'left')
})

test('diaper defaults are idempotent and existing choices are kept', () => {
  const defaults = withStoolDefaults('红屁股：有')
  assert.equal(defaults,'红屁股：有 · 黄色 · 糊状 · 适中')
  assert.equal(withStoolDefaults(defaults),defaults)
  assert.equal(withStoolDefaults('绿色 · 奶瓣 · 量少'),'绿色 · 奶瓣 · 量少')
})

test('diaper details persist independently and old status remains editable', () => {
  const old = {diaperType:'BOTH',diaperStatus:'黄色 · 糊状 · 奶瓣 · 适中 · 红屁股：有 · 更换纸尿裤'}
  const record = normalizeDiaperInput({},old)
  assert.equal(record.stoolColor,'黄色')
  assert.deepEqual(JSON.parse(record.stoolShapes),['糊状','奶瓣'])
  assert.equal(record.stoolAmount,'适中')
  assert.equal(record.diaperRash,true)
  const changed = normalizeDiaperInput({stoolColor:'绿色'}, {...old,...record})
  assert.equal(changed.stoolColor,'绿色')
  assert.equal(changed.diaperRash,true)
  assert.match(diaperStatusText({...changed,diaperType:'BOTH'}),/更换纸尿裤/)
  const pee = normalizeDiaperInput({diaperType:'PEE'}, {...old,...record})
  assert.equal(pee.stoolColor,null)
  assert.equal(pee.stoolShapes,null)
  assert.equal(pee.stoolAmount,null)
  assert.match(pee.diaperStatus,/红屁股：有/)
  assert.doesNotMatch(pee.diaperStatus,/黄色|糊状|奶瓣|适中/)
  assert.ok(diaperInputError({stoolShapes:['糊状','糊状']}))
  assert.ok(diaperInputError({diaperRash:'有'}))
})

test('recent care uses latest actual time across days and ignores older backfill and future records', () => {
  const now = Date.parse('2026-12-16T08:00:00Z')
  const recent = latestCareTimes([
    {type:'BREAST_MILK',startTime:'2026-12-15T23:00:00Z'},
    {type:'BREAST_MILK',startTime:'2026-12-16T07:00:00Z'},
    {type:'BREAST_MILK',startTime:'2026-12-16T09:00:00Z'},
    {type:'FORMULA',startTime:'2026-12-15T20:00:00Z'},
  ],[
    {type:'DIAPER',recordedAt:'2026-12-16T06:00:00Z'},
    {type:'SLEEP',recordedAt:'2026-12-16T05:00:00Z',sleepEndTime:'2026-12-16T05:00:00Z'},
    {type:'SLEEP',recordedAt:'2026-12-16T07:00:00Z',sleepEndTime:null},
  ],now)
  assert.deepEqual(recent,{breast:'2026-12-16T07:00:00Z',formula:'2026-12-15T20:00:00Z',wake:'2026-12-16T05:00:00Z',diaper:'2026-12-16T06:00:00Z'})
})

test('care migration preserves a pre-existing record and is idempotent', () => {
  const dir = mkdtempSync(join(tmpdir(),'baby-care-migration-'))
  const path = join(dir,'test.db')
  const db = new Database(path)
  try {
    db.exec(`CREATE TABLE FeedingRecord (id TEXT PRIMARY KEY,babyId TEXT,type TEXT,startTime TEXT,createdAt TEXT,updatedAt TEXT,leftBreastDuration INTEGER,rightBreastDuration INTEGER);
      CREATE TABLE HealthRecord (id TEXT PRIMARY KEY,babyId TEXT,type TEXT,recordedAt TEXT,createdAt TEXT,updatedAt TEXT,diaperType TEXT,diaperStatus TEXT);
      INSERT INTO FeedingRecord VALUES ('f','b','BREAST_MILK','2026-12-15','2026-12-15','2026-12-15',10,5);
      INSERT INTO HealthRecord VALUES ('h','b','DIAPER','2026-12-15','2026-12-15','2026-12-15','BOTH','黄色 · 糊状');`)
    const migration = readFileSync(new URL('../prisma/migrations/20261216090000_care_record_details/migration.sql',import.meta.url),'utf8')
    db.exec(migration)
    assert.deepEqual(db.prepare('SELECT leftBreastDuration,rightBreastDuration,leftBreastSeconds FROM FeedingRecord').get(),{leftBreastDuration:10,rightBreastDuration:5,leftBreastSeconds:null})
    assert.deepEqual(db.prepare('SELECT diaperStatus,stoolColor FROM HealthRecord').get(),{diaperStatus:'黄色 · 糊状',stoolColor:null})
    db.prepare('UPDATE FeedingRecord SET leftBreastSeconds=?,rightBreastSeconds=?,lastBreastSide=?').run(617,304,'right')
    db.prepare('UPDATE HealthRecord SET stoolColor=?,stoolShapes=?,stoolAmount=?,diaperRash=?').run('黄色','["糊状","奶瓣"]','适中',1)
    assert.deepEqual(db.prepare('SELECT leftBreastSeconds,rightBreastSeconds,lastBreastSide FROM FeedingRecord').get(),{leftBreastSeconds:617,rightBreastSeconds:304,lastBreastSide:'right'})
    assert.deepEqual(db.prepare('SELECT stoolColor,stoolShapes,stoolAmount,diaperRash FROM HealthRecord').get(),{stoolColor:'黄色',stoolShapes:'["糊状","奶瓣"]',stoolAmount:'适中',diaperRash:1})
    const fullPath=join(dir,'full.db')
    for (let i=0;i<2;i++) execFileSync(process.execPath,['scripts/migrate.mjs'],{cwd:process.cwd(),env:{...process.env,DATABASE_URL:`file:${fullPath}`},encoding:'utf8'})
  } finally {db.close();rmSync(dir,{recursive:true,force:true})}
})

test('pause and side switch retain effective durations and last pause marker', () => {
  const base = Date.parse('2026-12-16T06:00:00Z')
  let timer = touchSide(null,'left','b',base)
  timer = touchSide(timer,'left','b',base+60000)
  assert.equal(timer.lastPausedSide,'left')
  assert.deepEqual(measure(timer,base+120000),{left:60,right:0,total:60})
  timer = touchSide(timer,'right','b',base+120000)
  assert.equal(timer.lastPausedSide,'left')
  timer = touchSide(timer,'right','b',base+240000)
  assert.equal(timer.lastPausedSide,'right')
  assert.deepEqual(measure(timer,base+360000),{left:60,right:120,total:180})
  const restored = JSON.parse(JSON.stringify(timer))
  assert.equal(restored.lastPausedSide,'right')
  assert.deepEqual(measure(restored,base+600000),{left:60,right:120,total:180})
  timer = setSideSeconds(timer,'right',300,base+360000)
  assert.equal(timer.pausedAt,base+240000)
  assert.equal(originOf(timer)+measure(timer,base+360000).total*1000,base+360000)
  assert.equal(timeLabel(3900),'65:00')
  assert.equal(timeLabel(7000),'99:59')
})

test('explicit clearing of diaper details does not restore legacy selections', () => {
  const previous = {diaperType:'BOTH',stoolColor:'黄色',stoolShapes:'["糊状"]',stoolAmount:'适中',diaperRash:true,diaperStatus:'黄色 · 糊状 · 适中 · 红屁股：有'}
  const cleared = normalizeDiaperInput({stoolColor:null,stoolShapes:[],stoolAmount:null,diaperRash:null},previous)
  assert.deepEqual(cleared,{stoolColor:null,stoolShapes:null,stoolAmount:null,diaperRash:null,diaperStatus:null})
})

test('sub-minute nursing remains editable without rounding away its seconds', () => {
  const short = {leftBreastSeconds:5,rightBreastSeconds:0,leftBreastDuration:1,rightBreastDuration:0}
  assert.equal(nursingEditError(short,'0','0'),'')
  assert.deepEqual(nursingSecondsForEdit(short,'0','0'),{leftBreastSeconds:5,rightBreastSeconds:0})
  assert.equal(nursingEditError(short,'1','0'),'')
  assert.deepEqual(nursingSecondsForEdit(short,'1','0'),{leftBreastSeconds:60,rightBreastSeconds:0})
  assert.ok(nursingEditError(short,'100','0'))
  assert.ok(nursingEditError(short,'1.5','0'))
  assert.ok(nursingEditError({leftBreastSeconds:120,rightBreastSeconds:0},'0','0'))
})
