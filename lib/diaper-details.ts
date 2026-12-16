export const STOOL_COLORS = ['黄色', '黄绿色', '墨绿色', '绿褐色', '淡黄色', '暗褐色', '黑色', '绿色', '灰白色', '暗红色', '红色'];
export const STOOL_SHAPES = ['糊状', '干稠', '膏状', '奶瓣', '稀水样', '泡沫状', '泥土状', '颗粒状', '柏油状', '果酱状', '豆腐渣', '蛋花汤', '鼻涕样粘液', '粘稠沥青', '粉状'];
export const STOOL_AMOUNTS = ['量少', '适中', '量大'];
export const DIAPER_RASH = ['红屁股：没有', '红屁股：有'];
const stool = [...STOOL_COLORS, ...STOOL_SHAPES, ...STOOL_AMOUNTS];
export function withStoolDefaults(status: string) {
    const parts = status.split(' · ').filter(Boolean);
    for (const [options, value] of [[STOOL_COLORS, '黄色'], [STOOL_SHAPES, '糊状'], [STOOL_AMOUNTS, '适中']] as const) {
        if (!options.some(option => parts.includes(option)))
            parts.push(value);
    }
    return parts.join(' · ');
}
export function diaperText(status: string, pee: boolean) {
    return status.split(' · ').filter(part => part && (!pee || !stool.includes(part))).join(' · ');
}
export interface DiaperDetails {
    diaperStatus?: string | null;
    diaperType?: string | null;
    stoolColor?: string | null;
    stoolShapes?: string[] | string | null;
    stoolAmount?: string | null;
    diaperRash?: boolean | null;
}
export function parseStoolShapes(value: unknown): string[] {
    if (Array.isArray(value))
        return value.filter((item): item is string => typeof item === 'string');
    if (typeof value === 'string') {
        try {
            const parsed: unknown = JSON.parse(value);
            return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
        }
        catch {
            return [];
        }
    }
    return [];
}
export function diaperDetails(record: DiaperDetails) {
    const parts = (record.diaperStatus ?? '').split(' · ').filter(Boolean);
    const explicitShapes = parseStoolShapes(record.stoolShapes);
    return {
        stoolColor: record.stoolColor ?? parts.find(part => STOOL_COLORS.includes(part)) ?? null,
        stoolShapes: record.stoolShapes != null ? explicitShapes : parts.filter(part => STOOL_SHAPES.includes(part)),
        stoolAmount: record.stoolAmount ?? parts.find(part => STOOL_AMOUNTS.includes(part)) ?? null,
        diaperRash: record.diaperRash ?? (parts.includes(DIAPER_RASH[1]) ? true : parts.includes(DIAPER_RASH[0]) ? false : null),
    };
}
export function diaperStatusText(record: DiaperDetails) {
    const values = diaperDetails(record);
    const original = (record.diaperStatus ?? '').split(' · ').filter(Boolean);
    const extra = original.filter(part => !stool.includes(part) && !DIAPER_RASH.includes(part));
    const hasStool = record.diaperType !== 'PEE';
    return [
        ...(hasStool ? [values.stoolColor, ...values.stoolShapes, values.stoolAmount] : []),
        values.diaperRash === true ? DIAPER_RASH[1] : values.diaperRash === false ? DIAPER_RASH[0] : null,
        ...extra,
    ].filter(Boolean).join(' · ');
}
export function diaperInputError(body: Record<string, unknown>) {
    for (const [field, options] of [['stoolColor', STOOL_COLORS], ['stoolAmount', STOOL_AMOUNTS]] as const) {
        if (body[field] != null && (typeof body[field] !== 'string' || !options.includes(body[field] as string)))
            return field === 'stoolColor' ? '请选择有效的臭臭颜色' : '请选择有效的臭臭量级';
    }
    if (body.stoolShapes != null && (!Array.isArray(body.stoolShapes) || body.stoolShapes.some(value => typeof value !== 'string' || !STOOL_SHAPES.includes(value)) || new Set(body.stoolShapes).size !== body.stoolShapes.length))
        return '请选择有效的臭臭形状';
    if (body.diaperRash != null && typeof body.diaperRash !== 'boolean')
        return '红屁股应为有、没有或未观察';
    return '';
}
export function normalizeDiaperInput(body: Record<string, unknown>, previous?: DiaperDetails) {
    const changedStatus = body.diaperStatus !== undefined;
    const legacy = diaperDetails({ diaperStatus: changedStatus ? body.diaperStatus as string | null : previous?.diaperStatus });
    const existing = previous ? diaperDetails(previous) : legacy;
    const fallback = changedStatus ? legacy : existing;
    const values = {
        stoolColor: body.stoolColor === undefined ? fallback.stoolColor : body.stoolColor as string | null,
        stoolShapes: body.stoolShapes === undefined ? fallback.stoolShapes : parseStoolShapes(body.stoolShapes),
        stoolAmount: body.stoolAmount === undefined ? fallback.stoolAmount : body.stoolAmount as string | null,
        diaperRash: body.diaperRash === undefined ? fallback.diaperRash : body.diaperRash as boolean | null,
    };
    const type = body.diaperType === undefined ? previous?.diaperType : body.diaperType as string | null;
    if (type === 'PEE') {
        values.stoolColor = null;
        values.stoolShapes = [];
        values.stoolAmount = null;
    }
    const original = (changedStatus ? body.diaperStatus as string | null : previous?.diaperStatus) ?? '';
    const extra = original.split(' · ').filter(part => part && !stool.includes(part) && !DIAPER_RASH.includes(part)).join(' · ');
    const diaperStatus = diaperStatusText({ ...values, diaperType: type, diaperStatus: extra }) || null;
    return { ...values, stoolShapes: values.stoolShapes.length ? JSON.stringify(values.stoolShapes) : null, diaperStatus };
}
