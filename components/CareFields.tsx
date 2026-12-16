'use client';
import { useState, useRef, useLayoutEffect } from 'react';
import { Check, ChevronDown, ChevronLeft, ChevronRight, Cloud, Stone, Blend, Milk, Droplet, Bubbles, Mountain, Bean, Layers, Cherry, Blocks, EggFried, Waves, Spline, ChartScatter, Minus, Equal, Plus, type LucideIcon } from 'lucide-react';
import { STOOL_COLORS, STOOL_SHAPES, STOOL_AMOUNTS, DIAPER_RASH } from '@/lib/diaper-details';
import RecordClock, { moveTime, spanMinutes } from './RecordClock';
import { getBeijingNow, formatDurationChinese } from '@/lib/time';
export function SleepFields({ start, end, quality, onStart, onEnd, onQuality, edit }: {
    start: string;
    end: string;
    quality: string;
    onStart: (v: string) => void;
    onEnd: (v: string) => void;
    onQuality: (v: string) => void;
    edit: boolean;
}) {
    const [editingDuration, setEditingDuration] = useState(false);
    const [input, setInput] = useState('');
    const [hint, setHint] = useState('');
    const len = spanMinutes(start, end), ongoing = edit && !end;
    function setDuration(n: number) { if (!(n > 0 && Number.isInteger(n))) {
        setHint('请填写分钟数');
        return;
    } const wake = end || getBeijingNow(); onStart(moveTime(wake, -n)); if (!end)
        onEnd(wake); setHint(''); setEditingDuration(false); }
    return <div className="space-y-2.5">
 <RecordClock label="入睡时间" value={start} reference={end || getBeijingNow()} onChange={onStart} validate={s => end && s >= end ? '入睡时间应早于醒来时间' : ''}/>
 <RecordClock label="醒来时间" value={end} onChange={onEnd} validate={s => start && s <= start ? '醒来时间应晚于入睡时间' : ''}/>
 {ongoing ? <p className="text-xs text-plum-700">正在睡眠，保留空白可继续计时。</p> : <button type="button" aria-expanded={editingDuration} onClick={() => { setEditingDuration(x => !x); setInput(len > 0 ? String(len) : ''); }} className="flex min-h-11 w-full items-center justify-between rounded-xl bg-plum-50 px-3 text-sm text-plum-800"><span>{len > 0 ? `睡了 ${formatDurationChinese(len)}` : '只记得睡了多久？'}</span><span className="flex items-center gap-1 text-xs">按时长补记<ChevronDown size={14}/></span></button>}
 {editingDuration && <div className="space-y-2 rounded-xl bg-surface-muted p-3"><p className="text-xs text-foreground-muted">从醒来时间往前推算入睡时间</p><div className="grid grid-cols-4 gap-1.5">{[30, 60, 90, 120].map(n => <button key={n} type="button" onClick={() => setDuration(n)} className="min-h-11 rounded-xl border border-border-strong bg-white text-xs">{n}分钟</button>)}</div><div className="flex items-center gap-2 text-sm"><input className="min-h-11 min-w-0 flex-1 rounded-lg border border-border-strong px-3" type="number" inputMode="numeric" min="1" value={input} onChange={e => setInput(e.target.value)} placeholder="自定义分钟数"/>分钟<button type="button" onClick={() => setDuration(Number(input))} className="min-h-11 px-3 font-medium text-brand-600">应用</button></div>{hint && <p role="alert">{hint}</p>}</div>}
 {len > 0 && start.slice(0, 10) !== end.slice(0, 10) && <p className="text-xs text-foreground-muted">跨日睡眠，时长计入醒来当天。</p>}
 <details open={quality ? true : undefined}><summary className="cursor-pointer py-2 text-sm text-foreground-muted">睡眠质量（可选）</summary><input className="min-h-11 w-full rounded-xl border border-border-strong px-3 text-sm" value={quality} onChange={e => onQuality(e.target.value)} placeholder="例如：安稳、易醒"/></details></div>;
}
const shades = ['#e4b33b', '#a8b83e', '#305644', '#81733d', '#f3df8c', '#6d422c', '#282320', '#59904b', '#dad8d1', '#862e35', '#dc4441'];
const shapeIcons: LucideIcon[] = [Cloud, Stone, Blend, Milk, Droplet, Bubbles, Mountain, Bean, Layers, Cherry, Blocks, EggFried, Waves, Spline, ChartScatter];
function StoolOptions({ name, values, selected, choose, colors = false }: {
    name: string;
    values: string[];
    selected: string[];
    choose: (value: string) => void;
    colors?: boolean;
}) {
    const row = useRef<HTMLDivElement>(null);
    const [edges, setEdges] = useState({ left: true, right: false });
    useLayoutEffect(() => {
        const element = row.current!;
        const update = () => setEdges({ left: element.scrollLeft < 2, right: element.scrollLeft + element.clientWidth >= element.scrollWidth - 2 });
        const observer = new ResizeObserver(update);
        observer.observe(element);
        element.addEventListener('scroll', update, { passive: true });
        const active = element.querySelector<HTMLElement>('[aria-pressed="true"]');
        if (active)
            element.scrollLeft = Math.max(0, active.offsetLeft - element.offsetLeft - 8);
        update();
        return () => { observer.disconnect(); element.removeEventListener('scroll', update); };
    }, []);
    const slide = (direction: number) => row.current?.scrollBy({ left: direction * row.current.clientWidth * .75, behavior: 'smooth' });
    return <fieldset className="min-w-0 space-y-2">
    <legend className="sr-only">{name}</legend>
    <div className="flex items-center justify-between gap-2">
      <span className="text-sm font-medium text-foreground-soft">{name}<span className="ml-2 text-xs font-normal text-foreground-subtle">{colors ? '单选' : '可多选'} · 左右滑动</span></span>
      <div className="flex shrink-0 gap-1">
        <button type="button" aria-label={`向左查看${name}`} disabled={edges.left} onClick={() => slide(-1)} className="grid h-9 w-9 place-items-center rounded-full bg-surface-muted text-foreground-muted disabled:opacity-25"><ChevronLeft size={18}/></button>
        <button type="button" aria-label={`向右查看${name}`} disabled={edges.right} onClick={() => slide(1)} className="grid h-9 w-9 place-items-center rounded-full bg-surface-muted text-foreground-muted disabled:opacity-25"><ChevronRight size={18}/></button>
      </div>
    </div>
    <div ref={row} role="region" aria-label={`${name}选项`} tabIndex={0} onKeyDown={event => {
            if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
                event.preventDefault();
                slide(event.key === 'ArrowRight' ? 1 : -1);
            }
        }} className="mobile-scroll-row relative flex min-w-0 gap-2 overflow-x-auto pb-1 pt-1 focus-visible:outline-amber-500">
      {values.map((value, i) => {
            const active = selected.includes(value);
            const Icon = shapeIcons[i];
            return <button type="button" key={value} aria-pressed={active} onClick={() => choose(value)} className={`relative flex h-[92px] w-[78px] shrink-0 flex-col items-center justify-center gap-2 rounded-xl border px-1.5 py-2 text-xs transition-colors focus-visible:outline-amber-500 ${active ? 'border-amber-500 bg-amber-50 font-semibold text-amber-800' : 'border-border-strong bg-surface text-foreground-soft'}`}>
          {colors ? <span className="grid h-8 w-8 place-items-center rounded-full border border-black/10" style={{ background: shades[i] }}>{active && <Check size={18} className="text-white drop-shadow"/>}</span> : <Icon size={31} strokeWidth={1.6} className="text-amber-600" aria-hidden="true"/>}
          {!colors && active && <span className="absolute right-1 top-1 rounded-full bg-amber-500 p-0.5 text-white"><Check size={11}/></span>}
          <span className="flex min-h-8 items-center text-center leading-4">{value}</span>
        </button>;
        })}
    </div>
  </fieldset>;
}
export function DiaperFields({ status, includeStool, change }: {
    status: string;
    includeStool: boolean;
    change: (value: string) => void;
}) {
    const parts = status.split(' · ').filter(Boolean);
    const known = [...STOOL_COLORS, ...STOOL_SHAPES, ...STOOL_AMOUNTS, ...DIAPER_RASH];
    const legacy = parts.filter(part => !known.includes(part)).join(' · ');
    function choose(value: string, options: string[], multi = false) {
        const next = parts.filter(part => multi ? part !== value : !options.includes(part));
        if (value && (!multi || !parts.includes(value)))
            next.push(value);
        change(next.join(' · '));
    }
    return <div className="min-w-0 space-y-3">
    {includeStool && <>
      <StoolOptions name="臭臭颜色" values={STOOL_COLORS} selected={parts} choose={value => choose(value, STOOL_COLORS)} colors/>
      <StoolOptions name="臭臭形状" values={STOOL_SHAPES} selected={parts} choose={value => choose(value, STOOL_SHAPES, true)}/>
      <fieldset><legend className="mb-2 text-sm font-medium text-foreground-soft">量级</legend>
        <div className="grid grid-cols-3 gap-2">{STOOL_AMOUNTS.map((value, i) => {
                const active = parts.includes(value);
                const Icon = [Minus, Equal, Plus][i];
                return <button type="button" key={value} aria-pressed={active} onClick={() => choose(value, STOOL_AMOUNTS)} className={`flex min-h-11 items-center justify-center gap-1.5 rounded-xl border text-sm ${active ? 'border-amber-500 bg-amber-50 font-medium text-amber-800' : 'border-border-strong bg-surface text-foreground-soft'}`}><Icon size={15}/>{value}</button>;
            })}</div>
      </fieldset>
    </>}
    <fieldset><legend className="mb-2 pt-1 text-sm font-medium text-foreground-soft">红屁股</legend>
      <div className="grid grid-cols-3 gap-2">{['未观察', '没有', '有'].map((value, i) => {
            const active = i === 0 ? !DIAPER_RASH.some(part => parts.includes(part)) : parts.includes(DIAPER_RASH[i - 1]);
            return <button type="button" key={value} aria-pressed={active} onClick={() => choose(DIAPER_RASH[i - 1] || '', DIAPER_RASH)} className={`min-h-11 rounded-xl border text-sm ${active ? 'border-amber-500 bg-amber-50 font-medium text-amber-800' : 'border-border-strong bg-surface text-foreground-soft'}`}>{value}</button>;
        })}</div>
    </fieldset>
    {legacy && <p className="text-sm text-foreground-muted">原记录：{legacy}</p>}
  </div>;
}
