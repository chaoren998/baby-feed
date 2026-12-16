'use client'
import { measure, originOf, sideText, timeLabel, type BreastClock } from './record-composer/breast-clock'
import { dayText, localOf } from './RecordClock'
import { useRouter } from 'next/navigation'
import { latestCareTimes } from '@/lib/recent-care'
import type { PreloadedDashboardData } from '@/lib/server-dashboard'

import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import {
  formatBeijingTime,
  getBeijingToday,
  extractDateStr,
  calculateBeijingAge,
  formatDurationChinese,
} from '@/lib/time'
import { buildSleepCycleDays, findActiveOngoingSleep, type ActiveOngoingSleep } from '@/lib/sleep-trend'
import type { PrimaryToothCode } from '@/lib/tooth-eruptions'
import { invalidateRequestCache } from '@/lib/client-request-cache'
import Link from 'next/link'
import {
  Baby as BabyIcon,
  PlusCircle,
  Droplets,
  Milk,
  Pill,
  Scale,
  Thermometer,
  ChevronRight,
  Ruler,
  ClipboardList,
  Moon,
  Utensils,
  SlidersHorizontal,
} from 'lucide-react'
import { getRecordIcon, getRecordTitle } from '@/lib/record-display'
import type { DisplayRecord } from '@/lib/record-display'
import { useRecordComposer } from '@/components/RecordComposerProvider'
import { getQuickRecordMeta, type RecordTypeMeta } from '@/components/record-composer/record-types'
import { DEFAULT_QUICK_RECORD_KEYS, type QuickRecordKey } from '@/lib/quick-records'

interface Baby {
  role?:string
  id: string
  name: string
  birthDate: string
  gender: string
}

interface FeedingRecord {
  id: string
  type: string
  startTime: string
  leftBreastDuration?: number | null
  rightBreastDuration?: number | null
  breastMilkAmount?: number | null
  formulaAmount?: number | null
  solidFoodName?: string | null
  solidFoodAmount?: string | null
  adGiven?: boolean | null
  notes?: string | null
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
  adGiven?: boolean | null
  vitaminDGiven?: boolean | null
  customName?: string | null
  sleepStartTime?: string | null
  sleepEndTime?: string | null
  sleepQuality?: string | null
  toothEruptions?: { toothCode: PrimaryToothCode }[]
  notes?: string | null
  recordType: 'health'
}

interface DailyStats {
  breastFeedingCount: number
  totalBreastDuration: number
  breastBottleCount: number
  totalBreastMilkAmount: number
  formulaCount: number
  totalFormulaAmount: number
  solidFoodCount: number
  adGiven: boolean
  vitaminDGiven: boolean
  weight?: number
  height?: number
  temperature?: number
  peeCount: number
  poopCount: number
  sleepDurationMinutes: number
  nightSleepMinutes: number
  daytimeSleepMinutes: number
  sleepCount: number
  ongoingSleep: ActiveOngoingSleep | null
  diaperCount: number
}

interface DashboardMemo {
  id: string
  title: string
  content: string | null
  scheduledAt: string
  completed: boolean
  completedAt: string | null
}

interface Props {
  recentCare?: PreloadedDashboardData['recentCare']
  selectedBabyId?: string | null
  onSelectBaby?: (id: string | null) => void
  initialBabies?: Baby[]
  initialTodayRecords?: FeedingRecord[]
  initialTodayHealthRecords?: HealthRecord[]
  initialRecentMemos?: DashboardMemo[]
  initialQuickRecordKeys?: QuickRecordKey[]
}

const EMPTY_RECENT_CARE: NonNullable<PreloadedDashboardData['recentCare']> = {}

const quickRecordToneClasses: Record<RecordTypeMeta['tone'], { button: string; icon: string; text: string }> = {
  pink: { button: 'border-pink-100/60 from-pink-50 to-pink-100/80 focus-visible:ring-pink-500', icon: 'text-pink-500', text: 'text-pink-700' },
  blue: { button: 'border-brand-100/60 from-brand-50 to-brand-100/80 focus-visible:ring-brand-500', icon: 'text-brand-500', text: 'text-brand-700' },
  amber: { button: 'border-amber-100/60 from-amber-50 to-amber-100/80 focus-visible:ring-amber-500', icon: 'text-amber-500', text: 'text-amber-700' },
  plum: { button: 'border-plum-100/60 from-plum-50 to-plum-100/80 focus-visible:ring-plum-500', icon: 'text-plum-500', text: 'text-plum-700' },
  orange: { button: 'border-orange-100/60 from-orange-50 to-orange-100/80 focus-visible:ring-orange-500', icon: 'text-orange-500', text: 'text-orange-700' },
  emerald: { button: 'border-green-100/60 from-green-50 to-green-100/80 focus-visible:ring-emerald-500', icon: 'text-emerald-500', text: 'text-green-700' },
  red: { button: 'border-red-100/60 from-red-50 to-red-100/80 focus-visible:ring-red-500', icon: 'text-red-500', text: 'text-red-700' },
  teal: { button: 'border-sage-100/60 from-sage-50 to-sage-100/80 focus-visible:ring-brand-500', icon: 'text-sage-500', text: 'text-sage-700' },
  indigo: { button: 'border-clay-100/60 from-clay-50 to-clay-100/80 focus-visible:ring-brand-500', icon: 'text-clay-500', text: 'text-clay-700' },
}

function buildDailyStats(feedingData: FeedingRecord[], healthData: HealthRecord[]): DailyStats {
  const latestWeightRecord = healthData.find(r => r.type === 'WEIGHT' && typeof r.weight === 'number')
  const latestHeightRecord = healthData.find(r => r.type === 'HEIGHT' && typeof r.height === 'number')
  const latestTemperatureRecord = healthData.find(r => r.type === 'TEMPERATURE' && typeof r.temperature === 'number')
  const todayStr = getBeijingToday()

  const sleepRecords = healthData
    .filter((record): record is HealthRecord & { sleepStartTime: string } => record.type === 'SLEEP' && Boolean(record.sleepStartTime))
    .map((record) => ({
      id: record.id,
      startTime: record.sleepStartTime,
      endTime: record.sleepEndTime ?? null,
      quality: record.sleepQuality ?? null,
      notes: record.notes ?? null,
    }))
  // 与统计页同口径：昨夜整段夜睡 + 今天白天小睡（醒来日）
  const todayCycle = buildSleepCycleDays(sleepRecords.filter(record => record.endTime))
    .find(day => day.date === todayStr) ?? null
  const sleepDurationMinutes = todayCycle?.totalMinutes ?? 0
  const sleepCount = todayCycle?.sleepCount ?? 0
  const nightSleepMinutes = todayCycle?.nightMinutes ?? 0
  const daytimeSleepMinutes = todayCycle?.daytimeMinutes ?? 0
  const ongoingSleep = findActiveOngoingSleep(sleepRecords)

  return {
    breastFeedingCount: feedingData.filter(r => r.type === 'BREAST_MILK').length,
    totalBreastDuration: feedingData
      .filter(r => r.type === 'BREAST_MILK')
      .reduce((sum, r) => sum + (r.leftBreastDuration || 0) + (r.rightBreastDuration || 0), 0),
    breastBottleCount: feedingData.filter(r => r.type === 'BREAST_MILK_BOTTLE').length,
    totalBreastMilkAmount: feedingData
      .filter(r => r.type === 'BREAST_MILK_BOTTLE')
      .reduce((sum, r) => sum + (r.breastMilkAmount || 0), 0),
    formulaCount: feedingData.filter(r => r.type === 'FORMULA').length,
    totalFormulaAmount: feedingData
      .filter(r => r.type === 'FORMULA')
      .reduce((sum, r) => sum + (r.formulaAmount || 0), 0),
    solidFoodCount: feedingData.filter(r => r.type === 'SOLID_FOOD').length,
    adGiven: healthData.some(r => r.type === 'AD_VITAMIN' && r.adGiven),
    vitaminDGiven: healthData.some(r => r.type === 'AD_VITAMIN' && r.vitaminDGiven),
    weight: latestWeightRecord?.weight ?? undefined,
    height: latestHeightRecord?.height ?? undefined,
    temperature: latestTemperatureRecord?.temperature ?? undefined,
    peeCount: healthData.filter(r => r.type === 'DIAPER' && (r.diaperType === 'PEE' || r.diaperType === 'BOTH')).length,
    poopCount: healthData.filter(r => r.type === 'DIAPER' && (r.diaperType === 'POOP' || r.diaperType === 'BOTH')).length,
    sleepDurationMinutes,
    sleepCount,
    nightSleepMinutes,
    daytimeSleepMinutes,
    ongoingSleep,
    diaperCount: healthData.filter(record => record.type === 'DIAPER').length,
  }
}

function getDashboardSleepDisplayTime(record: HealthRecord, todayStr: string): string {
  if (record.type !== 'SLEEP' || !record.sleepStartTime) {
    return record.recordedAt
  }
  if (extractDateStr(record.sleepStartTime) === todayStr) {
    return record.sleepStartTime
  }
  return record.sleepEndTime ?? record.sleepStartTime
}

function getBeijingDateDiffDays(targetIso: string, todayStr: string): number {
  const targetDateStr = extractDateStr(targetIso)
  const [ty, tm, td] = targetDateStr.split('-').map(Number)
  const [cy, cm, cd] = todayStr.split('-').map(Number)
  if (!ty || !cy) return 0
  const targetUtc = Date.UTC(ty, tm - 1, td)
  const currentUtc = Date.UTC(cy, cm - 1, cd)
  return Math.round((targetUtc - currentUtc) / (24 * 60 * 60 * 1000))
}

function BreastStatus({timer}: {timer: BreastClock}) {
  const [now,setNow] = useState(Date.now)
  useEffect(()=>{
    setNow(Date.now())
    if(timer.pausedAt!=null)return
    const id=window.setInterval(()=>setNow(Date.now()),1000)
    return ()=>window.clearInterval(id)
  },[timer])
  return <span className="ml-auto text-sm font-semibold tabular-nums">{timeLabel(measure(timer,now).total)}</span>
}

export default function Dashboard({
  recentCare: initialRecentCare=EMPTY_RECENT_CARE,
  selectedBabyId,
  onSelectBaby,
  initialBabies = [],
  initialTodayRecords = [],
  initialTodayHealthRecords = [],
  initialRecentMemos = [],
  initialQuickRecordKeys = [...DEFAULT_QUICK_RECORD_KEYS],
}: Props) {
  const { openComposer, openFinishSleep, activeTimers } = useRecordComposer()
  const [babies, setBabies] = useState<Baby[]>(initialBabies)
  const [internalSelectedBabyId, setInternalSelectedBabyId] = useState<string | null>(
    selectedBabyId ?? initialBabies[0]?.id ?? null
  )
  const [recentCare, setRecentCare] = useState(initialRecentCare)
  const [todayRecords, setTodayRecords] = useState<FeedingRecord[]>(initialTodayRecords)
  const [todayHealthRecords, setTodayHealthRecords] = useState<HealthRecord[]>(initialTodayHealthRecords)
  const [stats, setStats] = useState<DailyStats | null>(
    initialTodayRecords.length > 0 || initialTodayHealthRecords.length > 0
      ? buildDailyStats(initialTodayRecords, initialTodayHealthRecords)
      : null,
  )
  const [loading, setLoading] = useState(initialBabies.length === 0)
  const [nowMs, setNowMs] = useState<number | null>(null)
  const [freshFetch] = useState(() => {
    if (typeof window !== 'undefined') {
      const savedTs = window.sessionStorage.getItem('record_saved_ts')
      if (savedTs && Date.now() - Number(savedTs) < 10000) {
        return true
      }
    }
    return false
  })
  const preloadedBabyIdRef = useRef<string | null>(selectedBabyId ?? initialBabies[0]?.id ?? null)

  const resolvedSelectedBabyId = onSelectBaby
    ? (selectedBabyId ?? internalSelectedBabyId)
    : internalSelectedBabyId
  const initialDataDate = useRef(getBeijingToday())
  const hasInitialTodayData = !freshFetch && initialDataDate.current === getBeijingToday() && (initialTodayRecords.length > 0 || initialTodayHealthRecords.length > 0)

  const router = useRouter()
  const [todayDate, setTodayDate] = useState(getBeijingToday)
  useEffect(() => {
    const refreshTime = () => {setNowMs(Date.now()); setTodayDate(getBeijingToday())}
    refreshTime()
    const timer = window.setInterval(refreshTime, 10_000)
    document.addEventListener('visibilitychange', refreshTime)
    return () => {window.clearInterval(timer); document.removeEventListener('visibilitychange', refreshTime)}
  }, [])
  useEffect(() => {setRecentCare(initialRecentCare)}, [initialRecentCare])
  useEffect(() => {
    if (!resolvedSelectedBabyId) return
    const controller = new AbortController()
    const load = async () => {
      try {
        const [feeding, health] = await Promise.all([
          fetch(`/api/feeding?babyId=${encodeURIComponent(resolvedSelectedBabyId)}`, {signal: controller.signal,cache:'no-store'}),
          fetch(`/api/health?babyId=${encodeURIComponent(resolvedSelectedBabyId)}`, {signal: controller.signal,cache:'no-store'}),
        ])
        if (!feeding.ok || !health.ok) return
        const [feedRows, healthRows] = await Promise.all([feeding.json(),health.json()])
        if (!controller.signal.aborted && Array.isArray(feedRows) && Array.isArray(healthRows)) setRecentCare(latestCareTimes(feedRows,healthRows))
      } catch (error) {if (!(error instanceof Error && error.name === 'AbortError')) console.error('刷新最近照护时间失败:',error)}
    }
    void load()
    window.addEventListener('baby-feed:records-updated',load)
    return () => {controller.abort(); window.removeEventListener('baby-feed:records-updated',load)}
  }, [resolvedSelectedBabyId, todayDate])

  const openQuickRecord = (key: QuickRecordKey) => {
    if (key === 'GROUP_FEEDING') {
      openComposer(null, { scope: 'feeding' })
      return
    }
    if (key === 'GROUP_HEALTH') {
      openComposer(null, { scope: 'health' })
      return
    }
    openComposer(key === 'GROUP_MEMO' ? 'MEMO' : key, { patch: { babyId: resolvedSelectedBabyId || '' } })
  }

  // If a record was just saved, invalidate cache to ensure fresh API responses
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const savedTs = window.sessionStorage.getItem('record_saved_ts')
      if (savedTs && Date.now() - Number(savedTs) < 10000) {
        invalidateRequestCache()
      }
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const handleSelectBaby = useCallback((id: string | null) => {
    if (onSelectBaby) {
      onSelectBaby(id)
      return
    }
    setInternalSelectedBabyId(id)
  }, [onSelectBaby])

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
        if (data.length > 0 && !resolvedSelectedBabyId) {
          handleSelectBaby(data[0].id)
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
  }, [resolvedSelectedBabyId, handleSelectBaby])

  const fetchTodayData = useCallback(async () => {
    if (!resolvedSelectedBabyId) return

    if (hasInitialTodayData && resolvedSelectedBabyId === preloadedBabyIdRef.current) {
      setTodayRecords(initialTodayRecords)
      setTodayHealthRecords(initialTodayHealthRecords)
      setStats(buildDailyStats(initialTodayRecords, initialTodayHealthRecords))
      return
    }

    try {
      const today = getBeijingToday()

      const [feedingResponse, healthResponse] = await Promise.all([
        fetch(`/api/feeding?babyId=${resolvedSelectedBabyId}&date=${today}`),
        fetch(`/api/health?babyId=${resolvedSelectedBabyId}&date=${today}`),
      ])

      const feedingDataRaw = feedingResponse.ok ? await feedingResponse.json() : []
      const feedingData: FeedingRecord[] = Array.isArray(feedingDataRaw)
        ? feedingDataRaw.map(r => ({ ...r, recordType: 'feeding' as const }))
        : []
      const healthDataRaw = healthResponse.ok ? await healthResponse.json() : []
      const healthData: HealthRecord[] = Array.isArray(healthDataRaw)
        ? healthDataRaw.map(r => ({ ...r, recordType: 'health' as const }))
        : []

      setTodayRecords(feedingData)
      setTodayHealthRecords(healthData)
      setStats(buildDailyStats(feedingData, healthData))
    } catch (error) {
      console.error('获取今日数据失败:', error)
    }
  }, [resolvedSelectedBabyId, hasInitialTodayData, initialTodayHealthRecords, initialTodayRecords, todayDate])

  useEffect(() => {
    if (initialBabies.length > 0) {
      setBabies(initialBabies)
      setLoading(false)
      if (!resolvedSelectedBabyId) {
        handleSelectBaby(initialBabies[0].id)
      }
      return
    }

    fetchBabies()
  }, [fetchBabies, handleSelectBaby, initialBabies, resolvedSelectedBabyId])

  useEffect(() => {
    fetchTodayData()
  }, [fetchTodayData])

  useEffect(() => {
    if (!resolvedSelectedBabyId) return
    const handleRecordsUpdated = async () => {
      try {
        const today = getBeijingToday()
        const [feedingResponse, healthResponse] = await Promise.all([
          fetch(`/api/feeding?babyId=${resolvedSelectedBabyId}&date=${today}`),
          fetch(`/api/health?babyId=${resolvedSelectedBabyId}&date=${today}`),
        ])
        const feedingDataRaw = feedingResponse.ok ? await feedingResponse.json() : []
        const feedingData: FeedingRecord[] = Array.isArray(feedingDataRaw)
          ? feedingDataRaw.map(r => ({ ...r, recordType: 'feeding' as const }))
          : []
        const healthDataRaw = healthResponse.ok ? await healthResponse.json() : []
        const healthData: HealthRecord[] = Array.isArray(healthDataRaw)
          ? healthDataRaw.map(r => ({ ...r, recordType: 'health' as const }))
          : []
        setTodayRecords(feedingData)
        setTodayHealthRecords(healthData)
        setStats(buildDailyStats(feedingData, healthData))
      } catch (error) {
        console.error('刷新今日数据失败:', error)
      }
    }
    window.addEventListener('baby-feed:records-updated', handleRecordsUpdated)
    return () => window.removeEventListener('baby-feed:records-updated', handleRecordsUpdated)
  }, [resolvedSelectedBabyId])

  const sortedTodayRecords = useMemo(() => {
    const todayStr = getBeijingToday()
    return [...todayRecords, ...todayHealthRecords]
      .sort((a, b) => {
        const getTime = (rec: typeof a) => {
          if (rec.recordType === 'feeding') return new Date(rec.startTime).getTime()
          const hr = rec as HealthRecord
          return new Date(getDashboardSleepDisplayTime(hr, todayStr)).getTime()
        }
        return getTime(b) - getTime(a)
      })
  }, [todayRecords, todayHealthRecords])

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
          <BabyIcon size={64} className="mx-auto text-foreground-subtle mb-4" />
          <h2 className="text-2xl font-bold text-foreground mb-2">还没有添加宝宝</h2>
          <p className="text-foreground-soft mb-6">请先添加宝宝信息开始记录</p>
          <Link
            href="/settings"
            className="inline-flex items-center px-6 py-3 gradient-primary text-white rounded-button shadow-elevated hover:opacity-90 transition"
          >
            <PlusCircle size={20} className="mr-2" />
            添加宝宝
          </Link>
        </div>
      </div>
    )
  }

  const selectedBaby = babies.find(b => b.id === resolvedSelectedBabyId)
  const todayDateStr = todayDate

  const breast=activeTimers.breast?.babyId===resolvedSelectedBabyId ? activeTimers.breast : null
  const sleepTimer=activeTimers.sleep
  const sleep = sleepTimer?.babyId === resolvedSelectedBabyId && sleepTimer.recordId
    ? { id: sleepTimer.recordId, startTime: new Date(sleepTimer.startedAt).toISOString() }
    : stats?.ongoingSleep
  const readOnly=selectedBaby?.role==='VIEWER'
  const stamp=(iso?:string)=>{
    if(!iso)return ''
    const d=localOf(Date.parse(iso)).slice(0,10)
    return (d===todayDateStr?'':dayText(d)+' ')+formatBeijingTime(iso)
  }
  // 进行中的这一觉单独累计，保存醒来时刻后由已结束的记录接替。
  const liveSleepMinutes = sleep && nowMs
    ? Math.max(0, Math.floor((nowMs - Date.parse(sleep.startTime)) / 60000)) : 0
  const sleepCount = (stats?.sleepCount ?? 0) + (sleep ? 1 : 0)
  const sleepMinutes = (stats?.sleepDurationMinutes ?? 0) + liveSleepMinutes
  const since = (iso: string, compact = false) => {
    if (!nowMs) return ''
    const minutes = Math.max(0, Math.floor((nowMs - Date.parse(iso)) / 60000))
    if (minutes === 0) return '刚刚'
    if (minutes >= 1440) {
      const hours = Math.floor(minutes % 1440 / 60)
      return `${Math.floor(minutes / 1440)}天${hours ? hours + '小时' : ''}前`
    }
    return formatDurationChinese(minutes, compact && minutes >= 60) + '前'
  }
  const lastTime = (iso?: string, label = '上次') => (
    <div className="mt-auto pt-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-1 gap-y-0.5 border-t border-border-soft pt-2 text-[11px] leading-4 tabular-nums text-foreground-muted">
        {iso ? <>
          <time dateTime={iso} className="whitespace-nowrap">{localOf(Date.parse(iso)).slice(0, 10) === todayDateStr ? `${label} ${stamp(iso)}` : `${stamp(iso)}${label === '醒来' ? ' 醒' : ''}`}</time>
          <span className="whitespace-nowrap font-semibold text-foreground-soft">{since(iso, true)}</span>
        </> : <span>暂无记录</span>}
      </div>
    </div>
  )
  const breastCount = (stats?.breastFeedingCount ?? 0) + (stats?.breastBottleCount ?? 0)
  const count = (value: number) => <span className="inline-flex items-baseline gap-0.5 whitespace-nowrap text-2xl font-extrabold leading-tight text-foreground tabular-nums">{value}<span className="text-xs font-semibold text-foreground-muted">次</span></span>
  const cardClass = 'flex min-w-0 flex-col rounded-card border border-orange-100/80 bg-white p-3 shadow-card'
  const cardTitle = (title: string, icon: React.ReactNode, color: string) => (
    <div className="mb-1 flex items-center justify-between">
      <span className={`inline-flex items-center gap-1 text-xs font-semibold ${color}`}>{icon}{title}</span>
      <span className="text-[11px] text-foreground-muted">今日</span>
    </div>
  )

  return (
    <div className="max-w-4xl mx-auto px-3 sm:px-4 py-3.5 space-y-3.5">

      {selectedBaby && (
        <div className="dashboard-hero rounded-card p-4 shadow-card border border-orange-100/90">
          <div className="flex items-center gap-3">
            <div className="baby-avatar w-12 h-12 sm:w-13 sm:h-13 rounded-2xl flex items-center justify-center flex-shrink-0 shadow-sm border border-white/80">
              <BabyIcon size={24} className="text-brand-600 sm:hidden" />
              <BabyIcon size={26} className="text-brand-600 hidden sm:block" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg sm:text-xl font-bold text-foreground truncate">{selectedBaby.name}</h2>
                <span className="shrink-0 text-[11px] font-medium text-amber-800/70 bg-amber-50/90 border border-amber-200/60 px-2 py-0.5 rounded-full">
                  {todayDateStr.slice(5).replace('-', '月')}日
                </span>
              </div>
              <p className="text-xs sm:text-sm text-stone-500 whitespace-nowrap overflow-hidden text-ellipsis mt-0.5">
                {calculateBeijingAge(selectedBaby.birthDate, todayDateStr)} · {extractDateStr(selectedBaby.birthDate).replace(/-/g, '.')}出生
              </p>
            </div>
          </div>

          {babies.length > 1 && (
            <div className="mt-3 pt-2.5 border-t border-orange-100/80 flex items-center gap-1.5 overflow-x-auto mobile-scroll-row">
              <span className="text-[11px] text-stone-400 shrink-0 mr-0.5">切换宝宝:</span>
              {babies.map((baby) => {
                const isSelected = baby.id === resolvedSelectedBabyId
                return (
                  <button
                    key={baby.id}
                    type="button"
                    onClick={async () => {
                      if(isSelected)return
                      const r=await fetch('/api/user/profile',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({activeBabyId:baby.id})})
                      if(r.ok)window.location.reload()
                    }}
                    className={`shrink-0 px-2.5 py-1 rounded-full text-xs font-medium transition ${
                      isSelected
                        ? 'bg-brand-500 text-white shadow-sm'
                        : 'bg-white/90 text-stone-600 border border-orange-100 hover:bg-orange-50'
                    }`}
                  >
                    {baby.name}
                  </button>
                )
              })}
            </div>
          )}

          {readOnly&&<p className="mt-2 text-xs text-foreground-muted">当前宝宝仅可查看</p>}
          {sleep&&resolvedSelectedBabyId&&<div className="mt-2.5 flex items-center justify-between gap-1 rounded-button border border-plum-200/70 bg-plum-50 px-2.5 text-xs font-medium text-plum-700">
            <button type="button" disabled={readOnly} className="inline-flex min-h-11 min-w-0 flex-1 items-center gap-1.5 bg-transparent text-left text-inherit" onClick={()=>openComposer('SLEEP',{patch:{babyId:resolvedSelectedBabyId}})}><Moon size={15} className="shrink-0"/><span>正在睡觉 · {stamp(sleep.startTime)} 入睡 · 已睡{formatDurationChinese(liveSleepMinutes,true)}</span></button>
            {!readOnly&&<button type="button" className="my-1 min-h-9 rounded-full bg-plum-600 px-3 font-semibold text-white" onClick={()=>openFinishSleep({recordId:sleep.id,babyId:resolvedSelectedBabyId,startTime:sleep.startTime})}>醒了</button>}
          </div>}
          {breast && (
            <button type="button" className="mt-2 flex min-h-11 w-full flex-wrap items-center gap-1.5 rounded-button border border-pink-200 bg-pink-50 px-3 text-xs font-medium text-pink-700" onClick={()=>openComposer('BREAST_MILK',{patch:{babyId:breast.babyId}})}>
              <Droplets size={15}/>
              {breast.pausedAt!=null?'亲喂已暂停':'正在亲喂'} · {sideText(breast.side)} · {stamp(new Date(originOf(breast)).toISOString())} 开始
              <BreastStatus timer={breast}/><ChevronRight size={15}/>
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4" role="group" aria-label="今日照护统计">
        <section className={cardClass} aria-label="母乳">
          {cardTitle('母乳', <Droplets size={15} className="text-pink-500" />, 'text-pink-600')}
          <div>{count(breastCount)}</div>
          <div className="mt-1 text-[11px] leading-4 text-foreground-muted tabular-nums">
            <p>亲喂 {stats?.breastFeedingCount ?? 0}次 · {stats?.totalBreastDuration ?? 0}分钟</p>
            {(stats?.breastBottleCount ?? 0) > 0 && <p>瓶喂 {stats?.breastBottleCount}次 · {stats?.totalBreastMilkAmount}ml</p>}
          </div>
          {lastTime(recentCare.breast)}
        </section>
        <section className={cardClass} aria-label="奶粉">
          {cardTitle('奶粉', <Milk size={15} className="text-sage-500" />, 'text-sage-600')}
          <div>{count(stats?.formulaCount ?? 0)}</div>
          <p className="mt-1 text-[11px] leading-4 text-foreground-muted tabular-nums">共 {stats?.totalFormulaAmount ?? 0}ml</p>
          {lastTime(recentCare.formula)}
        </section>
        <section className={cardClass} aria-label="睡眠">
          {cardTitle('睡眠', <Moon size={15} className="text-plum-500" />, 'text-plum-600')}
          <div className="flex flex-wrap items-baseline gap-x-2">{count(sleepCount)}<span className="text-xs font-medium text-foreground-soft tabular-nums">共 {formatDurationChinese(sleepMinutes, true)}</span></div>
          <p className="mt-1 flex flex-wrap gap-x-1.5 text-[11px] leading-4 text-foreground-muted tabular-nums">{sleep ? <span className="font-medium text-plum-600">含 1 次进行中</span> : <><span>昨夜 {stats?.nightSleepMinutes ? formatDurationChinese(stats.nightSleepMinutes, true) : '—'}</span><span>小睡 {stats?.daytimeSleepMinutes ? formatDurationChinese(stats.daytimeSleepMinutes, true) : '—'}</span></>}
          </p>
          {lastTime(recentCare.wake, '醒来')}
        </section>
        <section className={cardClass} aria-label="尿布">
          {cardTitle('尿布', <BabyIcon size={15} className="text-amber-500" />, 'text-amber-600')}
          <div className="flex flex-wrap items-baseline gap-x-2.5 text-xs text-foreground-soft">
            <span className="whitespace-nowrap">大便 {count(stats?.poopCount ?? 0)}</span>
            <span className="whitespace-nowrap">小便 {count(stats?.peeCount ?? 0)}</span>
          </div>
          <p className="mt-1 text-[11px] leading-4 text-foreground-muted">共换 {stats?.diaperCount ?? 0} 片</p>
          {lastTime(recentCare.diaper)}
        </section>
      </div>

      <div className="bg-white rounded-card px-3.5 py-2.5 shadow-card border border-orange-100/80 flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-stone-500 mr-0.5">
          <Pill size={14} className="text-orange-500" />
          营养与体征
        </span>
        <span
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold border ${
            stats?.adGiven
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
              : 'bg-stone-50 text-stone-500 border-stone-200/80'
          }`}
        >
          AD {stats?.adGiven ? '已补' : '未记录'}
        </span>
        <span
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold border ${
            stats?.vitaminDGiven
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
              : 'bg-stone-50 text-stone-500 border-stone-200/80'
          }`}
        >
          维D {stats?.vitaminDGiven ? '已补' : '未记录'}
        </span>
        {(stats?.solidFoodCount || 0) > 0 && (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200/80">
            <Utensils size={12} className="text-amber-600" />
            辅食 {stats?.solidFoodCount}次
          </span>
        )}
        {stats?.temperature && (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-red-50 text-red-700 border border-red-200/70">
            <Thermometer size={12} className="text-red-500" />
            体温 {stats.temperature}°C
          </span>
        )}
        {stats?.weight && (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/70">
            <Scale size={12} className="text-emerald-600" />
            体重 {stats.weight}kg
          </span>
        )}
        {stats?.height && (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-sage-50 text-sage-700 border border-sage-200/70">
            <Ruler size={12} className="text-sage-600" />
            身高 {stats.height}cm
          </span>
        )}
      </div>

      {/* 近3天备忘提醒 - 紧凑控件 */}
      {initialRecentMemos.length > 0 && (
        <div className="bg-white rounded-card p-3 shadow-card border border-orange-100/80">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-1.5">
              <ClipboardList size={14} className="text-brand-500" />
              <h3 className="text-xs font-semibold text-stone-600">近期备忘</h3>
            </div>
            <Link href="/stats?tab=memos" className="text-[11px] font-medium text-brand-600 hover:text-brand-500 transition">
              查看全部
            </Link>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {initialRecentMemos.map(memo => {
              const diffDays = getBeijingDateDiffDays(memo.scheduledAt, todayDateStr)
              const isOverdue = diffDays < 0
              const isToday = diffDays === 0

              let badgeText: string
              let containerClass: string
              if (isOverdue) {
                badgeText = `逾期${Math.abs(diffDays)}天`
                containerClass = 'bg-red-50 border-red-100'
              } else if (isToday) {
                badgeText = '今天到期'
                containerClass = 'bg-amber-50 border-amber-200/70'
              } else {
                badgeText = `${diffDays}天后`
                containerClass = 'bg-orange-50/70 border-orange-100'
              }

              return (
                <div key={memo.id} className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border ${containerClass}`}>
                  <span className="text-xs text-foreground truncate max-w-[9rem]">{memo.title}</span>
                  <span className={`shrink-0 text-[10px] font-bold ${isOverdue ? 'text-red-600' : isToday ? 'text-amber-700' : 'text-brand-600'}`}>
                    {badgeText}
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      )}

      <div className="bg-white rounded-card p-3.5 shadow-card border border-orange-100/80">
        <div className="flex items-center justify-between mb-2.5">
          <h3 className="text-sm font-bold text-foreground">快捷记录</h3>
          <Link
            href="/settings/quick-records"
            className="inline-flex items-center gap-1 text-xs font-medium text-stone-400 hover:text-brand-600 transition"
          >
            <SlidersHorizontal size={12} />
            自定义
          </Link>
        </div>
        <div className="grid grid-cols-4 gap-2">
          {initialQuickRecordKeys.map(key => {
            const item = getQuickRecordMeta(key)
            const tone = quickRecordToneClasses[item.tone]
            const Icon = item.icon
            return (
              <button
                key={key}
                type="button"
                disabled={readOnly} onClick={() => openQuickRecord(key)}
                aria-label={`添加${item.label}记录`}
                className={`flex w-full flex-col items-center rounded-button border bg-gradient-to-b py-2.5 transition hover:shadow-pressed active:scale-95 focus-visible:outline-none focus-visible:ring-2 ${tone.button}`}
              >
                <span className="mb-1"><Icon size={20} className={tone.icon} /></span>
                <span className={`max-w-full truncate px-1 text-[11px] font-semibold ${tone.text}`}>{item.label}</span>
              </button>
            )
          })}
        </div>
      </div>

      <div className="bg-white rounded-card p-3.5 shadow-card border border-orange-100/80">
        <div className="flex items-center justify-between mb-2.5">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-bold text-foreground">今日记录</h3>
            <span className="text-[11px] font-medium text-stone-400 bg-orange-50/80 px-2 py-0.5 rounded-full">
              共 {sortedTodayRecords.length} 条
            </span>
          </div>
          <Link href="/timeline" className="text-xs font-semibold text-brand-600 hover:text-brand-500 flex items-center">
            时间轴 <ChevronRight size={15} />
          </Link>
        </div>

        {todayRecords.length === 0 && todayHealthRecords.length === 0 ? (
          <div className="text-center py-7 text-stone-500">
            <p className="text-sm font-medium text-stone-600">今天还没有记录</p>
            <p className="text-xs text-stone-400 mt-1">点击上方快捷按钮，3秒完成一次记录</p>
          </div>
        ) : (
          <div className="divide-y divide-orange-100/60">
            {sortedTodayRecords
              .map((record) => {
                const time = record.recordType === 'feeding'
                  ? (record as FeedingRecord).startTime
                  : getDashboardSleepDisplayTime(record as HealthRecord, todayDateStr)

                return (
                  <div
                    key={record.id}
                    className="flex items-center gap-2.5 py-2.5 first:pt-1 last:pb-1"
                  >
                    <span className="w-11 shrink-0 font-mono text-xs font-semibold text-clay-700 tabular-nums">
                      {formatBeijingTime(time)}
                    </span>
                    <div className="w-7 h-7 rounded-full bg-orange-50/90 border border-orange-100/80 flex items-center justify-center flex-shrink-0">
                      {getRecordIcon(record.type)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-sm font-medium leading-5 text-foreground">
                        {getRecordTitle(record as DisplayRecord)}
                      </p>
                      {record.notes && (
                        <p className="text-xs text-stone-400 truncate mt-0.5">{record.notes}</p>
                      )}
                    </div>
                  </div>
                )
              })}
          </div>
        )}
      </div>
    </div>
  )
}
