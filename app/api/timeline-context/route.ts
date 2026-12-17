import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { requireBabyAccess } from '@/lib/baby-access'
import { validateId } from '@/lib/validation'
import { noStoreHeaders } from '@/lib/api-helpers'
import { buildUserActionKey, enforceRateLimit } from '@/lib/rate-limit'
import { getRateLimit } from '@/lib/rate-limit-config'

// 只返回计算跨日间隔所需的字段，不加载其他历史内容。
export async function GET(request: NextRequest) {
  const session = await auth(request)
  if (!session?.user) return NextResponse.json({ error: '未授权' }, { status: 401, headers: noStoreHeaders })
  const rate = enforceRateLimit({ key: buildUserActionKey('timeline-context', session.user.id, request), ...getRateLimit('feeding-list') })
  if (!rate.allowed) return NextResponse.json({ error: '请求过于频繁，请稍后再试' }, { status: 429, headers: { ...noStoreHeaders, 'Retry-After': String(rate.retryAfterSeconds) } })
  const babyId = request.nextUrl.searchParams.get('babyId')
  const validation = validateId(babyId, 'babyId')
  if (!validation.valid || !babyId) return NextResponse.json({ error: validation.error || '请选择宝宝' }, { status: 400, headers: noStoreHeaders })
  const access = await requireBabyAccess(session.user.id, babyId)
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status, headers: noStoreHeaders })
  try {
    const [feeding, health] = await Promise.all([
      prisma.feedingRecord.findMany({ where: { babyId }, select: { id: true, type: true, startTime: true } }),
      prisma.healthRecord.findMany({ where: { babyId }, select: { id: true, type: true, recordedAt: true, sleepStartTime: true } }),
    ])
    return NextResponse.json([
      ...feeding.map(r => ({ id: r.id, type: r.type, recordType: 'feeding', time: r.startTime.toISOString() })),
      ...health.map(r => ({ id: r.id, type: r.type, recordType: 'health', time: (r.type === 'SLEEP' ? r.sleepStartTime || r.recordedAt : r.recordedAt).toISOString() })),
    ], { headers: noStoreHeaders })
  } catch {
    return NextResponse.json({ error: '距离上次暂时无法加载' }, { status: 500, headers: noStoreHeaders })
  }
}
