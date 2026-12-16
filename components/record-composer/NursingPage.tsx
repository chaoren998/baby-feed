'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronDown, ChevronLeft, MessageSquarePlus, Pause, Pencil, Play } from 'lucide-react';
import { useRecordComposer } from '../RecordComposerProvider';
import RecordClock, { localOf } from '../RecordClock';
import { formatDurationChinese, toBeijingISO } from '@/lib/time';
import { lastNursingSide, type NursingRecordValues } from '@/lib/nursing-records';
import type { BabyOption } from './record-types';
import { adjustOrigin, MAX_SECONDS, measure, originOf, setSideSeconds, sideText, timeLabel, toMinutes, touchSide, type BreastClock, type Side } from './breast-clock';
import { DurationPicker } from './BreastTimer';
import styles from './NursingPage.module.css';
type Props = {
    babies: BabyOption[];
    babyId: string;
    date: string;
};
type History = NursingRecordValues & {
    id: string;
    startTime: string;
};
const sides: Side[] = ['left', 'right'];
const msOf = (v: string) => Date.parse(toBeijingISO(v));
const elapsed = (from: string, now: number) => {
    const gap = Math.max(0, Math.floor((now - Date.parse(from)) / 60000));
    if (gap >= 1440)
        return `${Math.floor(gap / 1440)}天前`;
    return gap === 0 ? '刚刚' : formatDurationChinese(gap) + '前';
};
export default function NursingPage({ babies, babyId, date }: Props) {
    const { activeTimers, changeNursing, leaveNursing, saveNursing, cancelNursing } = useRecordComposer();
    const router = useRouter();
    const [selected, setSelected] = useState(babyId);
    const [manual, setManual] = useState(Boolean(date));
    const [now, setNow] = useState(0);
    const [chosenStart, setChosenStart] = useState('');
    const [editing, setEditing] = useState<{
        side: Side;
        value: number;
    } | null>(null);
    const [history, setHistory] = useState<{
        baby: string;
        row: History | null;
        last: Side | null;
    } | null>(null);
    const [entries, setEntries] = useState({ left: 0, right: 0, start: '' });
    const [showNotes, setShowNotes] = useState(false);
    const [notes, setNotes] = useState({ live: '', manual: '' });
    const [error, setError] = useState('');
    const [saving, setSaving] = useState(false);
    const lock = useRef(false);
    const live = activeTimers.breast ?? null;
    const currentId = !manual && live && babies.some(b => b.id === live.babyId) ? live.babyId : selected;
    const timer = !manual && live?.babyId === currentId ? live : null;
    const baby = babies.find(b => b.id === currentId);
    const paused = timer?.pausedAt != null;
    const prior = history?.baby === currentId ? history : null;
    const mode = manual ? 'manual' : 'live';
    useEffect(() => {
        function update() { setNow(Date.now()); }
        update();
        const tick = window.setInterval(update, timer && !paused ? 500 : 10000);
        document.addEventListener('visibilitychange', update);
        return () => { window.clearInterval(tick); document.removeEventListener('visibilitychange', update); };
    }, [timer, paused]);
    useEffect(() => {
        if (!currentId)
            return;
        const ctrl = new AbortController();
        fetch(`/api/feeding?babyId=${encodeURIComponent(currentId)}&latestNursing=1`, { signal: ctrl.signal, cache: 'no-store' })
            .then(r => r.ok ? r.json() : null)
            .then((row: History | null) => {
            if (!ctrl.signal.aborted)
                setHistory({ baby: currentId, row, last: row ? lastNursingSide(row) : null });
        }).catch(() => { });
        return () => ctrl.abort();
    }, [currentId]);
    const values = timer ? measure(timer, now) : manual ? { ...entries, total: entries.left + entries.right } : { left: 0, right: 0, total: 0 };
    const dateAnchor = date ? date + localOf(now).slice(10) : localOf(now);
    const manualStart = entries.start || localOf(msOf(dateAnchor) - Math.ceil(values.total / 60) * 60000);
    const startValue = manual ? manualStart : timer ? localOf(originOf(timer)) : chosenStart || localOf(now);
    const endValue = values.total ? localOf((timer ? originOf(timer) : msOf(startValue)) + values.total * 1000) : '';
    const badgeSide = timer?.lastPausedSide ?? (paused ? timer?.side : prior?.last);
    const over = values.total > MAX_SECONDS;
    const empty = !values.total;
    const readonly = baby?.role === 'VIEWER';
    const status = timer ? (paused ? '已暂停' : `${sideText(timer.side)}计时中`) : '';
    function tap(side: Side) {
        if (saving || readonly || !baby)
            return;
        setError('');
        const at = Date.now();
        setNow(at);
        changeNursing(currentId, prev => touchSide(prev, side, currentId, at, chosenStart ? msOf(chosenStart) : undefined));
    }
    function changeStart(v: string) {
        setError('');
        if (manual) {
            setEntries(x => ({ ...x, start: v }));
            return;
        }
        if (!timer) {
            setChosenStart(v);
            return;
        }
        const at = Date.now();
        changeNursing(currentId, prev => prev ? adjustOrigin(prev, msOf(v), at) ?? prev : null);
    }
    function changeSide(side: Side, seconds: number) {
        setError('');
        setEditing(null);
        if (manual) {
            setEntries(x => ({ ...x, [side]: seconds, start: x.start || manualStart }));
            return;
        }
        const at = Date.now();
        changeNursing(currentId, prev => prev ? setSideSeconds(prev, side, seconds, at) : null);
        setNow(at);
    }
    function checkClock(next: BreastClock | null) {
        if (!next)
            return '请核对时间与左右侧时长';
        if (measure(next, Date.now()).total > MAX_SECONDS && !over)
            return '两侧合计最多 99 分 59 秒，请核对时间';
        return '';
    }
    function closePage() {
        if (saving)
            return;
        if ((entries.left || entries.right || notes.manual || notes.live) && !window.confirm('离开后未保存的手填内容将丢失。确认离开？'))
            return;
        leaveNursing();
    }
    function cancelRecord() {
        if (saving || readonly || !window.confirm('确定取消本次亲喂记录？本次内容将不会保存。'))
            return;
        if (!manual) {
            cancelNursing(currentId);
            setChosenStart('');
        } else {
            setEntries({ left: 0, right: 0, start: '' });
        }
        setNotes(current => ({ ...current, [mode]: '' }));
        setEditing(null);
        setShowNotes(false);
        setError('');
        setNow(Date.now());
    }
    async function save() {
        if (lock.current || empty || readonly || !baby || over)
            return;
        const at = Date.now();
        const frozen = timer && timer.pausedAt == null ? touchSide(timer, timer.side, currentId, at) : timer;
        const actual = frozen ? measure(frozen, at) : values;
        const startMs = frozen ? originOf(frozen) : msOf(manualStart);
        const endMs = startMs + actual.total * 1000;
        if (!actual.total) {
            setError('请先记录亲喂时长');
            return;
        }
        if (actual.total > MAX_SECONDS) {
            setError('请核对本次左右侧时长');
            return;
        }
        if (!Number.isFinite(startMs) || endMs > at || endMs < startMs) {
            setError('请核对开始时间和结束时间');
            return;
        }
        const start = new Date(startMs).toISOString();
        const end = new Date(endMs).toISOString();
        const minutes = toMinutes(actual.left, actual.right);
        const lastSide = frozen?.lastFed ?? (actual.left === 0 ? 'right' : actual.right === 0 ? 'left' : null);
        if (frozen)
            changeNursing(currentId, () => frozen);
        lock.current = true;
        setSaving(true);
        setError('');
        try {
            const res = await fetch('/api/feeding', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ type: 'BREAST_MILK', babyId: currentId, startTime: start, endTime: end,
                    leftBreastDuration: minutes.left, rightBreastDuration: minutes.right,
                    leftBreastSeconds: actual.left, rightBreastSeconds: actual.right, lastBreastSide: lastSide, notes: notes[mode].trim() || null }),
            });
            const row = await res.json();
            if (!res.ok || !row.id)
                throw new Error(row.error || '保存失败，请重试');
            saveNursing({ id: row.id, kind: 'feeding', babyId: currentId, summary: `${baby.name} · 亲喂 ${minutes.total} 分钟` }, Boolean(frozen));
        }
        catch (e) {
            setError(e instanceof Error ? e.message : '保存失败，请重试');
            lock.current = false;
            setSaving(false);
        }
    }
    if (!now)
        return <div className={styles.page}/>;
    return <div className={styles.page}>
    <div className={styles.head}>
      <button type="button" aria-label="返回" disabled={saving} className={styles.back} onClick={closePage}><ChevronLeft size={26}/></button>
      <h1>亲喂</h1>
      {baby && <label className={styles.baby}><span>{baby.name}</span>
        {!timer && babies.length > 1 && <><ChevronDown size={14}/><select aria-label="选择宝宝" disabled={saving} value={currentId} onChange={e => {
                    setSelected(e.target.value);
                    setEntries({ left: 0, right: 0, start: '' });
                    setChosenStart('');
                    setNotes({ live: '', manual: '' });
                    setError('');
                }}>{babies.map(b => <option key={b.id} value={b.id}>{b.name}{b.role === 'VIEWER' ? '（只读）' : ''}</option>)}</select></>}
      </label>}
    </div>
    <p className={styles.last}>{prior?.row ? `上次亲喂 · ${elapsed(prior.row.startTime, now)}` : prior ? '还没有亲喂记录' : ''}</p>
    {!baby || readonly ? <div className={styles.scroll}><div className={styles.panel}>
      <p className={styles.hint}>{!baby ? '请先添加宝宝信息' : '当前宝宝仅可查看'}</p>
      {!baby && <button type="button" onClick={() => router.replace('/settings')}>前往设置</button>}
    </div></div> : <>
    <div className={styles.scroll}>
      <div className={styles.panel}>
        <div role="group" aria-label="记录方式" className={styles.tabs}>
          <button type="button" disabled={saving} aria-pressed={!manual} onClick={() => { setManual(false); setError(''); }}>计时</button>
          <button type="button" disabled={saving} aria-pressed={manual} onClick={() => { setManual(true); setEntries(current => current.start ? current : { ...current, start: localOf(msOf(dateAnchor)) }); setError(''); }}>手动输入</button>
        </div>
        <div className={styles.total}>
          <p>两侧亲喂总时长</p>
          <strong role="timer" aria-label="两侧亲喂总时长">{timeLabel(values.total)}</strong>
        </div>
        {manual && live && <div className={styles.hint}>本页补记另一笔，当前亲喂{live.pausedAt != null ? '已暂停' : '仍在计时'}。</div>}
        <div className={styles.clock}>
          <RecordClock label="开始时间" value={startValue} disabled={saving} onChange={changeStart} validate={v => {
                if (manual)
                    return '';
                if (!timer)
                    return Date.now() - msOf(v) >= 6000000 ? '开始时间最多可提前 99 分钟' : '';
                return checkClock(adjustOrigin(timer, msOf(v), Date.now()));
            }}/>
        </div>
        <div className={styles.sides}>
          {sides.map(side => {
                const current = timer?.side === side;
                const hot = current && !paused;
                const action = hot ? '暂停' : current ? '继续' : timer ? '换到' : '开始';
                const icon = hot ? <Pause className={styles.icon} fill="currentColor" strokeWidth={1.2}/> : <Play className={styles.icon} fill="currentColor" strokeWidth={1.1}/>;
                const label = sideText(side);
                const edit = () => setEditing({ side, value: values[side] });
                return <div key={side} className={styles.group}>
              {manual ? <>
                <button type="button" className={styles.manualTime} disabled={saving} onClick={edit} aria-label={`修改${label}时长`}>
                  <span className="inline-flex items-center gap-1 text-sm font-medium">{label}<Pencil size={13}/></span>
                  <b>{timeLabel(values[side])}</b>
                </button>
                <div className={styles.choices}>{[5, 10, 15].map(n => <button type="button" key={n} disabled={saving} aria-label={`${label} ${n} 分钟`} onClick={() => changeSide(side, 60 * n)}>{n}分</button>)}</div>
              </> : <>
                <button type="button" aria-label={`${action}${label}亲喂`} aria-pressed={hot} disabled={saving} data-state={hot ? 'running' : current ? 'paused' : 'idle'} className={styles.orb} onClick={() => tap(side)}>
                  {badgeSide === side && <span className={styles.badge}>上次</span>}
                  <span className={styles.label}>{label}{current && <span className="text-xs">{paused ? '已暂停' : '计时中'}</span>}</span>
                  {icon}<b>{timeLabel(values[side])}</b>
                </button>
                {timer && <button type="button" disabled={saving} aria-label={`修改${label}时长`} className={styles.edit} onClick={edit}>
                  <Pencil size={13}/>修改时长
                </button>}
              </>}
            </div>;
            })}
          {!manual && !timer && <p className={styles.guide}>点一侧开始，再点暂停，点另一侧换边</p>}
        </div>
        <div aria-live="polite" className="sr-only">{status}</div>
        <div className={`${styles.clock} ${styles.rowEnd}`}>
          <RecordClock label="结束时间" value={endValue} disabled onChange={() => { }}/>
          <p className={styles.autoEnd}>根据开始时间与左右侧时长自动计算</p>
        </div>
        <button type="button" className={styles.notes} onClick={() => setShowNotes(x => !x)} aria-expanded={showNotes}>
          <MessageSquarePlus size={17}/>{showNotes ? '收起备注' : notes[mode] || '添加备注'}
        </button>
        {showNotes && <textarea aria-label="亲喂备注" autoFocus maxLength={500} placeholder="添加这次亲喂的备注" value={notes[mode]} onChange={e => setNotes({ ...notes, [mode]: e.target.value })}/>}
      </div>
    </div>
    <div className={styles.footer}>
      <div className={styles.footBody}>
        {(error || over) && <p className={styles.error} role="alert">{over ? '显示上限为 99:59，请核对左右侧时长后保存。' : error}</p>}
        <button type="button" className="gradient-primary" disabled={saving || empty || over} onClick={save}>{saving ? '保存中…' : '保存亲喂'}</button>
        <button type="button" className={styles.cancel} disabled={saving} onClick={cancelRecord}>取消记录</button>
      </div>
    </div>
    </>}
    {editing && <DurationPicker side={editing.side} initial={editing.value} clock={timer} now={now} close={() => setEditing(null)} save={v => changeSide(editing.side, v)}/>}
  </div>;
}
