export const MAX_NURSING_SECONDS = 99 * 60 + 59;
export type BreastSide = 'left' | 'right';
export interface NursingRecordValues {
    leftBreastDuration?: number | null;
    rightBreastDuration?: number | null;
    leftBreastSeconds?: number | null;
    rightBreastSeconds?: number | null;
    lastBreastSide?: string | null;
}
export function nursingSeconds(record: NursingRecordValues) {
    const left = record.leftBreastSeconds ?? (record.leftBreastDuration ?? 0) * 60;
    const right = record.rightBreastSeconds ?? (record.rightBreastDuration ?? 0) * 60;
    return { left, right, total: left + right };
}
export function nursingMinutes(left: number, right: number) {
    const sum = left + right;
    const total = sum > 0 ? Math.min(99, Math.max(1, Math.round(sum / 60))) : 0;
    const l = sum > 0 ? Math.round(total * left / sum) : 0;
    return { left: l, right: total - l, total };
}
export function nursingInputError(body: Record<string, unknown>) {
    for (const field of ['leftBreastSeconds', 'rightBreastSeconds']) {
        const value = body[field];
        if (value != null && (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > MAX_NURSING_SECONDS))
            return '亲喂时长应为 0 至 99 分 59 秒';
    }
    if (body.lastBreastSide != null && body.lastBreastSide !== 'left' && body.lastBreastSide !== 'right')
        return '亲喂侧别应为左侧或右侧';
    if (body.type === 'BREAST_MILK' && (body.leftBreastSeconds != null || body.rightBreastSeconds != null)) {
        const left = typeof body.leftBreastSeconds === 'number' ? body.leftBreastSeconds : Number(body.leftBreastDuration ?? 0) * 60;
        const right = typeof body.rightBreastSeconds === 'number' ? body.rightBreastSeconds : Number(body.rightBreastDuration ?? 0) * 60;
        if (left + right <= 0)
            return '请至少记录一侧亲喂时长';
        if (left + right > MAX_NURSING_SECONDS)
            return '两侧亲喂合计最多 99 分 59 秒';
        if (typeof body.startTime === 'string' && Number.isFinite(Date.parse(body.startTime)) && Date.parse(body.startTime) + (left + right) * 1000 > Date.now() + 1000)
            return '亲喂结束时间不能晚于现在';
    }
    return '';
}
export function normalizeNursingInput(body: Record<string, unknown>, previous?: NursingRecordValues) {
    const seconds = (field: 'left' | 'right') => {
        const secondsKey = `${field}BreastSeconds` as 'leftBreastSeconds' | 'rightBreastSeconds';
        const minutesKey = `${field}BreastDuration` as 'leftBreastDuration' | 'rightBreastDuration';
        if (body[secondsKey] !== undefined)
            return body[secondsKey] as number | null;
        if (body[minutesKey] !== undefined)
            return null;
        return previous?.[secondsKey] ?? null;
    };
    const leftSeconds = seconds('left'), rightSeconds = seconds('right');
    let leftMinutes = body.leftBreastDuration === undefined ? previous?.leftBreastDuration ?? null : body.leftBreastDuration as number | null;
    let rightMinutes = body.rightBreastDuration === undefined ? previous?.rightBreastDuration ?? null : body.rightBreastDuration as number | null;
    if (leftSeconds != null || rightSeconds != null) {
        const minutes = nursingMinutes(leftSeconds ?? (leftMinutes ?? 0) * 60, rightSeconds ?? (rightMinutes ?? 0) * 60);
        leftMinutes = minutes.left;
        rightMinutes = minutes.right;
    }
    const lastSide = body.lastBreastSide === undefined ? previous?.lastBreastSide ?? null : body.lastBreastSide as string | null;
    const effectiveLeft = leftSeconds ?? (leftMinutes ?? 0) * 60;
    const effectiveRight = rightSeconds ?? (rightMinutes ?? 0) * 60;
    const knownSide = effectiveLeft > 0 && effectiveRight === 0 ? 'left' : effectiveRight > 0 && effectiveLeft === 0 ? 'right' : lastSide;
    return { leftBreastDuration: leftMinutes, rightBreastDuration: rightMinutes, leftBreastSeconds: leftSeconds, rightBreastSeconds: rightSeconds, lastBreastSide: knownSide };
}
export function nursingEndTime(startTime: string, record: NursingRecordValues) {
    return new Date(Date.parse(startTime) + nursingSeconds(record).total * 1000).toISOString();
}
export function lastNursingSide(record: NursingRecordValues): BreastSide | null {
    if (record.lastBreastSide === 'left' || record.lastBreastSide === 'right')
        return record.lastBreastSide;
    const { left, right } = nursingSeconds(record);
    return left > 0 && right === 0 ? 'left' : right > 0 && left === 0 ? 'right' : null;
}
export function formatNursingSide(side: string, seconds: number | null | undefined, minutes: number | null | undefined, compact = false) {
    if (seconds != null) {
        const m = Math.floor(seconds / 60), s = seconds % 60;
        if (compact) return `${side}${s ? `${m ? `${m}分` : ''}${s}秒` : `${m}分`}`;
        return `${side}${s ? `${m}分${s}秒` : `${m}分钟`}`;
    }
    return `${side}${minutes == null ? '未记录' : `${minutes}${compact ? '分' : '分钟'}`}`;
}

export function nursingSecondsForEdit(record: NursingRecordValues, leftMinutes: string, rightMinutes: string) {
    const side = (seconds: number | null | undefined, previousMinutes: number | null | undefined, value: string) => {
        const previous = seconds != null ? Math.round(seconds / 60) : previousMinutes ?? 0;
        return Number(value || 0) !== previous ? Number(value || 0) * 60 : seconds;
    };
    return {
        leftBreastSeconds: side(record.leftBreastSeconds, record.leftBreastDuration, leftMinutes),
        rightBreastSeconds: side(record.rightBreastSeconds, record.rightBreastDuration, rightMinutes),
    };
}

export function nursingEditError(record: NursingRecordValues, leftMinutes: string, rightMinutes: string) {
    if (![leftMinutes, rightMinutes].every(value => value.trim() === '' || /^\d+$/.test(value.trim()))) return '请填写有效的亲喂分钟数';
    const seconds = nursingSecondsForEdit(record, leftMinutes, rightMinutes);
    const effective = nursingSeconds({...seconds, leftBreastDuration: Number(leftMinutes || 0), rightBreastDuration: Number(rightMinutes || 0)});
    if (effective.total <= 0) return '请至少填写一侧亲喂时长';
    if (effective.total > MAX_NURSING_SECONDS) return '两侧亲喂合计最多 99 分 59 秒';
    return '';
}
