import { NextResponse } from 'next/server'
import { unstable_noStore as noStore } from 'next/cache'

export const dynamic = 'force-dynamic'

const publicCacheHeaders = {
  'Cache-Control': 'no-store, no-cache, must-revalidate',
}

// GET /api/site/registration-status - 查询是否允许注册（公开接口）
export async function GET() {
  noStore()

  return NextResponse.json(
    { allowRegistration:true, emailWhitelistRequired:true },
    { headers: publicCacheHeaders }
  )
}
