import Database from 'better-sqlite3'
import { applicationDataCounts, resetApplicationData } from '../lib/account-data-reset.mjs'

const url = process.env.DATABASE_URL
if (!url?.startsWith('file:')) throw new Error('必须指定 SQLite 数据库路径')
const db = new Database(url.slice(5), {fileMustExist:true, timeout:10000})
try {
  if (process.argv.includes('--apply')) console.log(JSON.stringify(resetApplicationData(db)))
  else console.log(JSON.stringify({mode:'preview',counts:applicationDataCounts(db)}))
} finally { db.close() }
