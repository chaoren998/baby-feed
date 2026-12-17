import LoginClient from './LoginClient'

export const dynamic = 'force-dynamic'

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ callbackUrl?: string | string[] }> }) {

  const { callbackUrl } = await searchParams
  return <LoginClient allowRegistration callbackUrl={typeof callbackUrl === 'string' ? callbackUrl : undefined} />
}
