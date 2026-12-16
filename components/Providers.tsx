'use client'

import type { Session } from 'next-auth'
import { usePathname } from 'next/navigation'
import { SessionProvider } from 'next-auth/react'
import Navbar from './Navbar'
import { CopyToastProvider } from './CopyToast'
import { RecordComposerProvider } from './RecordComposerProvider'

export function Providers({
  children,
  session,
}: {
  children: React.ReactNode
  session: Session | null
}) {
  const fullPage = usePathname() === '/nursing'
  return (
    <SessionProvider session={session}>
      <CopyToastProvider>
        <RecordComposerProvider>
          {!fullPage && <Navbar />}
          <main className={fullPage ? 'bg-surface-muted' : 'min-h-screen bg-surface-muted pt-safe pb-safe-tabbar md:pb-0'}>
            {children}
          </main>
        </RecordComposerProvider>
      </CopyToastProvider>
    </SessionProvider>
  )
}
