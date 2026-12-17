import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import Database from 'better-sqlite3'
import { isMainAccount, normalizeAccessEmail } from '../lib/account-access-policy.ts'

test('authorization email matching is normalized and only the exact main address can manage accounts',()=>{
  assert.equal(normalizeAccessEmail(' CHAOREN998@163.COM '),'chaoren998@163.com')
  assert.equal(isMainAccount(' CHAOREN998@163.COM '),true)
  for(const email of ['other@163.com','chaoren998@163.com.attacker.invalid','chaoren998+other@163.com',null])assert.equal(isMainAccount(email),false)
  for(const value of ['',null,'invalid','x @example.com','x@example.com\nother@example.com'])assert.equal(normalizeAccessEmail(value),null)
})

test('email access migration grants existing accounts and the main account once',()=>{
  const dir=mkdtempSync(join(tmpdir(),'baby-access-migration-')),path=join(dir,'test.db')
  const db=new Database(path)
  try {
    db.exec('CREATE TABLE User(id TEXT PRIMARY KEY,email TEXT,name TEXT,password TEXT,role TEXT,passwordVersion INTEGER,createdAt DATETIME,updatedAt DATETIME)')
    db.prepare('INSERT INTO User VALUES (?,?,?,?,?,?,?,?)').run('user',' EXISTING@EXAMPLE.COM ','Name','hash','USER',0,'2026-12-16','2026-12-16')
    db.exec(readFileSync(new URL('../prisma/migrations/20261217090000_email_access/migration.sql',import.meta.url),'utf8'))
    assert.equal(db.prepare('SELECT accessEnabled FROM User').get().accessEnabled,1)
    assert.equal(db.prepare('SELECT enabled FROM EmailAccess WHERE email=?').get('existing@example.com').enabled,1)
    assert.equal(db.prepare('SELECT enabled FROM EmailAccess WHERE email=?').get('chaoren998@163.com').enabled,1)
    const full=join(dir,'full.db')
    for(let i=0;i<2;i++)execFileSync(process.execPath,['scripts/migrate.mjs'],{env:{...process.env,DATABASE_URL:'file:'+full},stdio:'pipe'})
    const migrated=new Database(full)
    assert.equal(migrated.prepare('SELECT count(*) AS n FROM EmailAccess').get().n,1)
    migrated.close()
  }finally{db.close();rmSync(dir,{recursive:true,force:true})}
})

test('main settings entry and server route authorization use the same identity rule',()=>{
  const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8')
  assert.match(read('app/settings/page.tsx'),/canManageAccounts=\{isMainAccount\(session.user.email\)\}/)
  assert.match(read('components/Settings.tsx'),/canManageAccounts &&[\s\S]*\/settings\/accounts/)
  assert.match(read('app/settings/accounts/page.tsx'),/if\(!isMainAccount\(session.user.email\)\)redirect\('\/settings'\)/)
  assert.match(read('app/api/account-access/route.ts'),/!isMainAccount\(session.user.email\)/)
  assert.match(read('app/api/auth/register/route.ts'),/tx.emailAccess.updateMany/)
  assert.match(read('lib/auth.ts'),/!userEntry.accessEnabled/)
  assert.match(read('lib/api-key.ts'),/!apiKey.user.accessEnabled/)
})
