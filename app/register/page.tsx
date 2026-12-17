export const dynamic = 'force-dynamic'

import { Suspense } from 'react'
import RegisterClient from '@/app/register/RegisterClient'

export default async function RegisterPage() {

  return (
    <Suspense fallback={
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-4 border-brand-100 border-t-brand-500"></div>
      </div>
    }>
      <RegisterClient allowRegistration />
    </Suspense>
  )
}
