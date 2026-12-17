export const MAIN_ACCOUNT_EMAIL = 'chaoren998@163.com'
export const ACCESS_DENIED_MESSAGE = '该账号暂无使用权限，请联系主账号授权'

export function normalizeAccessEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const email = value.trim().toLowerCase()
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null
}

export function isMainAccount(email: string | null | undefined): boolean {
  return normalizeAccessEmail(email) === MAIN_ACCOUNT_EMAIL
}
