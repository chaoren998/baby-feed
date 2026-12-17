'use client'

import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import TimelineEditRecordModal from '@/components/TimelineEditRecordModal'
import TimelineDayList from '@/components/TimelineDayList'
import TimelineRecordDetails from '@/components/TimelineRecordDetails'
import { getBeijingDateStr } from '@/lib/api-helpers'
import { timelineContext, timelineIntervals, type TimelineContext, type TimelineRecord as DetailRecord } from '@/lib/timeline-records'
import { dedupeRequest, invalidateRequestCache } from '@/lib/client-request-cache'
import type { PreloadedTimelineRecord } from '@/lib/server-timeline'
import type { PrimaryToothCode } from '@/lib/tooth-eruptions'
import Link from 'next/link'
import { ChevronLeft, ChevronRight } from 'lucide-react'



interface Baby {
  id: string
  name: string
  role?: string
}

interface FeedingRecord {
  id: string
  type: string
  startTime: string
  endTime?: string | null
  leftBreastDuration?: number | null
  rightBreastDuration?: number | null
  leftBreastSeconds?: number | null
  rightBreastSeconds?: number | null
  lastBreastSide?: string | null
  breastMilkAmount?: number | null
  formulaAmount?: number | null
  solidFoodName?: string | null
  solidFoodAmount?: string | null
  adGiven?: boolean | null
  notes?: string | null
  babyId: string
  baby?: Baby
  recordType: 'feeding'
}

interface HealthRecord {
  id: string
  type: string
  recordedAt: string
  weight?: number | null
  height?: number | null
  temperature?: number | null
  medicationName?: string | null
  medicationDose?: string | null
  vaccineName?: string | null
  vaccineManufacturer?: string | null
  vaccineDoseNumber?: number | null
  vaccineTotalDoses?: number | null
  diaperType?: string | null
  diaperStatus?: string | null
  stoolColor?: string | null
  stoolShapes?: string | null
  stoolAmount?: string | null
  diaperRash?: boolean | null
  adGiven?: boolean | null
  vitaminDGiven?: boolean | null
  customName?: string | null
  sleepStartTime?: string | null
  sleepEndTime?: string | null
  sleepQuality?: string | null
  toothEruptions?: { toothCode: PrimaryToothCode }[]
  notes?: string | null
  babyId: string
  baby?: Baby
  recordType: 'health'
}

type TimelineRecord = FeedingRecord | HealthRecord
type TimelineCategory = 'all' | 'feeding' | 'sleep' | 'diaper' | 'health'

function getRecordCategory(record: TimelineRecord): Exclude<TimelineCategory, 'all'> {
  if (record.recordType === 'feeding') return 'feeding'
  if (record.type === 'SLEEP') return 'sleep'
  if (record.type === 'DIAPER') return 'diaper'
  return 'health'
}

interface Props {
  selectedBabyId: string | null
  onSelectBaby: (id: string | null) => void
  initialBabies?: Baby[]
  initialSelectedBabyId?: string | null
  initialDate?: string
  preserveInitialDate?: boolean
  initialRecords?: PreloadedTimelineRecord[]
  initialValidDates?: string[]
}

function buildTimelineCacheKey(babyId: string, dateStr: string) {
  return `timeline:${babyId}:${dateStr}`
}

function buildTimelineDatesCacheKey(babyId: string) {
  return `timeline-dates:${babyId}`
}

function dateStringToBeijingDate(dateStr: string) {
  return new Date(`${dateStr}T12:00:00+08:00`)
}

/**
 * Returns the time to use when displaying or sorting a SLEEP health record,
 * taking into account whether the record is being viewed from the sleep-start
 * date or the wake-up date (cross-midnight scenario).
 *
 * - If sleepStartTime falls within `viewingDateStr` → use sleepStartTime
 *   (the record started on this day, show when it began)
 * - Otherwise (cross-midnight: viewed from the wake-up date) → use
 *   sleepEndTime ?? recordedAt (show the wake-up time)
 */
function getSleepRecordDisplayTime(record: HealthRecord, viewingDateStr: string): string {
  if (record.type !== 'SLEEP' || !record.sleepStartTime) {
    return record.recordedAt
  }
  const dayStartMs = new Date(`${viewingDateStr}T00:00:00+08:00`).getTime()
  const dayEndMs = new Date(`${viewingDateStr}T23:59:59.999+08:00`).getTime()
  const startMs = new Date(record.sleepStartTime).getTime()
  if (startMs >= dayStartMs && startMs <= dayEndMs) {
    return record.sleepStartTime
  }
  return record.sleepEndTime ?? record.recordedAt
}

async function fetchTimelineRecords(babyId: string, dateStr: string) {
  const [feedingResponse, healthResponse] = await Promise.all([
    fetch(`/api/feeding?babyId=${babyId}&date=${dateStr}`),
    fetch(`/api/health?babyId=${babyId}&date=${dateStr}`),
  ])

  if (!feedingResponse.ok || !healthResponse.ok) throw new Error('记录加载失败，请重试')
  const feedingDataRaw = await feedingResponse.json()
  const healthDataRaw = await healthResponse.json()
  const feedingData = Array.isArray(feedingDataRaw) ? feedingDataRaw : []
  const healthData = Array.isArray(healthDataRaw) ? healthDataRaw : []

  return [
    ...feedingData.map((r: FeedingRecord) => ({ ...r, recordType: 'feeding' as const })),
    ...healthData.map((r: HealthRecord) => ({ ...r, recordType: 'health' as const })),
  ].sort((a, b) => {
    const getTime = (rec: FeedingRecord | HealthRecord) => {
      if (rec.recordType === 'feeding') return new Date(rec.startTime).getTime()
      const hr = rec as HealthRecord
      return new Date(getSleepRecordDisplayTime(hr, dateStr)).getTime()
    }
    return getTime(b) - getTime(a)
  })
}

async function fetchTimelineValidDates(babyId: string) {
  const response = await fetch(`/api/timeline-dates?babyId=${babyId}`)
  if (!response.ok) {
    throw new Error('获取有效日期失败')
  }

  const data = await response.json()
  return Array.isArray(data) ? data.filter((item): item is string => typeof item === 'string') : []
}

function findAdjacentValidDate(validDates: string[], currentDateStr: string, direction: 'prev' | 'next') {
  const currentTs = dateStringToBeijingDate(currentDateStr).getTime()

  if (direction === 'prev') {
    const olderDates = validDates.filter((dateStr) => dateStringToBeijingDate(dateStr).getTime() < currentTs)
    return olderDates[0] ?? null
  }

  const newerDates = [...validDates]
    .filter((dateStr) => dateStringToBeijingDate(dateStr).getTime() > currentTs)
    .sort((a, b) => a.localeCompare(b))
  return newerDates[0] ?? null
}

function DeleteConfirmDialog({
  onConfirm,
  onCancel
}: {
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 px-4">
      <div className="bg-white rounded-2xl p-6 max-w-sm w-full shadow-xl">
        <h3 className="text-lg font-bold text-foreground mb-2">确认删除</h3>
        <p className="text-foreground-soft mb-6">确定要删除这条记录吗？此操作不可恢复。</p>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 py-2.5 px-4 bg-surface-sunken text-foreground-soft font-medium rounded-lg hover:bg-surface-deep transition"
          >
            取消
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="flex-1 py-2.5 px-4 bg-red-500 text-white font-medium rounded-lg hover:bg-red-600 transition"
          >
            删除
          </button>
        </div>
      </div>
    </div>
  )
}

export default function TimelineComponent({
  selectedBabyId,
  onSelectBaby,
  initialBabies = [],
  initialSelectedBabyId = null,
  initialDate,

  initialRecords = [],
  initialValidDates = [],
}: Props) {
  const [babies, setBabies] = useState<Baby[]>(initialBabies)
  const [records, setRecords] = useState<TimelineRecord[]>(initialRecords)
  const [validDates, setValidDates] = useState<string[]>(initialValidDates)
  const [loading, setLoading] = useState(initialBabies.length === 0)
  const [isFetchingRecords, setIsFetchingRecords] = useState(false)
  const [currentDate, setCurrentDate] = useState(() => (
    initialDate ? new Date(`${initialDate}T12:00:00+08:00`) : new Date()
  ))
  const [isCalendarOpen, setIsCalendarOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; type: 'feeding' | 'health' } | null>(null)
  const [editingRecord, setEditingRecord] = useState<TimelineRecord | null>(null)
  const [editError, setEditError] = useState('')
  const [details, setDetails] = useState<{ record: DetailRecord; date: string } | null>(null)
  const [context, setContext] = useState<TimelineContext[]>([])
  const [contextError, setContextError] = useState('')
  const [saving, setSaving] = useState(false)
  const [activeCategory, setActiveCategory] = useState<TimelineCategory>('all')
  const [loadedCounts, setLoadedCounts] = useState<Record<TimelineCategory, number> | null>(null)
  const latestRequestKeyRef = useRef<string | null>(null)
  const datePickerWrapperRef = useRef<HTMLDivElement | null>(null)
  const calendarInputRef = useRef<HTMLInputElement | null>(null)
  const [freshFetch] = useState(() => {
    if (typeof window !== 'undefined') {
      const savedTs = window.sessionStorage.getItem('record_saved_ts')
      if (savedTs && Date.now() - Number(savedTs) < 10000) {
        return true
      }
    }
    return false
  })
  const initialRecordsConsumed = useRef(false)
  const currentDateStr = getBeijingDateStr(currentDate)
  useEffect(()=>{
    window.dispatchEvent(new CustomEvent('baby-feed:date-context',{detail:currentDateStr}))
    return ()=>{window.dispatchEvent(new CustomEvent('baby-feed:date-context',{detail:''}))}
  },[currentDateStr])
  const hasInitialRecords = !freshFetch && !!initialDate && selectedBabyId === initialSelectedBabyId && currentDateStr === initialDate
  const hasInitialValidDates = !freshFetch && selectedBabyId === initialSelectedBabyId

  // If a record was just saved, invalidate cache to ensure fresh API responses
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const savedTs = window.sessionStorage.getItem('record_saved_ts')
      if (savedTs && Date.now() - Number(savedTs) < 10000) {
        invalidateRequestCache()
      }
    }
  }, [])

  const fetchBabies = useCallback(async () => {
    try {
      const response = await fetch('/api/babies')
      if (!response.ok) {
        console.error('获取婴儿列表失败')
        setBabies([])
        return
      }
      const data = await response.json()
      if (Array.isArray(data)) {
        setBabies(data)
        if (data.length > 0 && !selectedBabyId) {
          onSelectBaby(data[0].id)
        }
      } else {
        setBabies([])
      }
    } catch (error) {
      console.error('获取婴儿列表失败:', error)
      setBabies([])
    } finally {
      setLoading(false)
    }
  }, [selectedBabyId, onSelectBaby])

  const fetchRecordsForDate = useCallback(async (
    babyId: string,
    dateStr: string,
    options?: { applyResult?: boolean; background?: boolean }
  ) => {
    const cacheKey = buildTimelineCacheKey(babyId, dateStr)
    const shouldApplyResult = options?.applyResult ?? true
    const isBackground = options?.background ?? false
    const requestKey = `${babyId}:${dateStr}`

    if (shouldApplyResult && !isBackground) {
      latestRequestKeyRef.current = requestKey
      setIsFetchingRecords(true)
    }

    try {
      const allRecords = await dedupeRequest(cacheKey, () => fetchTimelineRecords(babyId, dateStr))
      if (shouldApplyResult && latestRequestKeyRef.current === requestKey) {
        setRecords(allRecords)
      }
      return allRecords
    } catch (error) {
      console.error('获取记录失败:', error)
      return null
    } finally {
      if (shouldApplyResult && !isBackground && latestRequestKeyRef.current === requestKey) {
        setIsFetchingRecords(false)
      }
    }
  }, [])

  const fetchValidDates = useCallback(async (babyId: string) => {
    try {
      const cacheKey = buildTimelineDatesCacheKey(babyId)
      const data = await dedupeRequest(cacheKey, () => fetchTimelineValidDates(babyId))
      setValidDates(data)
      return data
    } catch (error) {
      console.error('获取有效日期失败:', error)
      setValidDates([])
      return []
    }
  }, [])

  useEffect(() => {
    if (!selectedBabyId) return
    let live = true
    const loadContext = async () => {
      try {
        const response = await fetch(`/api/timeline-context?babyId=${encodeURIComponent(selectedBabyId)}`, { cache: 'no-store' })
        if (!response.ok) throw new Error('距离上次暂时无法加载')
        const rows = await response.json()
        if (live) { setContext(Array.isArray(rows) ? rows : []); setContextError('') }
      } catch { if (live) setContextError('距离上次暂时无法加载') }
    }
    setContext([])
    void loadContext()
    const refresh = () => {
      invalidateRequestCache(`timeline:${selectedBabyId}:`)
      invalidateRequestCache(buildTimelineDatesCacheKey(selectedBabyId))
      void fetchValidDates(selectedBabyId)
      void fetchRecordsForDate(selectedBabyId, currentDateStr)
      void loadContext()
    }
    window.addEventListener('baby-feed:records-updated', refresh)
    return () => { live = false; window.removeEventListener('baby-feed:records-updated', refresh) }
  }, [selectedBabyId, currentDateStr, fetchValidDates, fetchRecordsForDate])

  const prefetchDate = useCallback((babyId: string, dateStr: string) => {
    void fetchRecordsForDate(babyId, dateStr, { applyResult: false, background: true })
  }, [fetchRecordsForDate])

  const prefetchAdjacentDates = useCallback((babyId: string, centerDateStr: string) => {
    const previousDateStr = findAdjacentValidDate(validDates, centerDateStr, 'prev')
    const nextDateStr = findAdjacentValidDate(validDates, centerDateStr, 'next')

    if (previousDateStr) {
      prefetchDate(babyId, previousDateStr)
    }

    if (nextDateStr) {
      prefetchDate(babyId, nextDateStr)
    }
  }, [prefetchDate, validDates])

  useEffect(() => {
    if (initialBabies.length > 0) {
      setBabies(initialBabies)
      setLoading(false)
      if (!selectedBabyId) {
        onSelectBaby(initialBabies[0].id)
      }
      return
    }

    fetchBabies()
  }, [fetchBabies, initialBabies, onSelectBaby, selectedBabyId])

  useEffect(() => {
    if (!selectedBabyId) return

    if (hasInitialValidDates) {
      setValidDates(initialValidDates)
      return
    }

    void fetchValidDates(selectedBabyId)
  }, [fetchValidDates, hasInitialValidDates, initialValidDates, selectedBabyId])

  useEffect(() => {
    if (!selectedBabyId) return

    if (hasInitialRecords && !initialRecordsConsumed.current) {
      initialRecordsConsumed.current = true
      setRecords(initialRecords)
      return
    }

    void fetchRecordsForDate(selectedBabyId, currentDateStr)
  }, [selectedBabyId, currentDateStr, hasInitialRecords, initialRecords, fetchRecordsForDate])

  useEffect(() => {
    if (!selectedBabyId || isFetchingRecords) return
    prefetchAdjacentDates(selectedBabyId, currentDateStr)
  }, [selectedBabyId, currentDateStr, isFetchingRecords, prefetchAdjacentDates])

  useEffect(() => {
    if (!isCalendarOpen) {
      return
    }

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (!datePickerWrapperRef.current) {
        return
      }

      const target = event.target
      if (target instanceof Node && !datePickerWrapperRef.current.contains(target)) {
        setIsCalendarOpen(false)
      }
    }

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsCalendarOpen(false)
      }
    }

    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('touchstart', handlePointerDown)
    document.addEventListener('keydown', handleEscape)

    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('touchstart', handlePointerDown)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [isCalendarOpen])

  const handleDeleteClick = useCallback((id: string, type: 'feeding' | 'health') => {
    setDeleteTarget({ id, type })
  }, [])

  const handleDeleteConfirm = async () => {
    if (!deleteTarget || !selectedBabyId) return

    try {
      const encodedBabyId = encodeURIComponent(selectedBabyId)
      const endpoint = deleteTarget.type === 'feeding'
        ? `/api/feeding/${deleteTarget.id}?babyId=${encodedBabyId}`
        : `/api/health/${deleteTarget.id}?babyId=${encodedBabyId}`
      const response = await fetch(endpoint, { method: 'DELETE' })

      if (response.ok) {
        invalidateRequestCache(`timeline:${selectedBabyId}:`)
        invalidateRequestCache(buildTimelineDatesCacheKey(selectedBabyId))
        await fetchValidDates(selectedBabyId)
        await fetchRecordsForDate(selectedBabyId, currentDateStr)
        window.dispatchEvent(new CustomEvent('baby-feed:records-updated'))
      }
    } catch (error) {
      console.error('删除失败:', error)
    } finally {
      setDeleteTarget(null)
    }
  }

  const handleEditStart = useCallback((record: TimelineRecord) => {
    setEditError('')
    setDetails(null)
    setEditingRecord(record)
  }, [])

  const handleEditCancel = useCallback(() => {
    setEditError('')
    setEditingRecord(null)
  }, [])

  const handleEditSave = async (data: Record<string, unknown>) => {
    if (!editingRecord || !selectedBabyId) return

    setSaving(true)
    setEditError('')
    try {
      const isFeeding = editingRecord.recordType === 'feeding'
      const encodedBabyId = encodeURIComponent(selectedBabyId)
      const endpoint = isFeeding
        ? `/api/feeding/${editingRecord.id}?babyId=${encodedBabyId}`
        : `/api/health/${editingRecord.id}?babyId=${encodedBabyId}`

      const response = await fetch(endpoint, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      })

      if (response.ok) {
        setEditingRecord(null)
        invalidateRequestCache(`timeline:${selectedBabyId}:`)
        invalidateRequestCache(buildTimelineDatesCacheKey(selectedBabyId))
        await fetchValidDates(selectedBabyId)
        await fetchRecordsForDate(selectedBabyId, currentDateStr)
        window.dispatchEvent(new CustomEvent('baby-feed:records-updated'))
      } else {
        const err = await response.json()
        setEditError(err.error || '保存失败，请重试')
      }
    } catch (error) {
      console.error('更新失败:', error)
      setEditError('保存失败，请重试')
    } finally {
      setSaving(false)
    }
  }

  const goToPreviousDay = useCallback(() => {
    const previousDateStr = findAdjacentValidDate(validDates, currentDateStr, 'prev')
    if (!previousDateStr) {
      return
    }

    if (selectedBabyId) {
      prefetchDate(selectedBabyId, previousDateStr)
    }

    setCurrentDate(dateStringToBeijingDate(previousDateStr))
  }, [currentDateStr, prefetchDate, selectedBabyId, validDates])

  const goToNextDay = useCallback(() => {
    const nextDateStr = findAdjacentValidDate(validDates, currentDateStr, 'next')
    if (!nextDateStr) {
      return
    }

    if (selectedBabyId) {
      prefetchDate(selectedBabyId, nextDateStr)
    }

    setCurrentDate(dateStringToBeijingDate(nextDateStr))
  }, [currentDateStr, prefetchDate, selectedBabyId, validDates])

  const handleCalendarDateChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const nextDateStr = event.target.value
    if (!nextDateStr || nextDateStr === currentDateStr || !validDates.includes(nextDateStr)) {
      return
    }

    if (selectedBabyId) {
      prefetchAdjacentDates(selectedBabyId, nextDateStr)
    }

    setCurrentDate(dateStringToBeijingDate(nextDateStr))
    setIsCalendarOpen(false)
  }, [currentDateStr, prefetchAdjacentDates, selectedBabyId, validDates])

  const openCalendarPicker = useCallback(() => {
    const input = calendarInputRef.current as (HTMLInputElement & { showPicker?: () => void }) | null
    if (!input) {
      setIsCalendarOpen(true)
      return
    }

    if (typeof input.showPicker === 'function') {
      input.showPicker()
      return
    }

    setIsCalendarOpen(true)
  }, [])

  const formatDateLabel = (date: Date) => {
    const value = getBeijingDateStr(date)
    if (value === getBeijingDateStr(new Date())) return '今天'
    if (value === getBeijingDateStr(new Date(Date.now() - 86400000))) return '昨天'
    return new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: 'long', day: 'numeric', weekday: 'long' }).format(date)
  }

  const categoryCounts = useMemo(() => {
    const counts: Record<TimelineCategory, number> = {
      all: records.length,
      feeding: 0,
      sleep: 0,
      diaper: 0,
      health: 0,
    }
    for (const record of records) {
      counts[getRecordCategory(record)] += 1
    }
    return counts
  }, [records])

  const onDetails = useCallback((record: DetailRecord, date: string) => setDetails({ record, date }), [])
  const closeDetails = useCallback(() => setDetails(null), [])
  const intervalById = useMemo(() => timelineIntervals([...context, ...timelineContext(records)]), [context, records])
  const readOnly = babies.find(baby => baby.id === selectedBabyId)?.role === 'VIEWER'

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="animate-spin rounded-full h-12 w-12 border-4 border-brand-100 border-t-brand-500"></div>
      </div>
    )
  }

  if (babies.length === 0) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-8">
        <div className="text-center py-16">
          <h2 className="text-2xl font-bold text-foreground mb-2">还没有添加宝宝</h2>
          <p className="text-stone-600 mb-6">请先添加宝宝信息开始记录</p>
          <Link href="/settings" className="inline-flex items-center px-6 py-3 gradient-primary text-white rounded-button shadow-elevated hover:opacity-95 transition">
            添加宝宝
          </Link>
        </div>
      </div>
    )
  }

  const previousValidDate = findAdjacentValidDate(validDates, currentDateStr, 'prev')
  const nextValidDate = findAdjacentValidDate(validDates, currentDateStr, 'next')
  const categoryTabs: { key: TimelineCategory; label: string }[] = [
    { key: 'all', label: '全部' },
    { key: 'feeding', label: '喂养' },
    { key: 'sleep', label: '睡眠' },
    { key: 'diaper', label: '尿布' },
    { key: 'health', label: '健康' },
  ]

  return (
    <div className="max-w-4xl mx-auto px-3 sm:px-4 py-3.5 space-y-3.5">

      <div className="px-1 py-1">
        <div className="flex items-center justify-between gap-2">
          <button
            onClick={goToPreviousDay}
            onMouseEnter={() => {
              if (!selectedBabyId || !previousValidDate) return
              prefetchDate(selectedBabyId, previousValidDate)
            }}
            onFocus={() => {
              if (!selectedBabyId || !previousValidDate) return
              prefetchDate(selectedBabyId, previousValidDate)
            }}
            onTouchStart={() => {
              if (!selectedBabyId || !previousValidDate) return
              prefetchDate(selectedBabyId, previousValidDate)
            }}
            disabled={!previousValidDate}
            className={`mobile-touch-target inline-flex flex-shrink-0 items-center justify-center rounded-xl transition ${
              previousValidDate
                ? 'bg-orange-50/70 text-foreground hover:bg-orange-100/70'
                : 'cursor-not-allowed bg-stone-50 text-stone-300'
            }`}
          >
            <ChevronLeft size={22} />
          </button>
          <div ref={datePickerWrapperRef} className="relative min-w-0 flex-1 text-center">
            <div className="px-2 py-1">
              <h2 className="text-base font-bold text-foreground">{formatDateLabel(currentDate)}</h2>
              <button
                type="button"
                onClick={openCalendarPicker}
                className="mt-0.5 inline-flex rounded-lg px-2 py-0.5 text-xs text-stone-500 transition hover:bg-orange-50 hover:text-brand-600"
                aria-expanded={isCalendarOpen}
                aria-haspopup="dialog"
              >
                {currentDateStr.replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$1年$2月$3日')}
              </button>
              <input
                ref={calendarInputRef}
                type="date"
                value={currentDateStr}
                min={validDates[validDates.length - 1] || currentDateStr}
                max={validDates[0] || currentDateStr}
                onChange={handleCalendarDateChange}
                list="timeline-valid-dates"
                className="sr-only"
                tabIndex={-1}
                aria-hidden="true"
              />
            </div>

            {isCalendarOpen && (
              <div className="absolute left-1/2 top-full z-20 mt-2 w-full max-w-xs -translate-x-1/2 rounded-2xl border border-orange-100 bg-white p-3 text-left shadow-xl">
                <div className="mb-2">
                  <p className="text-sm font-semibold text-foreground">快捷切换日期</p>
                  <p className="mt-1 text-xs text-stone-500">只支持切换到已有记录的日期</p>
                </div>
                <input
                  type="date"
                  value={currentDateStr}
                  min={validDates[validDates.length - 1] || currentDateStr}
                  max={validDates[0] || currentDateStr}
                  onChange={handleCalendarDateChange}
                  list="timeline-valid-dates"
                  className="w-full rounded-xl border border-orange-200/80 bg-orange-50/40 px-3 py-2.5 text-sm text-foreground outline-none transition focus:border-brand-500 focus:bg-white"
                />
                <datalist id="timeline-valid-dates">
                  {validDates.map((dateStr) => (
                    <option key={dateStr} value={dateStr} />
                  ))}
                </datalist>
                <div className="mt-2 flex flex-wrap gap-2">
                  {validDates.slice(0, 6).map((dateStr) => (
                    <button
                      key={dateStr}
                      type="button"
                      onClick={() => {
                        if (dateStr === currentDateStr) {
                          setIsCalendarOpen(false)
                          return
                        }
                        if (selectedBabyId) {
                          prefetchAdjacentDates(selectedBabyId, dateStr)
                        }
                        setCurrentDate(dateStringToBeijingDate(dateStr))
                        setIsCalendarOpen(false)
                      }}
                      className={`rounded-full px-3 py-1.5 text-xs transition ${
                        dateStr === currentDateStr
                          ? 'bg-brand-500 text-white'
                          : 'bg-orange-50 text-stone-600 hover:bg-orange-100'
                      }`}
                    >
                      {formatDateLabel(dateStringToBeijingDate(dateStr))}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
          <button
            onClick={goToNextDay}
            onMouseEnter={() => {
              if (!selectedBabyId || !nextValidDate) return
              prefetchDate(selectedBabyId, nextValidDate)
            }}
            onFocus={() => {
              if (!selectedBabyId || !nextValidDate) return
              prefetchDate(selectedBabyId, nextValidDate)
            }}
            onTouchStart={() => {
              if (!selectedBabyId || !nextValidDate) return
              prefetchDate(selectedBabyId, nextValidDate)
            }}
            disabled={!nextValidDate}
            className={`mobile-touch-target inline-flex flex-shrink-0 items-center justify-center rounded-xl transition ${
              nextValidDate
                ? 'bg-orange-50/70 text-foreground hover:bg-orange-100/70'
                : 'cursor-not-allowed bg-stone-50 text-stone-300'
            }`}
          >
            <ChevronRight size={22} />
          </button>
        </div>
      </div>

      <div className="sticky top-[env(safe-area-inset-top,0px)] z-20 -mx-1 flex items-center gap-1.5 overflow-x-auto bg-[color:var(--surface-glass)] px-1 py-2 backdrop-blur-md md:top-14" aria-label="记录分类">
        {categoryTabs.map(tab => <button key={tab.key} type="button" aria-pressed={activeCategory === tab.key} onClick={() => setActiveCategory(tab.key)} className={`inline-flex min-h-10 shrink-0 items-center gap-1 rounded-full px-3 text-xs font-medium ${activeCategory === tab.key ? 'bg-brand-500 text-white' : 'bg-transparent text-foreground-muted'}`}><span>{tab.label}</span><span className="text-[10px] opacity-75">{(loadedCounts || categoryCounts)[tab.key]}</span></button>)}
        {isFetchingRecords && <span className="ml-auto shrink-0 text-xs text-foreground-muted">加载中…</span>}
      </div>
      {contextError && <p className="text-xs text-foreground-muted">{contextError}</p>}
      {selectedBabyId && <TimelineDayList key={`${selectedBabyId}:${currentDateStr}`} babyId={selectedBabyId} date={currentDateStr} records={records as DetailRecord[]} validDates={validDates} category={activeCategory} context={context} readOnly={readOnly} onDetails={onDetails} onEdit={record => handleEditStart(record as TimelineRecord)} onDelete={handleDeleteClick} fetchDay={fetchTimelineRecords} onCounts={setLoadedCounts}/>}
      {details && <TimelineRecordDetails record={details.record} date={details.date} interval={intervalById.get(details.record.id)} readOnly={readOnly} onClose={closeDetails} onEdit={() => handleEditStart(details.record as TimelineRecord)}/>}

      {deleteTarget && (
        <DeleteConfirmDialog onConfirm={handleDeleteConfirm} onCancel={() => setDeleteTarget(null)} />
      )}

      {editingRecord && (
        <TimelineEditRecordModal record={editingRecord} onSave={handleEditSave} onCancel={handleEditCancel} saving={saving} errorMessage={editError} />
      )}
    </div>
  )
}
