import assert from 'node:assert/strict'

const preservedTables = new Set(['User', 'AuthIdentity', 'RefreshToken', 'EmailAccess', 'SiteSettings', '_prisma_migrations'])

export function applicationDataCounts(db) {
  return Object.fromEntries(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()
    .map(({name}) => [name, db.prepare(`SELECT count(*) AS n FROM "${name.replaceAll('"', '""')}"`).get().n]))
}

/** 保留账号与登录资料，在同一事务中清空业务数据和记录偏好。 */
export function resetApplicationData(db) {
  db.pragma('foreign_keys = ON')
  const before = applicationDataCounts(db)
  const users = db.prepare('SELECT id,email,name,password,role,passwordVersion,createdAt,updatedAt FROM User ORDER BY id').all()
  const identities = db.prepare('SELECT * FROM AuthIdentity ORDER BY id').all()
  const tokens = db.prepare('SELECT * FROM RefreshToken ORDER BY id').all()
  const settings = db.prepare('SELECT * FROM SiteSettings ORDER BY id').all()
  const emailAccess = db.prepare('SELECT * FROM EmailAccess ORDER BY email').all()
  const migrationCount = before._prisma_migrations
  const tables = Object.keys(before).filter(table => !preservedTables.has(table))
  const parents = new Map(tables.map(table => [table, db.prepare(`PRAGMA foreign_key_list("${table}")`).all().map(row => row.table)]))
  const ordered = []
  const remaining = new Set(tables)
  while (remaining.size) {
    const leaves = [...remaining].filter(table => ![...remaining].some(other => other !== table && parents.get(other).includes(table)))
    assert.ok(leaves.length, '业务数据表存在循环关系，停止清理')
    for (const table of leaves) { ordered.push(table); remaining.delete(table) }
  }
  return db.transaction(() => {
    db.prepare('UPDATE User SET activeBabyId=NULL,reminderSettings=NULL,quickRecordSettings=NULL').run()
    for (const table of ordered) db.prepare(`DELETE FROM "${table.replaceAll('"', '""')}"`).run()
    const after = applicationDataCounts(db)
    for (const table of tables) assert.equal(after[table], 0, `${table} 必须为空`)
    assert.deepEqual(db.prepare('SELECT id,email,name,password,role,passwordVersion,createdAt,updatedAt FROM User ORDER BY id').all(), users, '账号资料必须保持一致')
    assert.deepEqual(db.prepare('SELECT * FROM AuthIdentity ORDER BY id').all(), identities, '绑定身份必须保持一致')
    assert.deepEqual(db.prepare('SELECT * FROM RefreshToken ORDER BY id').all(), tokens, '已有登录凭据必须保持一致')
    assert.deepEqual(db.prepare('SELECT * FROM SiteSettings ORDER BY id').all(), settings, '注册设置必须保持一致')
    assert.deepEqual(db.prepare('SELECT * FROM EmailAccess ORDER BY email').all(), emailAccess, '账号使用权限必须保持一致')
    assert.equal(after._prisma_migrations, migrationCount)
    assert.equal(db.pragma('foreign_key_check').length, 0)
    assert.equal(db.pragma('integrity_check', {simple:true}), 'ok')
    return {before, after, preservedUsers:users.length, removedRows:tables.reduce((sum, table) => sum + before[table], 0)}
  })()
}
