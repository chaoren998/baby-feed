import type { ActiveRecordTimer } from './record-types';
import { MAX_NURSING_SECONDS, nursingMinutes } from '../../lib/nursing-records.ts';
export type BreastClock = Extract<ActiveRecordTimer, {
    kind: 'breast';
}>;
export type Side = BreastClock['side'];
export const MAX_SECONDS = MAX_NURSING_SECONDS;
export const opposite = (side: Side): Side => side === 'left' ? 'right' : 'left';
export const sideText = (side: Side) => side === 'left' ? '左侧' : '右侧';
export const originOf = (t: BreastClock) => t.origin ?? t.startedAt - 1000 * (t.leftSeconds + t.rightSeconds);
export function timeLabel(seconds: number) {
    const s = Math.min(MAX_SECONDS, Math.max(0, Math.floor(seconds)));
    const pad = (n: number) => String(n).padStart(2, '0');
    return pad(Math.floor(s / 60)) + ':' + pad(s % 60);
}
export function measure(t: BreastClock, now: number) {
    const active = t.pausedAt != null ? 0 : Math.max(0, now - t.startedAt);
    const left = Math.floor((Math.round(t.leftSeconds * 1000) + (t.side === 'left' ? active : 0)) / 1000);
    const right = Math.floor((Math.round(t.rightSeconds * 1000) + (t.side === 'right' ? active : 0)) / 1000);
    return { left, right, total: left + right };
}
function checkpoint(t: BreastClock, now: number): BreastClock {
    const ms = t.pausedAt != null ? 0 : Math.max(0, now - t.startedAt);
    return {
        ...t, origin: originOf(t), startedAt: now,
        leftSeconds: (Math.round(t.leftSeconds * 1000) + (t.side === 'left' ? ms : 0)) / 1000,
        rightSeconds: (Math.round(t.rightSeconds * 1000) + (t.side === 'right' ? ms : 0)) / 1000,
        lastFed: ms > 0 ? t.side : t.lastFed,
    };
}
export function togglePause(t: BreastClock, now: number): BreastClock {
    if (t.pausedAt == null)
        return { ...checkpoint(t, now), pausedAt: now, lastPausedSide: t.side };
    return { ...t, pausedAt: undefined, pausedMs: (t.pausedMs ?? 0) + Math.max(0, now - t.pausedAt), startedAt: now };
}
export function switchSide(t: BreastClock, now: number): BreastClock {
    const current = t.pausedAt != null ? togglePause(t, now) : checkpoint(t, now);
    return { ...current, side: opposite(current.side) };
}
// 同侧切换暂停状态，异侧从同一时刻接续；计时数据始终只有一份。
export function touchSide(t: BreastClock | null, side: Side, babyId: string, now: number, start?: number): BreastClock {
    if (t)
        return t.side === side ? togglePause(t, now) : switchSide(t, now);
    const origin = Math.min(start ?? now, now);
    return { kind: 'breast', babyId, side, firstSide: side, origin, startedAt: origin, leftSeconds: 0, rightSeconds: 0 };
}
export function adjustOrigin(t: BreastClock, ms: number, now: number): BreastClock | null {
    const curr = checkpoint(t, now);
    const field = (t.firstSide ?? t.side) === 'right' ? 'rightSeconds' : 'leftSeconds';
    const delta = (Math.floor(originOf(t) / 60000) - Math.floor(ms / 60000)) * 60;
    if (delta === 0)
        return t;
    if (ms > (t.pausedAt ?? now) || curr[field] + delta < 0)
        return null;
    return { ...curr, origin: originOf(t) - delta * 1000, [field]: curr[field] + delta };
}
export function setSideSeconds(t: BreastClock, side: Side, seconds: number, now: number): BreastClock {
    if (!Number.isInteger(seconds) || seconds < 0 || seconds > MAX_SECONDS)
        return t;
    const curr = checkpoint(t, now);
    if (side === 'left')
        curr.leftSeconds = seconds;
    else
        curr.rightSeconds = seconds;
    const earliest = now - Math.round((curr.leftSeconds + curr.rightSeconds) * 1000);
    curr.origin = Math.min(originOf(t), earliest);
    return curr;
}
export const toMinutes = nursingMinutes;
