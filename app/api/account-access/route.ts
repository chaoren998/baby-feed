import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { noStoreHeaders } from '@/lib/api-helpers'
import { safeParseBody, validateSameOrigin } from '@/lib/validation'
import { buildUserActionKey, enforceRateLimit } from '@/lib/rate-limit'
import { isMainAccount, normalizeAccessEmail } from '@/lib/account-access-policy'

async function authorize(request: NextRequest, writing = false) {
  const session = await auth(request)
  if (!session?.user?.id) return { response: NextResponse.json({error:'未登录'}, {status:401,headers:noStoreHeaders}) }
  if (!isMainAccount(session.user.email)) return { response: NextResponse.json({error:'仅主账号可以管理使用权限'}, {status:403,headers:noStoreHeaders}) }
  if (writing) {
    const check = validateSameOrigin(request)
    if (!check.valid) return { response: NextResponse.json({error:check.error}, {status:403,headers:noStoreHeaders}) }
  }
  const rate = enforceRateLimit({key:buildUserActionKey('account-access-'+(writing?'write':'read'),session.user.id,request),limit:60,windowMs:60000})
  if (!rate.allowed) return { response: NextResponse.json({error:'操作过于频繁，请稍后再试'}, {status:429,headers:{...noStoreHeaders,'Retry-After':String(rate.retryAfterSeconds)}}) }
  return {session}
}

export async function GET(request: NextRequest) {
  const access = await authorize(request)
  if (access.response) return access.response
  try {
    const [entries, users] = await Promise.all([
      prisma.emailAccess.findMany({orderBy:{createdAt:'asc'}}),
      prisma.user.findMany({select:{email:true,name:true,accessEnabled:true,createdAt:true}}),
    ])
    return NextResponse.json(entries.map(entry => {
      const user = users.find(user => normalizeAccessEmail(user.email) === entry.email)
      return {...entry,name:user?.name || '',registered:Boolean(user),enabled:user ? user.accessEnabled && entry.enabled : entry.enabled,main:isMainAccount(entry.email)}
    }).sort((a,b)=>Number(b.main)-Number(a.main)), {headers:noStoreHeaders})
  } catch { return NextResponse.json({error:'账号列表加载失败'}, {status:500,headers:noStoreHeaders}) }
}

export async function POST(request: NextRequest) {
  const access = await authorize(request,true)
  if (access.response) return access.response
  const {data,error} = await safeParseBody(request)
  if (!data) return NextResponse.json({error}, {status:400,headers:noStoreHeaders})
  const email = normalizeAccessEmail(data.email)
  if (!email) return NextResponse.json({error:'请输入有效的邮箱地址'}, {status:400,headers:noStoreHeaders})
  try {
    const entry = await prisma.emailAccess.create({data:{email,enabled:true}})
    return NextResponse.json(entry, {status:201,headers:noStoreHeaders})
  } catch (error) {
    if (error && typeof error==='object' && 'code' in error && error.code==='P2002') return NextResponse.json({error:'该邮箱已在列表中，请直接修改使用权限'}, {status:409,headers:noStoreHeaders})
    return NextResponse.json({error:'添加邮箱失败'}, {status:500,headers:noStoreHeaders})
  }
}

export async function PUT(request: NextRequest) {
  const access = await authorize(request,true)
  if (access.response) return access.response
  const {data,error} = await safeParseBody(request)
  if (!data) return NextResponse.json({error}, {status:400,headers:noStoreHeaders})
  const email = normalizeAccessEmail(data.email)
  if (!email || typeof data.enabled!=='boolean') return NextResponse.json({error:'邮箱或权限状态无效'}, {status:400,headers:noStoreHeaders})
  if (isMainAccount(email) && !data.enabled) return NextResponse.json({error:'主账号始终拥有使用和管理权限'}, {status:400,headers:noStoreHeaders})
  try {
    const enabled = data.enabled
    const result = await prisma.$transaction(async tx => {
      const entry = await tx.emailAccess.findUnique({where:{email}})
      if (!entry) throw new Error('ENTRY_NOT_FOUND')
      const updated = await tx.emailAccess.update({where:{email},data:{enabled}})
      const users = await tx.user.findMany({select:{id:true,email:true,accessEnabled:true}})
      for (const user of users.filter(user => normalizeAccessEmail(user.email)===email && user.accessEnabled!==enabled)) {
        await tx.user.update({where:{id:user.id},data:{accessEnabled:enabled,...(!enabled?{passwordVersion:{increment:1}}:{})}})
        if (!enabled) {
          await tx.refreshToken.updateMany({
            where: { userId: user.id, revokedAt: null },
            data: { revokedAt: new Date() },
          })
        }
      }
      return updated
    })
    return NextResponse.json(result, {headers:noStoreHeaders})
  } catch (error) { return NextResponse.json({error:error instanceof Error && error.message==='ENTRY_NOT_FOUND'?'该邮箱不在授权列表':'权限修改失败'}, {status:error instanceof Error && error.message==='ENTRY_NOT_FOUND'?404:500,headers:noStoreHeaders}) }
}
