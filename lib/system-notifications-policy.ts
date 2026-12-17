export interface SystemNotificationEnvironment {
  userAgent: string
  platform?: string
  maxTouchPoints?: number
  standalone: boolean
  secure: boolean
  pushSupported: boolean
  notificationSupported: boolean
  serviceWorkerSupported: boolean
}

export function isIOSDevice(userAgent: string, platform = '', maxTouchPoints = 0): boolean {
  return /iPad|iPhone|iPod/i.test(userAgent) || (platform === 'MacIntel' && maxTouchPoints > 1)
}

export function systemNotificationReadiness(environment: SystemNotificationEnvironment): 'hidden' | 'https' | 'install' | 'unsupported' | 'ready' {
  if (!isIOSDevice(environment.userAgent, environment.platform, environment.maxTouchPoints)) return 'hidden'
  if (!environment.secure) return 'https'
  if (!environment.standalone) return 'install'
  if (!environment.pushSupported || !environment.notificationSupported || !environment.serviceWorkerSupported) return 'unsupported'
  return 'ready'
}

export interface IOSPushSubscription {
  endpoint: string
  keys: { p256dh: string; auth: string }
}

export function parseIOSPushSubscription(value: unknown): IOSPushSubscription | null {
  if (!value || typeof value !== 'object') return null
  const input = value as Record<string, unknown>
  if (typeof input.endpoint !== 'string' || input.endpoint.length > 2048) return null
  try {
    const url = new URL(input.endpoint)
    if (url.protocol !== 'https:' || url.hostname !== 'web.push.apple.com' || url.port || url.username || url.password || url.hash || url.pathname === '/') return null
  } catch { return null }
  if (!input.keys || typeof input.keys !== 'object') return null
  const keys = input.keys as Record<string, unknown>
  // The uncompressed P-256 public key is 65 bytes; the authentication secret is 16 bytes.
  if (typeof keys.p256dh !== 'string' || !/^[A-Za-z0-9_-]{87}=?$/.test(keys.p256dh)) return null
  if (typeof keys.auth !== 'string' || !/^[A-Za-z0-9_-]{22}(==)?$/.test(keys.auth)) return null
  return { endpoint: input.endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } }
}
