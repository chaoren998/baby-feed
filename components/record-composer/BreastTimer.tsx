'use client';
import { useLayoutEffect, useRef, useState } from 'react';
import { Wheel, dayText, localOf } from '../RecordClock';
import { MAX_SECONDS, originOf, setSideSeconds, sideText, type BreastClock, type Side } from './breast-clock';
const minuteOptions = Array.from({ length: 100 }, (_, i) => `${i} 分`);
const secondOptions = Array.from({ length: 60 }, (_, i) => `${String(i).padStart(2, '0')} 秒`);
export function DurationPicker({ side, clock, now, initial, close, save }: {
    side: Side;
    clock: BreastClock | null;
    now: number;
    initial: number;
    close: () => void;
    save: (v: number) => void;
}) {
    const [value, setValue] = useState(Math.min(MAX_SECONDS, initial));
    const dialog = useRef<HTMLDialogElement>(null);
    const title = `修改${sideText(side)}时长`;
    useLayoutEffect(() => {
        const el = dialog.current!;
        const previous = document.activeElement as HTMLElement | null;
        el.showModal();
        el.querySelectorAll<HTMLElement>('[role=listbox]').forEach(w => {
            const index = Array.from(w.children).findIndex(x => x.getAttribute('aria-selected') === 'true');
            w.scrollTop = Math.max(0, index) * 44;
        });
        const key = (e: KeyboardEvent) => { if (e.key === 'Tab' || e.key === 'Escape')
            e.stopPropagation(); };
        document.addEventListener('keydown', key, true);
        return () => { document.removeEventListener('keydown', key, true); el.close(); previous?.focus({ preventScroll: true }); };
    }, []);
    const before = clock ? localOf(originOf(clock)) : null;
    const after = clock ? localOf(originOf(setSideSeconds(clock, side, value, now))) : null;
    return <dialog ref={dialog} aria-label={title} onCancel={close} onMouseDown={e => { if (e.target === e.currentTarget)
        close(); }} className="fixed inset-x-0 bottom-0 top-auto mx-auto w-full max-w-md rounded-t-[22px] bg-surface p-0 text-foreground shadow-elevated backdrop:bg-slate-950/45 sm:inset-0 sm:m-auto sm:rounded-card">
    <div className="px-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
      <div className="flex h-14 items-center justify-between border-b border-border-soft">
        <button type="button" className="min-h-11 px-1 text-sm text-foreground-muted" onClick={close}>取消</button>
        <b>{title}</b>
        <button type="button" className="min-h-11 px-1 font-semibold text-brand-600" disabled={value > MAX_SECONDS} onClick={() => value === initial ? close() : save(value)}>确定</button>
      </div>
      <div className="relative my-1 grid grid-cols-2">
        <div className="pointer-events-none absolute inset-x-0 top-[88px] h-11 rounded-xl bg-pink-50"/>
        <Wheel label="分钟" items={minuteOptions} selected={Math.floor(value / 60)} pick={n => setValue(prev => n * 60 + prev % 60)}/>
        <Wheel label="秒" items={secondOptions} selected={value % 60} pick={n => setValue(prev => Math.floor(prev / 60) * 60 + n)}/>
      </div>
      <div className="grid grid-cols-4 gap-2">{[-60, -10, 10, 60].map(n => <button key={n} type="button" className="min-h-11 rounded-xl bg-surface-muted text-sm font-semibold text-brand-700" onClick={() => setValue(v => Math.min(MAX_SECONDS, Math.max(0, v + n)))}>{n < 0 ? '−' : '+'}{Math.abs(n) === 60 ? '1分' : '10秒'}</button>)}</div>
      <p className="mt-3 min-h-5 text-center text-xs text-foreground-muted" role="status">{!clock ? '' : after && after !== before ? `确认后，开始时间同步提前至${dayText(after.slice(0, 10))} ${after.slice(11)}` : clock.pausedAt != null ? '修改后保持暂停' : `修改后继续为${sideText(clock.side)}计时`}</p>
    </div>
  </dialog>;
}
