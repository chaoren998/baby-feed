import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import Database from 'better-sqlite3'
import { resetApplicationData, applicationDataCounts } from '../lib/account-data-reset.mjs'

test('business reset preserves registered accounts, login identities and registration settings', () => {
  const dir = mkdtempSync(join(tmpdir(), 'baby-feed-reset-'))
  const path = join(dir, 'test.db')
  let db
  try {
    execFileSync(process.execPath, ['scripts/migrate.mjs'], {env:{...process.env,DATABASE_URL:'file:'+path},stdio:'pipe'})
    db = new Database(path)
    db.pragma('foreign_keys=ON')
    const insert = (table, row) => db.prepare(`INSERT INTO "${table}" (${Object.keys(row).map(k=>'"'+k+'"').join(',')}) VALUES (${Object.keys(row).map(()=>'?').join(',')})`).run(...Object.values(row))
    const now = '2026-12-17T03:00:00.000+00:00'
    insert('User',{id:'u',email:'registered@example.invalid',name:'注册用户',password:'hashed-password',role:'ADMIN',passwordVersion:2,activeBabyId:'b',reminderSettings:'{}',quickRecordSettings:'[]',createdAt:now,updatedAt:now})
    insert('AuthIdentity',{id:'identity',userId:'u',provider:'wechat-miniprogram',appId:'app',openId:'open',createdAt:now,updatedAt:now})
    insert('RefreshToken',{id:'refresh',userId:'u',tokenHash:'hash',expiresAt:now,createdAt:now})
    insert('SiteSettings',{id:'setting',key:'allowRegistration',value:'false'})
    insert('EmailAccess',{email:'registered@example.invalid',enabled:0,createdAt:now,updatedAt:now})
    insert('Baby',{id:'b',name:'测试宝宝',birthDate:now,gender:'FEMALE',createdBy:'u',createdAt:now,updatedAt:now})
    insert('BabyMember',{id:'member',babyId:'b',userId:'u',role:'OWNER',createdAt:now,updatedAt:now})
    insert('BabyInvite',{id:'invite',babyId:'b',createdBy:'u',code:'code',createdAt:now})
    insert('FeedingRecord',{id:'f',babyId:'b',type:'FORMULA',formulaAmount:90,startTime:now,createdBy:'u',createdAt:now,updatedAt:now})
    insert('HealthRecord',{id:'h',babyId:'b',type:'TOOTH_ERUPTION',recordedAt:now,createdBy:'u',createdAt:now,updatedAt:now})
    insert('ToothEruption',{id:'tooth',healthRecordId:'h',babyId:'b',toothCode:'61'})
    insert('Memo',{id:'memo',babyId:'b',title:'备忘',scheduledAt:now,createdBy:'u',createdAt:now,updatedAt:now})
    insert('ApiKey',{id:'key',userId:'u',name:'测试',prefix:'prefix',keyHash:'hash',createdAt:now})
    insert('WebhookEndpoint',{id:'endpoint',userId:'u',url:'https://example.invalid',secret:'secret',createdAt:now,updatedAt:now})
    insert('WebhookEvent',{id:'event',userId:'u',type:'feeding.created',payload:'{}',summary:'测试',createdAt:now,updatedAt:now})
    insert('WebhookDelivery',{id:'delivery',userId:'u',eventId:'event',endpointId:'endpoint',nextRetryAt:now,createdAt:now,updatedAt:now})
    insert('ReminderRule',{id:'rule',userId:'u',babyId:'b',name:'测试',triggerType:'interval',triggerConfig:'{}',notifyTitle:'测试',createdAt:now,updatedAt:now})
    insert('ReminderExecution',{id:'execution',ruleId:'rule',userId:'u',fireKey:'key',context:'{}',evaluatedAt:now,createdAt:now,updatedAt:now})
    insert('RssSubscription',{id:'rss',userId:'u',babyId:'b',name:'测试',tokenHash:'hash',createdAt:now,updatedAt:now})
    const result = resetApplicationData(db)
    assert.equal(result.preservedUsers,1)
    assert.equal(result.removedRows,14)
    assert.equal(result.after.User,1)
    assert.equal(result.after.AuthIdentity,1)
    assert.equal(result.after.RefreshToken,1)
    assert.equal(db.prepare('SELECT enabled FROM EmailAccess WHERE email=?').get('registered@example.invalid').enabled,0)
    assert.deepEqual(db.prepare('SELECT activeBabyId,reminderSettings,quickRecordSettings FROM User').get(), {activeBabyId:null,reminderSettings:null,quickRecordSettings:null})
    const again = resetApplicationData(db)
    assert.equal(again.removedRows,0)
    assert.deepEqual(applicationDataCounts(db), result.after)
  } finally { db?.close(); rmSync(dir,{recursive:true,force:true}) }
})
