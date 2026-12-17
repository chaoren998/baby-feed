import { NextResponse } from 'next/server'
import { noStoreHeaders } from '@/lib/api-helpers'

// 微信新用户先注册已获授权的邮箱账号，再通过已有账号绑定微信。
export async function POST() {
  return NextResponse.json({error:'请先使用已获授权的邮箱注册账号，再绑定微信'}, {status:403,headers:noStoreHeaders})
}
