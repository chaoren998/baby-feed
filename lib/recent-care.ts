export interface RecentCare {
    breast?: string;
    formula?: string;
    wake?: string;
    diaper?: string;
}
export function latestCareTimes(feeding: readonly {
    type: string;
    startTime: string;
}[], health: readonly {
    type: string;
    recordedAt: string;
    sleepEndTime?: string | null;
}[], now = Date.now()): RecentCare {
    const newest = (values: (string | null | undefined)[]) => values.filter((value): value is string => !!value && Number.isFinite(Date.parse(value)) && Date.parse(value) <= now).sort((a, b) => Date.parse(b) - Date.parse(a))[0];
    return {
        breast: newest(feeding.filter(record => record.type === 'BREAST_MILK' || record.type === 'BREAST_MILK_BOTTLE').map(record => record.startTime)),
        formula: newest(feeding.filter(record => record.type === 'FORMULA').map(record => record.startTime)),
        wake: newest(health.filter(record => record.type === 'SLEEP').map(record => record.sleepEndTime)),
        diaper: newest(health.filter(record => record.type === 'DIAPER').map(record => record.recordedAt)),
    };
}
