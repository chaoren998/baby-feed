'use client';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, Clock3 } from 'lucide-react';
import { getBeijingNow, getBeijingToday, toBeijingDatetimeLocal, toBeijingISO } from '@/lib/time';
export function moveTime(value: string, deltaMinutes: number) { return toBeijingDatetimeLocal(new Date(Date.parse(toBeijingISO(value)) + deltaMinutes * 60000).toISOString()); }
export function spanMinutes(from: string, to: string) { return from && to ? Math.round((Date.parse(toBeijingISO(to)) - Date.parse(toBeijingISO(from))) / 60000) : 0; }
export const localOf = (ms: number) => toBeijingDatetimeLocal(new Date(ms).toISOString());
const pad = (n: number) => String(n).padStart(2, '0');
const seq = (n: number) => Array.from({ length: n }, (_, i) => pad(i));
const hours = seq(24), minutes = seq(60);
export function dayText(date: string, full = false) {
    const today = getBeijingToday(), gap = (Date.parse(today) - Date.parse(date)) / 86400000;
    const relative = ['今天', '昨天', '前天'][gap] || (gap === -1 ? '明天' : '');
    const md = (date.slice(0, 4) === today.slice(0, 4) ? '' : date.slice(2, 4) + '年') + Number(date.slice(5, 7)) + '月' + Number(date.slice(8)) + '日';
    return relative ? (full ? md + ' ' + relative : relative) : md;
}
export function Wheel({ label, items, selected, pick }: {
    label: string;
    items: string[];
    selected: number;
    pick: (v: number) => void;
}) {
    const ref = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => { const el = ref.current!; if (Math.round(el.scrollTop / 44) !== selected)
        el.scrollTop = selected * 44; }, [selected, items]);
    const go = (index: number) => { const n = Math.max(0, Math.min(index, items.length - 1)); ref.current!.scrollTop = n * 44; pick(n); };
    return <div role="listbox" tabIndex={0} aria-label={label} ref={ref} className="relative h-[220px] snap-y snap-mandatory overflow-y-auto overscroll-contain py-[88px] [scrollbar-width:none]" onKeyDown={e => { if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
        e.preventDefault();
        go(selected + (e.key === 'ArrowDown' ? 1 : -1));
    } }} onScroll={e => { const n = Math.round(e.currentTarget.scrollTop / 44); if (n >= 0 && n < items.length && n !== selected)
        pick(n); }}>
 {items.map((x, i) => <button key={i} type="button" tabIndex={-1} role="option" aria-selected={i === selected} onClick={() => go(i)} style={{ background: "transparent" }} className={`block h-11 w-full snap-center text-center tabular-nums ${label === '日期' ? 'text-[15px]' : 'text-xl'} ${i === selected ? 'font-semibold text-foreground' : Math.abs(i - selected) === 1 ? 'text-foreground-muted' : 'text-foreground-subtle opacity-60'}`}>{x}</button>)}
 </div>;
}
export default function RecordClock({ label, value, onChange, future = false, disabled = false, validate, reference }: {
    label: string;
    value: string;
    onChange: (s: string) => void;
    future?: boolean;
    disabled?: boolean;
    reference?: string;
    validate?: (s: string) => string;
}) {
    const [working, setWorking] = useState(''), [error, setError] = useState('');
    const btn = useRef<HTMLButtonElement>(null);
    const pop = useRef<HTMLDialogElement>(null);
    const today = getBeijingToday(), active = Boolean(working);
    const first = Math.min(Date.parse(today) - 366 * 86400000, value ? Date.parse(value.slice(0, 10)) : Infinity);
    const last = Math.max(Date.parse(today) + (future ? 730 : 0) * 86400000, value ? Date.parse(value.slice(0, 10)) : 0);
    const days = useMemo(() => active ? Array.from({ length: Math.round((last - first) / 86400000) + 1 }, (_, i) => dayText(new Date(first + 86400000 * i).toISOString().slice(0, 10), true)) : [], [first, last, active]);
    useLayoutEffect(() => { if (!active)
        return; const modal = pop.current!; modal.showModal(); modal.querySelectorAll<HTMLElement>('[role="listbox"]').forEach(el => { const i = Array.from(el.children).findIndex(x => x.getAttribute('aria-selected') === 'true'); el.scrollTop = Math.max(0, i) * 44; }); return () => { modal.close(); btn.current?.focus({ preventScroll: true }); }; }, [active]);
    useEffect(() => { if (!active)
        return; const intercept = (e: KeyboardEvent) => { if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setWorking('');
    } if (e.key === 'Tab')
        e.stopPropagation(); }; document.addEventListener('keydown', intercept, true); return () => document.removeEventListener('keydown', intercept, true); }, [active]);
    const change = (v: string) => { setWorking(v); setError(''); };
    const apply = () => { const err = !future && working > getBeijingNow() ? '请选择现在或更早的时间' : validate?.(working); if (err) {
        setError(err);
        return;
    } onChange(working); setWorking(''); };
    return <><button type="button" ref={btn} disabled={disabled} aria-haspopup="dialog" onClick={() => change(value || reference || getBeijingNow())} className="flex min-h-12 w-full items-center justify-between gap-2 rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-foreground-soft disabled:opacity-50"><span className="inline-flex items-center gap-1.5"><Clock3 size={15}/>{label}</span><span className="inline-flex items-center gap-1.5 font-medium tabular-nums text-foreground">{value ? dayText(value.slice(0, 10)) + ' ' + value.slice(11, 16) : '请选择'}<ChevronRight size={15} className="text-foreground-subtle"/></span></button>
 {active && <dialog ref={pop} aria-label={label} onMouseDown={e => { if (e.target === e.currentTarget)
            setWorking(''); }} onCancel={() => setWorking('')} className="fixed inset-x-0 bottom-0 top-auto mx-auto w-full max-w-md rounded-t-[22px] bg-surface p-0 text-foreground shadow-elevated backdrop:bg-slate-950/45 sm:inset-0 sm:m-auto sm:rounded-card"><div className="px-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
 <div className="flex h-14 items-center justify-between border-b border-border-soft"><button type="button" className="min-h-11 px-1 text-sm text-foreground-muted" onClick={() => setWorking('')}>取消</button><b>{label}</b><button type="button" onClick={apply} className="min-h-11 px-1 text-sm font-semibold text-brand-600">确定</button></div>
 <div className="relative my-2 grid grid-cols-[2.4fr_1fr_1fr]"><div className="pointer-events-none absolute inset-x-0 top-[88px] h-11 rounded-xl border border-orange-100/80 bg-brand-50"/>
 <Wheel label="日期" items={days} selected={Math.round((Date.parse(working.slice(0, 10)) - first) / 86400000)} pick={i => { setError(''); setWorking(v => new Date(first + 86400000 * i).toISOString().slice(0, 10) + v.slice(10)); }}/>
 <Wheel label="小时" items={hours} selected={Number(working.slice(11, 13))} pick={i => { setError(''); setWorking(v => v.slice(0, 11) + hours[i] + v.slice(13)); }}/>
 <Wheel label="分钟" items={minutes} selected={Number(working.slice(14))} pick={i => { setError(''); setWorking(v => v.slice(0, 14) + minutes[i]); }}/>
 </div><div className="grid grid-cols-4 gap-2">{[5, 10, 15, 0].map(n => <button key={n} type="button" onClick={() => change(n ? moveTime(working, -n) : getBeijingNow())} className="min-h-11 rounded-xl bg-surface-muted text-xs font-medium text-brand-700">{n ? `提前${n}分` : '现在'}</button>)}</div>{error && <p role="alert" className="mt-2 text-center text-sm text-red-600">{error}</p>}
 </div></dialog>}</>;
}
