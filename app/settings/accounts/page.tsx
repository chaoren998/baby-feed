import { APP_NAME } from '@/lib/app-brand'
import { redirect } from 'next/navigation'
import { getServerSession } from '@/lib/server-auth'
import { isMainAccount } from '@/lib/account-access-policy'
import AccountAccessManager from '@/components/AccountAccessManager'

export const metadata = {title:`账号管理 · ${APP_NAME}`}
export default async function AccountsPage() {
  const session=await getServerSession()
  if(!session?.user)redirect('/login')
  if(!isMainAccount(session.user.email))redirect('/settings')
  return <AccountAccessManager/>
}
