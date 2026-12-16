import type { ActiveRecordTimer } from '../components/record-composer/record-types.tsx'

export type ActiveRecordTimers = {
  [Kind in ActiveRecordTimer['kind']]?: Extract<ActiveRecordTimer, { kind: Kind }>
}

function parseTimer(value: unknown): ActiveRecordTimer | null {
  if (!value || typeof value !== 'object') return null
  const timer = value as Record<string, unknown>
  if ((timer.kind !== 'breast' && timer.kind !== 'sleep') || typeof timer.babyId !== 'string'
    || !timer.babyId || typeof timer.startedAt !== 'number' || !Number.isFinite(timer.startedAt)) return null
  if (timer.kind === 'breast') {
    if (timer.side !== 'left' && timer.side !== 'right') return null
    for (const field of ['leftSeconds', 'rightSeconds']) {
      if (typeof timer[field] !== 'number' || !Number.isFinite(timer[field]) || timer[field] < 0) return null
    }
    for (const field of ['origin', 'pausedAt', 'pausedMs']) {
      if (timer[field] != null && (typeof timer[field] !== 'number' || !Number.isFinite(timer[field]))) return null
    }
    for (const field of ['lastPausedSide', 'lastFed', 'firstSide']) {
      if (timer[field] != null && timer[field] !== 'left' && timer[field] !== 'right') return null
    }
  } else if (timer.recordId !== undefined && typeof timer.recordId !== 'string') return null
  return timer as unknown as ActiveRecordTimer
}

/** 同时恢复两类计时，并兼容之前保存的单项计时。 */
export function parseStoredActiveTimers(value: string): ActiveRecordTimers {
  try {
    const parsed: unknown = JSON.parse(value)
    const legacy = parseTimer(parsed)
    if (legacy) return { [legacy.kind]: legacy }
    if (!parsed || typeof parsed !== 'object') return {}
    const slots = parsed as Record<string, unknown>
    const breast = parseTimer(slots.breast)
    const sleep = parseTimer(slots.sleep)
    return {
      ...(breast?.kind === 'breast' ? { breast } : {}),
      ...(sleep?.kind === 'sleep' ? { sleep } : {}),
    }
  } catch { return {} }
}

/** 更新或清除指定活动时，保留另一项活动。 */
export function replaceActiveTimer<Kind extends ActiveRecordTimer['kind']>(
  timers: ActiveRecordTimers,
  kind: Kind,
  timer: ActiveRecordTimers[Kind] | null,
): ActiveRecordTimers {
  if (timers[kind] === (timer ?? undefined)) return timers
  const next = { ...timers }
  if (timer) next[kind] = timer
  else delete next[kind]
  return next
}
