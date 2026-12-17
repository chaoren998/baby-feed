'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import RecordActionMenu from './RecordActionMenu'
import { getRecordIcon, getRecordTitle } from '@/lib/record-display'
import { formatBeijingTime } from '@/lib/time'
import { dedupeRequest } from '@/lib/client-request-cache'
import { nextTimelineDay, sortTimelineRecords, timelineCategory, timelineContext, timelineDateLabel, timelineDisplayTime, timelineIntervals, timelineRecordLines, timelineSummary, type TimelineCategory, type TimelineContext, type TimelineRecord } from '@/lib/timeline-records'

interface Props {
  babyId: string
  date: string
  records: TimelineRecord[]
  validDates: string[]
  category: TimelineCategory
  context: TimelineContext[]
  readOnly: boolean
  onDetails: (record: TimelineRecord, date: string) => void
  onEdit: (record: TimelineRecord) => void
  onDelete: (id: string, type: 'feeding' | 'health') => void
  fetchDay: (babyId: string, date: string) => Promise<TimelineRecord[]>
  onCounts: (counts: Record<TimelineCategory, number>) => void
}

const dotColors: Record<string, string> = { pink: 'bg-pink-400', brand: 'bg-brand-400', plum: 'bg-plum-400', amber: 'bg-amber-400', muted: 'bg-clay-400' }

export default function TimelineDayList({ babyId, date, records, validDates, category, context, readOnly, onDetails, onEdit, onDelete, fetchDay, onCounts }: Props) {
  const [olderDays, setOlderDays] = useState<{ date: string; records: TimelineRecord[] }[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [menu, setMenu] = useState<string | null>(null)
  const sentinel = useRef<HTMLDivElement>(null)
  const busy = useRef(false)
  const mounted = useRef(true)
  const revision = useRef(0)
  const loadedDates = useRef<string[]>([])
  const oldestLoaded = olderDays[olderDays.length - 1]?.date || date
  const nextDay = nextTimelineDay(oldestLoaded, validDates)
  const days = useMemo(() => [{ date, records }, ...olderDays], [date, records, olderDays])
  const intervals = useMemo(() => timelineIntervals([...context, ...timelineContext(days.flatMap(day => day.records))]), [context, days])
  const [now, setNow] = useState(0)
  const hasOngoingSleep = days.some(day => day.records.some(r => r.recordType === 'health' && r.type === 'SLEEP' && r.sleepStartTime && !r.sleepEndTime))

  useEffect(() => {
    mounted.current = true
    setNow(Date.now())
    return () => { mounted.current = false; revision.current += 1 }
  }, [])

  useEffect(() => {
    if (!hasOngoingSleep) return
    const interval = window.setInterval(() => setNow(Date.now()), 10000)
    return () => window.clearInterval(interval)
  }, [hasOngoingSleep])

  useEffect(() => {
    const unique = new Map(days.flatMap(day => day.records).map(record => [record.id, record]))
    const counts: Record<TimelineCategory, number> = { all: unique.size, feeding: 0, sleep: 0, diaper: 0, health: 0 }
    unique.forEach(record => { counts[timelineCategory(record)] += 1 })
    onCounts(counts)
  }, [days, onCounts])

  const loadOlder = useCallback(async () => {
    if (!nextDay || busy.current) return
    busy.current = true
    setLoading(true)
    setError('')
    const version = revision.current
    try {
      const rows = await dedupeRequest(`timeline:${babyId}:${nextDay}`, () => fetchDay(babyId, nextDay))
      if (!mounted.current || version !== revision.current) return
      if (!loadedDates.current.includes(nextDay)) loadedDates.current = [...loadedDates.current, nextDay]
      setOlderDays(current => current.some(d => d.date === nextDay) ? current : [...current, { date: nextDay, records: rows }])
    } catch {
      if (mounted.current && version === revision.current) setError('前一天加载失败，请重试')
    } finally {
      busy.current = false
      if (mounted.current) setLoading(false)
    }
  }, [babyId, fetchDay, nextDay])

  useEffect(() => {
    if (!sentinel.current || !nextDay || error || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) void loadOlder()
    }, { rootMargin: '180px 0px' })
    observer.observe(sentinel.current)
    return () => observer.disconnect()
  }, [error, loadOlder, nextDay])

  const refreshHistorical = useCallback(() => {
      revision.current += 1
      const version = revision.current
      setError('')
      void Promise.all(loadedDates.current.map(async day => ({ date: day, records: await fetchDay(babyId, day) })))
        .then(rows => { if (mounted.current && version === revision.current) setOlderDays(rows) })
        .catch(() => { if (mounted.current) setError('历史记录刷新失败，请重试') })
  }, [babyId, fetchDay])
  useEffect(() => {
    window.addEventListener('baby-feed:records-updated', refreshHistorical)
    return () => window.removeEventListener('baby-feed:records-updated', refreshHistorical)
  }, [refreshHistorical])

  return <div data-timeline-days="" className="space-y-5">
    {days.map(day => {
      const rows = sortTimelineRecords(day.records.filter(r => category === 'all' || timelineCategory(r) === category), day.date)
      const summary = timelineSummary(day.records, day.date, now)
      return <section key={day.date} data-timeline-day={day.date} aria-label={timelineDateLabel(day.date)}>
        <div className="mb-2 flex items-center justify-between px-1"><h3 className="text-base font-semibold text-foreground">{timelineDateLabel(day.date)}{['今天', '昨天', '前天'].includes(timelineDateLabel(day.date)) && <span className="ml-2 text-xs font-normal text-foreground-muted">{Number(day.date.slice(5, 7))}月{Number(day.date.slice(8, 10))}日</span>}</h3><span className="text-xs text-foreground-subtle">{day.records.length}条</span></div>
        <div className="overflow-hidden rounded-card border border-border-soft bg-surface">
          {summary.length > 0 && <div data-timeline-summary="" className="flex flex-wrap gap-x-4 gap-y-2 border-b border-border-soft px-3 py-3 text-[11px] leading-5 text-foreground-muted">{summary.map(item => <span key={item.label} className="inline-flex items-start gap-1.5"><span className={`mt-2 h-1.5 w-1.5 shrink-0 rounded-full ${dotColors[item.tone]}`}/>{item.label}</span>)}</div>}
          {rows.length === 0 ? <p className="px-4 py-5 text-center text-sm text-foreground-muted">{day.records.length ? '当天没有这类记录' : '这一天没有记录'}</p> : rows.map(record => {
            const lines = timelineRecordLines(record, day.date, now)
            const gap = intervals.get(record.id)
            return <div key={record.id} className="relative flex items-start pr-1">
              <button type="button" data-timeline-record={record.id} data-record-kind={record.type} aria-label={`查看${getRecordTitle(record)}详情`} onClick={() => { setMenu(null); onDetails(record, day.date) }} className="flex min-w-0 flex-1 items-start gap-2 bg-transparent px-3 py-3 text-left transition hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-400">
                <time className="w-10 shrink-0 pt-0.5 font-mono text-xs font-medium tabular-nums text-clay-700">{formatBeijingTime(timelineDisplayTime(record, day.date))}</time>
                <span className="relative flex w-7 shrink-0 justify-center self-stretch"><span className="absolute -bottom-3 left-1/2 top-6 w-px bg-border-soft" aria-hidden="true"/><span className="relative z-[1] flex h-7 w-7 items-center justify-center rounded-full bg-surface-muted">{getRecordIcon(record.type, 17)}</span></span>
                <span className="min-w-0 flex-1">
                  <span data-record-heading="" className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 text-sm leading-5"><span data-record-name="" className="inline-flex items-center gap-1.5"><strong className="font-semibold text-foreground">{lines.name}</strong>{lines.ongoing && <span data-record-status="" className="shrink-0 rounded bg-plum-50 px-1.5 py-0.5 text-[11px] leading-4 text-plum-700">未结束</span>}</span>{lines.value && <span className="text-foreground-soft">{lines.value}</span>}</span>
                  {lines.details.map((line, index) => <span key={index} data-record-detail-line="" className="mt-1 block break-words text-xs leading-5 text-foreground-muted">{line}</span>)}
                  {record.notes && <span data-record-note="" className="mt-1 block truncate text-xs leading-5 text-foreground-subtle">{record.notes}</span>}
                  {gap && <span data-record-interval="" className="mt-1.5 block text-[11px] leading-5 text-rose-600">距离上次 {gap}</span>}
                </span>
              </button>
              {!readOnly && <div className="mt-2 shrink-0"><RecordActionMenu open={menu === record.id} onOpenChange={open => setMenu(open ? record.id : null)} onEdit={() => onEdit(record)} onDelete={() => onDelete(record.id, record.recordType)} ariaLabel={`${getRecordTitle(record)}操作`}/></div>}
            </div>
          })}
        </div>
      </section>
    })}
    <div ref={sentinel} data-timeline-sentinel="" className="flex min-h-14 items-center justify-center pb-4 text-xs text-foreground-muted">
      {error ? <button type="button" onClick={() => error.startsWith('历史') ? refreshHistorical() : void loadOlder()} className="min-h-11 rounded-lg bg-transparent px-4 text-brand-600">{error}</button> : loading ? <span role="status">正在加载前一天…</span> : nextDay ? <button type="button" onClick={() => void loadOlder()} className="min-h-11 rounded-lg bg-transparent px-4">继续向下查看前一天</button> : <span>已展示全部记录</span>}
    </div>
  </div>
}
