'use client'
import { dayText } from './RecordClock'
import { measure, timeLabel, type BreastClock } from './record-composer/breast-clock'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { useSession } from 'next-auth/react'
import {
  ArrowLeft,
  Check,
  Loader2,
  Moon,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react'
import AdaptiveDialog from '@/components/AdaptiveDialog'
import RecordComposerEditor from '@/components/record-composer/RecordComposerEditor'
import { getBeijingNow, getBeijingToday, toBeijingDatetimeLocal, toBeijingISO } from '@/lib/time'
import { invalidateRecordRelatedCaches } from '@/lib/cache-helpers'
import { findActiveOngoingSleep } from '@/lib/sleep-trend'
import { parseStoredActiveTimers, replaceActiveTimer, type ActiveRecordTimers } from '@/lib/active-record-timers'
import {
  clearPrivateBrowserState,
  getActiveTimerStorageKey,
} from '@/lib/client-cache'
import {
  createComposerDraft,
  getComposerTypeFromQuery,
  getRecordTypeMeta,
  recordTypeGroups,
  toneClasses,
  type ActiveRecordTimer,
  type BabyOption,
  type ComposerDraft,
  type ComposerRecordType,
  type DraftPatch,
  type SavedRecord,
} from '@/components/record-composer/record-types'

interface OpenComposerOptions {
  patch?: DraftPatch
  scope?: 'feeding' | 'health'
}

interface FinishSleepOptions {
  recordId: string
  babyId: string
  startTime: string
}

interface RecordComposerContextValue {
  changeNursing: (babyId: string, change: (current: BreastClock | null) => BreastClock | null) => void
  leaveNursing: () => void
  saveNursing: (record: SavedRecord, finish: boolean) => void
  cancelNursing: (babyId: string) => void
  activeTimers: ActiveRecordTimers
  isOpen: boolean
  openComposer: (type?: ComposerRecordType | null, options?: OpenComposerOptions) => void
  openFinishSleep: (options: FinishSleepOptions) => void
  closeComposer: () => void
}

const RecordComposerContext = createContext<RecordComposerContextValue | null>(null)
const SAVED_RECORD_TOAST_DURATION_MS = 3000

export function useRecordComposer() {
  const context = useContext(RecordComposerContext)
  if (!context) throw new Error('useRecordComposer must be used within RecordComposerProvider')
  return context
}


function formatTimer(totalSeconds: number) {
  const seconds = Math.max(0, totalSeconds)
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const rest = seconds % 60
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`
  return `${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`
}

export function RecordComposerProvider({ children }: { children: ReactNode }) {
  const router = useRouter()
  const pathname = usePathname()
  const { data: session, status } = useSession()
  const userId = session?.user?.id ?? null
  const [isOpen, setIsOpen] = useState(false)
  const [selectedType, setSelectedType] = useState<ComposerRecordType | null>(null)
  const [babies, setBabies] = useState<BabyOption[]>([])
  const [defaultBabyId, setDefaultBabyId] = useState('')
  const [babiesLoading, setBabiesLoading] = useState(false)
  const [babiesError, setBabiesError] = useState('')
  const [drafts, setDrafts] = useState<Partial<Record<ComposerRecordType, ComposerDraft>>>({})
  const [savedRecord, setSavedRecord] = useState<SavedRecord | null>(null)
  const [toastError, setToastError] = useState('')
  const [undoing, setUndoing] = useState(false)
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false)
  const [launcherScope, setLauncherScope] = useState<'feeding' | 'health' | null>(null)
  const [ownedActiveTimers, setOwnedActiveTimers] = useState<{ userId: string; timers: ActiveRecordTimers } | null>(null)
  const [timerNow, setTimerNow] = useState(() => Date.now())
  const [sleepTimerBusy, setSleepTimerBusy] = useState(false)
  const [sleepTimerError, setSleepTimerError] = useState('')
  const panelRef = useRef<HTMLDivElement>(null)
  const discardDialogRef = useRef<HTMLDivElement>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const discardPreviousFocusRef = useRef<HTMLElement | null>(null)
  const routeOpenedRef = useRef(false)
  const babiesRequestInFlightRef = useRef(false)
  const previousUserIdRef = useRef<string | null>(null)
  const persistedTimerUserIdRef = useRef<string | null>(null)
  const sleepOperationInFlight = useRef(false)
  const sleepSyncVersion = useRef(0)
  const activeTimers = useMemo(
    () => ownedActiveTimers?.userId === userId ? ownedActiveTimers.timers : {},
    [ownedActiveTimers, userId],
  )
  const sleepTimer = activeTimers.sleep ?? null
  const hasActiveTimers = Boolean(activeTimers.breast || sleepTimer)

  const setActiveTimer = useCallback((
    kind: ActiveRecordTimer['kind'],
    next: ActiveRecordTimer | null | ((current: ActiveRecordTimer | null) => ActiveRecordTimer | null),
  ) => {
    if (!userId) return
    setOwnedActiveTimers(current => {
      const timers = current?.userId === userId ? current.timers : {}
      const currentTimer = timers[kind] ?? null
      const resolved = typeof next === 'function' ? next(currentTimer) : next
      if (resolved && resolved.kind !== kind) return current
      const updated = replaceActiveTimer(timers, kind, resolved)
      if (updated === timers) return current
      return { userId, timers: updated }
    })
  }, [userId])

  useEffect(() => {
    const previousUserId = previousUserIdRef.current
    if (
      (previousUserId && previousUserId !== userId)
      || (!userId && status === 'unauthenticated')
    ) clearPrivateBrowserState()
    previousUserIdRef.current = userId

    setIsOpen(false)
    setSelectedType(null)
    setBabies([])
    setDefaultBabyId('')
    setDrafts({})
    setSavedRecord(null)
    setToastError('')
    setShowDiscardConfirm(false)
    setOwnedActiveTimers(null)
    sleepSyncVersion.current += 1
    if (!userId) return

    try {
      window.localStorage.removeItem('baby-feed:record-composer-recents')
      window.localStorage.removeItem('baby-feed:record-composer-active-timer')
      const storedTimer = window.localStorage.getItem(getActiveTimerStorageKey(userId))
      if (storedTimer) {
        const timers = parseStoredActiveTimers(storedTimer)
        if (timers.breast || timers.sleep) setOwnedActiveTimers({ userId, timers })
        else window.localStorage.removeItem(getActiveTimerStorageKey(userId))
      }
    } catch (error) {
      console.error('恢复记录面板状态失败:', error)
    }
  }, [setActiveTimer, userId])

  useEffect(() => {
    const previousOwner = persistedTimerUserIdRef.current
    try {
      if (previousOwner && previousOwner !== ownedActiveTimers?.userId) {
        window.localStorage.removeItem(getActiveTimerStorageKey(previousOwner))
      }
      if ((!ownedActiveTimers || (!ownedActiveTimers.timers.breast && !ownedActiveTimers.timers.sleep)) && previousOwner) window.localStorage.removeItem(getActiveTimerStorageKey(previousOwner))
      if (ownedActiveTimers && (ownedActiveTimers.timers.breast || ownedActiveTimers.timers.sleep)) {
        window.localStorage.setItem(
          getActiveTimerStorageKey(ownedActiveTimers.userId),
          JSON.stringify(ownedActiveTimers.timers),
        )
      }
      persistedTimerUserIdRef.current = ownedActiveTimers?.userId ?? null
    } catch (error) {
      console.error('保存计时状态失败:', error)
    }
  }, [ownedActiveTimers])

  useEffect(() => {
    if (!hasActiveTimers) return
    setTimerNow(Date.now())
    const interval = window.setInterval(() => setTimerNow(Date.now()), 1000)
    return () => window.clearInterval(interval)
  }, [hasActiveTimers])

  useEffect(() => {
    document.body.dataset.activeTimer = hasActiveTimers ? 'true' : 'false'
    return () => {
      delete document.body.dataset.activeTimer
    }
  }, [hasActiveTimers])

  const loadBabies = useCallback(async () => {
    if (babiesRequestInFlightRef.current) return
    babiesRequestInFlightRef.current = true
    setBabiesLoading(true)
    setBabiesError('')
    try {
      const [babiesResponse, profileResponse] = await Promise.all([
        fetch('/api/babies'),
        fetch('/api/user/profile'),
      ])
      if (!babiesResponse.ok) throw new Error('宝宝信息加载失败')
      const babyList = await babiesResponse.json()
      const profile = profileResponse.ok ? await profileResponse.json() : null
      const normalized = Array.isArray(babyList)
        ? babyList.map((baby: BabyOption) => ({ id: baby.id, name: baby.name, role: baby.role }))
        : []
      const nextDefault = normalized.some(baby => baby.id === profile?.activeBabyId)
        ? profile.activeBabyId
        : normalized[0]?.id || ''
      setBabies(normalized)
      setDefaultBabyId(nextDefault)
      setDrafts(current => {
        const next = { ...current }
        Object.entries(next).forEach(([key, draft]) => {
          if (draft && !draft.babyId) next[key as ComposerRecordType] = { ...draft, babyId: nextDefault }
        })
        return next
      })
    } catch (error) {
      setBabiesError(error instanceof Error ? error.message : '宝宝信息加载失败')
    } finally {
      babiesRequestInFlightRef.current = false
      setBabiesLoading(false)
    }
  }, [])

  useEffect(() => {
    if (status === 'authenticated' && babies.length === 0) void loadBabies()
  }, [babies.length, loadBabies, status])

  useEffect(() => {
    if (isOpen && status === 'authenticated') void loadBabies()
  }, [isOpen, loadBabies, status])

  const syncOngoingSleepFromServer = useCallback(async (targetBabyId: string) => {
    if (!targetBabyId || status !== 'authenticated' || sleepOperationInFlight.current) return
    const version = ++sleepSyncVersion.current
    try {
      const response = await fetch(`/api/health?babyId=${encodeURIComponent(targetBabyId)}&type=SLEEP`, {cache:'no-store'})
      if (!response.ok) return
      const records = await response.json()
      if (!Array.isArray(records) || version !== sleepSyncVersion.current || sleepOperationInFlight.current) return

      const active = findActiveOngoingSleep(
        records
          .filter((item: { sleepStartTime?: string | null }) => Boolean(item.sleepStartTime))
          .map((item: { id: string; sleepStartTime: string; sleepEndTime?: string | null }) => ({
            id: item.id,
            startTime: item.sleepStartTime,
            endTime: item.sleepEndTime ?? null,
          })),
      )

      setActiveTimer('sleep', current => {
        if (version !== sleepSyncVersion.current || sleepOperationInFlight.current) return current
        if (active) {
          const startedAt = new Date(active.startTime).getTime()
          if (
            current?.kind === 'sleep'
            && current.babyId === targetBabyId
            && current.recordId === active.id
            && current.startedAt === startedAt
          ) {
            return current
          }
          return {
            kind: 'sleep',
            babyId: targetBabyId,
            startedAt,
            recordId: active.id,
          }
        }
        // 服务端已无进行中睡眠：自动清理与服务端绑定的旧计时条（如另一台设备或 AI Agent 已结束睡眠）
        if (current?.kind === 'sleep' && current.babyId === targetBabyId && current.recordId) {
          return null
        }
        return current
      })
    } catch (error) {
      console.error('同步进行中睡眠失败:', error)
    }
  }, [setActiveTimer, status])

  useEffect(() => {
    if (status !== 'authenticated' || !defaultBabyId) return
    void syncOngoingSleepFromServer(defaultBabyId)

    const handleRecordsUpdated = () => {
      void syncOngoingSleepFromServer(defaultBabyId)
    }
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void syncOngoingSleepFromServer(defaultBabyId)
      }
    }
    window.addEventListener('baby-feed:records-updated', handleRecordsUpdated)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      window.removeEventListener('baby-feed:records-updated', handleRecordsUpdated)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [defaultBabyId, status, syncOngoingSleepFromServer])

  const timelineDay=useRef('')
  const [backfill,setBackfill]=useState('')
  useEffect(()=>{
    const listen=(e:Event)=>{timelineDay.current=(e as CustomEvent<string>).detail}
    window.addEventListener('baby-feed:date-context',listen)
    return ()=>window.removeEventListener('baby-feed:date-context',listen)
  },[])
  const ensureDraft = useCallback((type: ComposerRecordType, patch?: DraftPatch) => {
    setDrafts(current => {
      const babyId=patch?.babyId || defaultBabyId || babies[0]?.id || ''
      const previous=current[type]
      const existing=previous?.dirty && previous.babyId===babyId && previous.backfill===patch?.backfill && (!patch?.backfill || previous.eventTime.slice(0,10)===patch?.eventTime?.slice(0,10)) && !previous.editingRecordId ? previous : createComposerDraft(babyId,patch?.eventTime||getBeijingNow())
      return {
        ...current,
        [type]: {
          ...existing,
          ...patch,
          dirty: existing.dirty,
        },
      }
    })
  }, [babies, defaultBabyId])

  const nursingReturn = useRef<string | null>(null)
  const refreshAfterSave = useRef(false)
  const goNursing = useCallback((date?: string, babyId?: string) => {
    const params = new URLSearchParams()
    if (date) params.set('date', date)
    if (babyId && babyId !== defaultBabyId) params.set('babyId', babyId)
    const href = '/nursing' + (params.size ? '?' + params.toString() : '')
    const from = window.location.pathname + window.location.search
    nursingReturn.current = pathname === '/add' ? null : from
    setIsOpen(false)
    setSelectedType(null)
    setSavedRecord(null)
    setShowDiscardConfirm(false)
    if (pathname === '/add') router.replace(href)
    else router.push(href)
  }, [defaultBabyId, pathname, router])

  const leaveNursing = useCallback(() => {
    const target = nursingReturn.current
    nursingReturn.current = null
    if (target && window.history.length > 1 && target !== '/nursing') router.back()
    else router.replace('/')
  }, [router])

  const changeNursing = useCallback((babyId: string, change: (t: BreastClock | null) => BreastClock | null) => {
    setTimerNow(Date.now())
    setActiveTimer('breast', current => {
      if (current?.kind === 'breast' && current.babyId !== babyId) return current
      return change(current?.kind === 'breast' ? current : null)
    })
  }, [setActiveTimer])

  const saveNursing = useCallback((record: SavedRecord, finish: boolean) => {
    if (finish) setActiveTimer('breast', current => current?.kind === 'breast' && current.babyId === record.babyId ? null : current)
    invalidateRecordRelatedCaches(record.babyId)
    try { window.sessionStorage.setItem('record_saved_ts', String(Date.now())) } catch {}
    setSavedRecord(record)
    setToastError('')
    refreshAfterSave.current = true
    leaveNursing()
  }, [leaveNursing, setActiveTimer])

  const cancelNursing = useCallback((babyId: string) => {
    setActiveTimer('breast', current => current?.babyId === babyId ? null : current)
  }, [setActiveTimer])

  useEffect(() => {
    if (pathname === '/nursing' || !refreshAfterSave.current) return
    refreshAfterSave.current = false
    window.dispatchEvent(new CustomEvent('baby-feed:records-updated'))
    router.refresh()
  }, [pathname, router])

  const openComposer = useCallback((type: ComposerRecordType | null = null, options?: OpenComposerOptions) => {
    setSavedRecord(null)
    setToastError('')
    setShowDiscardConfirm(false)
    if (type === 'BREAST_MILK') { goNursing(options?.patch?.backfill ? options.patch.eventTime?.slice(0,10) : undefined,options?.patch?.babyId); return }
    setLauncherScope(options?.scope ?? null)
    const pageDate=pathname==='/timeline'?timelineDay.current:''
    setBackfill(!type&&pageDate&&pageDate!==getBeijingToday()?pageDate:'')
    setSelectedType(type)
    if (type) {
      const patch = type === 'SLEEP' && sleepTimer && !options?.patch?.backfill ? {...options?.patch, babyId: sleepTimer.babyId, backfill: false, editingRecordId: null, feedingEnd: undefined} : options?.patch
      ensureDraft(type, patch)
    }
    setIsOpen(true)
  }, [ensureDraft,goNursing,pathname,sleepTimer])

  useEffect(() => {
    if (status !== 'authenticated' || pathname !== '/add') {
      routeOpenedRef.current = false
      return
    }
    if (routeOpenedRef.current) return
    routeOpenedRef.current = true
    const queryType = getComposerTypeFromQuery(new URLSearchParams(window.location.search).get('type'))
    openComposer(queryType)
  }, [openComposer, pathname, status])

  const closeImmediately = useCallback(() => {
    setIsOpen(false)
    setSelectedType(null)
    setShowDiscardConfirm(false)
    window.setTimeout(() => previousFocusRef.current?.focus(), 0)
    if (pathname === '/add') router.replace('/')
  }, [pathname, router])

  const openBabySettings = useCallback(() => {
    setIsOpen(false)
    setSelectedType(null)
    setShowDiscardConfirm(false)
    window.setTimeout(() => previousFocusRef.current?.focus(), 0)
    if (pathname === '/add') router.replace('/settings')
    else router.push('/settings')
  }, [pathname, router])

  const closeComposer = useCallback(() => {
    if (selectedType && drafts[selectedType]?.dirty) {
      discardPreviousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      setShowDiscardConfirm(true)
      return
    }
    closeImmediately()
  }, [closeImmediately, drafts, selectedType])

  const cancelDiscard = useCallback(() => {
    setShowDiscardConfirm(false)
    window.setTimeout(() => discardPreviousFocusRef.current?.focus(), 0)
  }, [])

  useEffect(() => {
    if (!isOpen) return
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.setTimeout(() => panelRef.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus(), 0)

    return () => {
      document.body.style.overflow = previousOverflow
    }
  }, [isOpen])

  useEffect(() => {
    if (!showDiscardConfirm) return
    window.setTimeout(() => discardDialogRef.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus(), 0)
  }, [showDiscardConfirm])

  useEffect(() => {
    if (!isOpen) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        if (showDiscardConfirm) cancelDiscard()
        else closeComposer()
        return
      }
      const focusRoot = showDiscardConfirm ? discardDialogRef.current : panelRef.current
      if (event.key !== 'Tab' || !focusRoot) return
      const focusable = Array.from(focusRoot.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'))
      if (focusable.length === 0) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [cancelDiscard, closeComposer, isOpen, showDiscardConfirm])

  useEffect(() => {
    if (!savedRecord || undoing || toastError) return
    const timeout = window.setTimeout(() => setSavedRecord(null), SAVED_RECORD_TOAST_DURATION_MS)
    return () => window.clearTimeout(timeout)
  }, [savedRecord, toastError, undoing])

  const updateDraft = useCallback((type: ComposerRecordType, patch: DraftPatch, markDirty = true) => {
    setDrafts(current => {
      const existing = current[type] ?? createComposerDraft(defaultBabyId || babies[0]?.id || '', getBeijingNow())
      return {
        ...current,
        [type]: { ...existing, ...patch, dirty: markDirty ? true : existing.dirty },
      }
    })
  }, [babies, defaultBabyId])

  const handleSaved = useCallback((record: SavedRecord) => {
    if (!selectedType) return
    if (selectedType === 'SLEEP' && record.isUpdate) {
      sleepSyncVersion.current += 1
      setActiveTimer('sleep', current => (
        current?.kind === 'sleep' && current.babyId === record.babyId && current.recordId === record.id ? null : current
      ))
    }
    setDrafts(current => ({
      ...current,
      [selectedType]: createComposerDraft(defaultBabyId || babies[0]?.id || '', getBeijingNow()),
    }))
    setSavedRecord(record)
    setToastError('')
    setSleepTimerError('')
    closeImmediately()
    window.dispatchEvent(new CustomEvent('baby-feed:records-updated'))
    router.refresh()
  }, [babies, closeImmediately, defaultBabyId, router, selectedType, setActiveTimer])

  const startSleepTimer = useCallback(async (babyId: string) => {
    if (!babyId || sleepOperationInFlight.current) return
    if (sleepTimer?.babyId === babyId) return
    if (!babies.some(baby => baby.id === babyId && baby.role !== 'VIEWER')) {setSleepTimerError('当前宝宝仅可查看'); return}
    sleepOperationInFlight.current = true
    sleepSyncVersion.current += 1
    setSleepTimerBusy(true)
    setSleepTimerError('')
    try {
      const startedAt = Date.now()
      const nowIso = new Date(startedAt).toISOString()
      const response = await fetch('/api/health', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          babyId,
          type: 'SLEEP',
          sleepStartTime: nowIso,
          recordedAt: nowIso,
        }),
      })
      const created = await response.json().catch(() => null)
      if (!response.ok || !created?.id) {
        throw new Error(created?.error || '开始睡眠失败，请重试')
      }
      setTimerNow(Date.now())
      setActiveTimer('sleep', { kind: 'sleep', babyId, startedAt: created.sleepStartTime ? Date.parse(created.sleepStartTime) : startedAt, recordId: created.id })
      invalidateRecordRelatedCaches(babyId)
      window.sessionStorage.setItem('record_saved_ts', String(Date.now()))
      router.refresh()
    } catch (error) {
      setSleepTimerError(error instanceof Error ? error.message : '开始睡眠失败，请重试')
    } finally {
      sleepOperationInFlight.current = false
      setSleepTimerBusy(false)
      window.dispatchEvent(new CustomEvent('baby-feed:records-updated'))
    }
  }, [sleepTimer, babies, router, setActiveTimer])

  const adjustTimer=async(value:string)=>{
    const t=sleepTimer
    if(!t)return
    const ms=Date.parse(toBeijingISO(value))
    if(!t.recordId||sleepOperationInFlight.current)return
    sleepOperationInFlight.current=true;sleepSyncVersion.current+=1
    setSleepTimerBusy(true);setSleepTimerError('')
    try{
      const recent=await fetch(`/api/health?babyId=${encodeURIComponent(t.babyId)}&date=${value.slice(0,10)}&type=SLEEP`)
      if(recent.ok){const rows=await recent.json();if(rows.some((row:{id:string;sleepEndTime:string})=>row.id!==t.recordId&&row.sleepEndTime&&Date.parse(row.sleepEndTime)>ms))throw new Error('与之前的睡眠重叠，请核对入睡时间。')}
      const response=await fetch(`/api/health/${t.recordId}?babyId=${encodeURIComponent(t.babyId)}`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:"SLEEP",toothCodes:null,sleepStartTime:toBeijingISO(value),recordedAt:toBeijingISO(value)})})
      if(!response.ok)throw new Error((await response.json()).error||'修改失败，请重试')
      setActiveTimer('sleep', current => current?.kind === 'sleep' && current.recordId === t.recordId ? {...current,startedAt:ms} : current);invalidateRecordRelatedCaches(t.babyId)
      router.refresh()
    }catch(e){setSleepTimerError(e instanceof Error?e.message:'修改失败，请重试')}
    finally{sleepOperationInFlight.current=false;setSleepTimerBusy(false);window.dispatchEvent(new CustomEvent('baby-feed:records-updated'))}
  }

  const cancelSleepTimer = useCallback(async () => {
    const timer = sleepTimer
    if (!timer || sleepOperationInFlight.current) return
    if (!window.confirm('确定取消本次入睡记录？这段时间将不计入睡眠。')) return
    sleepOperationInFlight.current = true
    sleepSyncVersion.current += 1
    setSleepTimerBusy(true)
    setSleepTimerError('')
    try {
      if (timer.recordId) {
        const response = await fetch(
          `/api/health/${timer.recordId}?babyId=${encodeURIComponent(timer.babyId)}`,
          { method: 'DELETE' },
        )
        if (!response.ok && response.status !== 404) {
          const result = await response.json().catch(() => null)
          throw new Error(result?.error || '取消失败，请重试')
        }
      }
      setActiveTimer('sleep', current => current?.kind === 'sleep' && current.babyId === timer.babyId && current.recordId === timer.recordId ? null : current)
      setDrafts(current => ({ ...current, SLEEP: createComposerDraft(timer.babyId, getBeijingNow()) }))
      setTimerNow(Date.now())
      invalidateRecordRelatedCaches(timer.babyId)
      window.sessionStorage.setItem('record_saved_ts', String(Date.now()))
      router.refresh()
    } catch (error) {
      setSleepTimerError(error instanceof Error ? error.message : '取消失败，请重试')
    } finally {
      sleepOperationInFlight.current = false
      setSleepTimerBusy(false)
      window.dispatchEvent(new CustomEvent('baby-feed:records-updated'))
    }
  }, [sleepTimer, router, setActiveTimer])

  const openFinishSleep = useCallback(({ recordId, babyId, startTime }: FinishSleepOptions) => {
    setSavedRecord(null)
    setToastError('')
    setSleepTimerError('')
    setShowDiscardConfirm(false)
    setLauncherScope(null)
    setSelectedType('SLEEP')
    const sleepTimerEndTime = new Date().toISOString()
    const nowLocal = getBeijingNow()
    setDrafts(current => {
      const base = createComposerDraft(babyId, nowLocal)
      return {
        ...current,
        SLEEP: {
          ...base,
          babyId,
          editingRecordId: recordId,
          eventTime: nowLocal,
          sleepStartTime: toBeijingDatetimeLocal(startTime),
          sleepEndTime: toBeijingDatetimeLocal(sleepTimerEndTime),
          sleepTimerStartTime: startTime,
          sleepTimerEndTime,
          dirty: false,
        },
      }
    })
    setIsOpen(true)
  }, [])

  const finishTimer = useCallback(() => {
    if (!sleepTimer) return
    const sleepTimerStartTime = new Date(sleepTimer.startedAt).toISOString()
    const sleepTimerEndTime = new Date().toISOString()
    const nowLocal = getBeijingNow()
    setSelectedType('SLEEP')
    setDrafts(current => ({
      ...current,
      SLEEP: {
        ...createComposerDraft(sleepTimer.babyId, nowLocal),
        editingRecordId: sleepTimer.recordId ?? null,
        sleepStartTime: toBeijingDatetimeLocal(sleepTimerStartTime),
        sleepEndTime: toBeijingDatetimeLocal(sleepTimerEndTime),
        sleepTimerStartTime,
        sleepTimerEndTime,
      },
    }))
    if (!sleepTimer.recordId) setActiveTimer('sleep', null)
    setIsOpen(true)
  }, [sleepTimer, setActiveTimer])

  const handleUndo = async () => {
    if (!savedRecord || undoing) return
    setUndoing(true)
    setToastError('')
    try {
      const resource = savedRecord.kind === 'memo' ? 'memo' : savedRecord.kind
      const response = await fetch(
        `/api/${resource}/${savedRecord.id}?babyId=${encodeURIComponent(savedRecord.babyId)}`,
        { method: 'DELETE' },
      )
      if (!response.ok) {
        const result = await response.json().catch(() => null)
        throw new Error(result?.error || '撤销失败，请到时间轴中删除')
      }
      invalidateRecordRelatedCaches(savedRecord.babyId)
      window.sessionStorage.setItem('record_saved_ts', String(Date.now()))
      setSavedRecord(null)
      window.dispatchEvent(new CustomEvent('baby-feed:records-updated'))
      router.refresh()
    } catch (error) {
      setToastError(error instanceof Error ? error.message : '撤销失败，请到时间轴中删除')
    } finally {
      setUndoing(false)
    }
  }

  const selectedDraft = selectedType
    ? drafts[selectedType] ?? createComposerDraft(defaultBabyId || babies[0]?.id || '', getBeijingNow())
    : null
  const selectedMeta = selectedType ? getRecordTypeMeta(selectedType) : null
  const selectedTone = selectedMeta ? toneClasses[selectedMeta.tone] : null
  const SelectedTypeIcon = selectedMeta?.icon
  const selectedBaby = selectedDraft
    ? babies.find(baby => baby.id === selectedDraft.babyId) ?? babies[0]
    : null
  const visibleRecordTypeGroups = launcherScope === 'feeding'
    ? recordTypeGroups.filter(group => group.label === '喂养')
    : launcherScope === 'health'
      ? recordTypeGroups.filter(group => group.label !== '喂养')
      : recordTypeGroups
  const launcherTitle = launcherScope === 'feeding'
    ? '喂养记录'
    : launcherScope === 'health'
      ? '健康记录'
      : '添加记录'

  const visibleTimers = [activeTimers.breast, sleepTimer].filter(
    (timer): timer is ActiveRecordTimer => Boolean(timer && timer.babyId === defaultBabyId),
  )

  const contextValue = useMemo(
    () => ({ isOpen, openComposer, openFinishSleep, closeComposer,activeTimers,changeNursing,leaveNursing,saveNursing,cancelNursing }),
    [closeComposer, isOpen, openComposer, openFinishSleep,activeTimers,changeNursing,leaveNursing,saveNursing,cancelNursing],
  )

  return (
    <RecordComposerContext.Provider value={contextValue}>
      {children}

      {visibleTimers.length > 0 && pathname !== '/' && pathname !== '/nursing' && !isOpen ? (
        <div className="pointer-events-none fixed inset-x-0 bottom-[calc(6.5rem+env(safe-area-inset-bottom,0px))] z-[60] flex flex-col items-end gap-2 px-3 md:bottom-5 md:px-6">
          {visibleTimers.map(activeTimer => {
            const breast = activeTimer.kind === 'breast'
            const timerTitle = breast
              ? (activeTimer.pausedAt != null ? '已暂停 · ' : '亲喂 · ') + (activeTimer.side === 'left' ? '左侧' : '右侧')
              : '宝宝正在睡'
            const seconds = breast ? measure(activeTimer, timerNow).total : Math.max(0, Math.floor((timerNow - activeTimer.startedAt) / 1000))
            const timerText = breast ? timeLabel(seconds) : formatTimer(seconds)
            return <button
              key={activeTimer.kind}
              type="button"
              data-active-timer-bar=""
              data-timer-kind={activeTimer.kind}
              onClick={() => openComposer(activeTimer.kind === 'breast' ? 'BREAST_MILK' : 'SLEEP', {
                patch: { babyId: activeTimer.babyId, backfill: false, editingRecordId: null, feedingEnd: undefined },
              })}
              aria-label={`${timerTitle}，${timerText}，打开${breast ? '亲喂页面' : '睡眠记录'}`}
              className={'pointer-events-auto flex min-h-11 items-center gap-2 rounded-full border bg-[color:var(--surface-glass)] py-1 pl-1 pr-3 shadow-card backdrop-blur-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ' + (breast ? 'border-pink-200/70' : 'border-plum-200/70')}
            >
              <span aria-hidden="true" className={'flex h-9 w-9 shrink-0 items-center justify-center rounded-full ' + (breast ? 'bg-pink-50 text-pink-600' : 'bg-plum-50 text-plum-600')}>
                {breast ? <RotateCcw size={18} /> : <Moon size={18} />}
              </span>
              <span className="font-mono text-sm font-semibold tabular-nums text-foreground">{timerText}</span>
            </button>
          })}
        </div>
      ) : null}

      {isOpen ? (
        <AdaptiveDialog
          ref={panelRef}
          labelledBy="record-composer-title"
          onDismiss={closeComposer}
          overlay={showDiscardConfirm ? (
            <div className="absolute inset-0 z-10 flex items-center justify-center bg-slate-950/35 p-5">
              <div ref={discardDialogRef} role="alertdialog" aria-modal="true" aria-labelledby="discard-title" aria-describedby="discard-description" className="w-full max-w-sm rounded-xl bg-white p-4 shadow-2xl">
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-600"><Trash2 size={18} /></div>
                  <h3 id="discard-title" className="text-lg font-semibold text-foreground">放弃这次填写？</h3>
                </div>
                <p id="discard-description" className="mt-2 text-sm leading-6 text-foreground-soft">关闭后，本次填写的内容将不会保存。</p>
                <div className="mt-4 grid grid-cols-2 gap-2.5">
                  <button type="button" onClick={cancelDiscard} data-autofocus className="min-h-11 rounded-lg border border-border-strong text-sm font-semibold text-foreground-soft hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">继续填写</button>
                  <button type="button" onClick={() => {
                    if (selectedType) {
                      setDrafts(current => ({
                        ...current,
                        [selectedType]: createComposerDraft(defaultBabyId || babies[0]?.id || '', getBeijingNow()),
                      }))
                    }
                    closeImmediately()
                  }} className="min-h-11 rounded-lg bg-red-600 text-sm font-semibold text-white hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500">放弃并关闭</button>
                </div>
              </div>
            </div>
          ) : null}
        >
            <header className="flex min-h-16 items-center gap-2 border-b border-border-strong px-3 sm:px-5">
              {selectedType ? (
                <button type="button" onClick={() => setSelectedType(null)} aria-label="返回记录类型" data-autofocus className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-foreground-soft hover:bg-surface-sunken focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
                  <ArrowLeft size={20} />
                </button>
              ) : null}
              {selectedMeta && selectedTone && SelectedTypeIcon ? (
                <>
                  <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${selectedTone.soft}`} aria-hidden="true">
                    <SelectedTypeIcon size={20} className={selectedTone.icon} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2 id="record-composer-title" className="truncate text-lg font-semibold text-foreground">{selectedMeta.label}</h2>
                    <p className="truncate text-sm text-foreground-soft">
                      <span className="font-medium text-foreground-soft">{selectedBaby?.name || '宝宝'}</span>
                      <span aria-hidden="true"> · </span>
                      {selectedMeta.description}
                    </p>
                  </div>
                </>
              ) : (
                <div className="min-w-0 flex-1">
                  <h2 id="record-composer-title" className="truncate text-lg font-semibold text-foreground">{launcherTitle}</h2>
                  <p className="truncate text-sm text-foreground-soft">{launcherScope ? '选择要添加的项目' : '刚刚发生了什么？'}</p>
                </div>
              )}
              <button type="button" onClick={closeComposer} aria-label="关闭记录面板" data-autofocus={!selectedType || undefined} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-foreground-soft hover:bg-surface-sunken focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
                <X size={21} />
              </button>
            </header>

            {babiesLoading ? (
              <div className="flex min-h-80 flex-1 items-center justify-center text-foreground-soft"><Loader2 size={24} className="mr-2 animate-spin" />正在准备记录面板...</div>
            ) : babiesError ? (
              <div className="flex min-h-80 flex-1 flex-col items-center justify-center px-6 text-center">
                <p className="font-medium text-foreground">{babiesError}</p>
                <button type="button" onClick={() => void loadBabies()} className="mt-4 min-h-11 rounded-button bg-brand-500 px-4 text-sm font-semibold text-white hover:bg-brand-600">重新加载</button>
              </div>
            ) : babies.length === 0 ? (
              <div className="flex min-h-80 flex-1 flex-col items-center justify-center px-6 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-50 text-brand-600"><Plus size={22} /></div>
                <p className="mt-4 font-semibold text-foreground">先添加宝宝信息</p>
                <p className="mt-1 text-sm text-foreground-soft">有宝宝资料后才能创建记录。</p>
                <button type="button" onClick={openBabySettings} className="mt-5 min-h-11 rounded-button gradient-primary px-4 text-sm font-semibold text-white shadow-elevated hover:opacity-95">前往设置</button>
              </div>
            ) : babies.find(b=>b.id===(selectedDraft?.babyId||defaultBabyId))?.role==='VIEWER' ? (
              <p className="p-6 text-center text-sm text-foreground-muted">当前宝宝仅可查看，请联系家庭所有者开通记录权限。</p>
            ) : selectedType && selectedDraft ? (
              <RecordComposerEditor
                key={selectedType}
                onAdjustTimer={adjustTimer}
                type={selectedType}
                babies={babies}
                draft={selectedDraft}
                timer={sleepTimer}
                timerNow={timerNow}
                onChange={(patch, markDirty) => updateDraft(selectedType, patch, markDirty)}
                onSaved={handleSaved}
                onStartSleepTimer={startSleepTimer}
                onCancelSleepTimer={cancelSleepTimer}
                onFinishTimer={finishTimer}
                sleepTimerBusy={sleepTimerBusy}
                sleepTimerError={sleepTimerError}
              />
            ) : (
              <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] pt-5 sm:px-6 sm:pb-6">
                <div className="mx-auto max-w-2xl">
                  <div className="mb-3 flex items-center gap-2 rounded-xl bg-surface-muted p-1 text-sm font-medium">
                    <button type="button" aria-pressed={!backfill} onClick={()=>setBackfill('')} className={`min-h-10 flex-1 rounded-lg ${!backfill?'bg-white text-brand-600 shadow-sm':'text-foreground-muted'}`}>现在记录</button>
                    <button type="button" aria-pressed={!!backfill} onClick={()=>setBackfill(timelineDay.current||getBeijingToday())} className={`min-h-10 flex-1 rounded-lg ${backfill?'bg-white text-brand-600 shadow-sm':'text-foreground-muted'}`}>补记{backfill?' · '+dayText(backfill):''}</button>
                  </div>
                  <div className="space-y-5">
                    {visibleRecordTypeGroups.map(group => (
                      <section key={group.label} aria-labelledby={`record-group-${group.label}`}>
                        <h3 id={`record-group-${group.label}`} className="mb-2 text-sm font-semibold text-foreground">{group.label}</h3>
                        <div className="grid grid-cols-4 gap-x-2 gap-y-3 sm:grid-cols-5">
                          {group.types.map(item => {
                            const tone = toneClasses[item.tone]
                            const Icon = item.icon
                            return (
                              <button key={item.type} type="button" onClick={() => { if (item.type === 'BREAST_MILK') { goNursing(backfill); return } setSelectedType(item.type); ensureDraft(item.type,backfill?{backfill:true,eventTime:backfill+getBeijingNow().slice(10)}:undefined) }} className="group flex min-h-[76px] flex-col items-center justify-center rounded-lg px-1.5 py-2 text-center transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
                                <span className={`flex h-10 w-10 items-center justify-center rounded-lg ${tone.soft} transition-colors group-hover:ring-1 group-hover:ring-border-strong`}><Icon size={20} className={tone.icon} /></span>
                                <span className="mt-1.5 text-xs font-medium text-foreground-soft sm:text-sm">{item.label}</span>
                              </button>
                            )
                          })}
                        </div>
                      </section>
                    ))}
                  </div>
                </div>
              </div>
            )}
        </AdaptiveDialog>
      ) : null}

      {savedRecord ? (
        <div data-record-toast="" className="fixed inset-x-3 top-[calc(env(safe-area-inset-top,0px)+0.75rem)] z-[100] mx-auto flex min-h-12 max-w-xl items-center gap-2 rounded-xl bg-slate-950 py-1 pl-4 pr-2 text-white shadow-2xl" role="status" aria-live="polite">
          <Check size={18} aria-hidden="true" className="shrink-0 text-emerald-300" />
          <span className={`min-w-0 flex-1 truncate text-sm font-medium ${toastError ? 'text-red-300' : ''}`} title={toastError || undefined}>{toastError || '记录成功'}</span>
          {!savedRecord.isUpdate ? (
            <button type="button" disabled={undoing} onClick={() => void handleUndo()} className="min-h-11 shrink-0 rounded-lg bg-transparent px-2 text-sm font-medium text-white hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:cursor-wait disabled:opacity-70">
              {undoing ? '撤回中' : '撤回'}
            </button>
          ) : null}
        </div>
      ) : null}
    </RecordComposerContext.Provider>
  )
}
