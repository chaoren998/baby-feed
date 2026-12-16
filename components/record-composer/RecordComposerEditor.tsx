'use client'
import RecordClock,{dayText,localOf} from '@/components/RecordClock'

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  Check,
  ChevronDown,
  CircleCheck,
  Clock3,
  Loader2,
  MessageSquarePlus,
  PenLine,
  Play,
  Timer,
} from 'lucide-react'
import FeedingRecordFields from '@/components/FeedingRecordFields'
import HealthRecordFields, { getHealthFieldValidationMessage } from '@/components/HealthRecordFields'
import { invalidateRecordRelatedCaches } from '@/lib/cache-helpers'
import { resolveSleepTimerTime } from '@/lib/sleep-timer-times'
import {
  buildFeedingRecordPayload,
  getFeedingValidationMessage,
  type FeedingFieldValues,
  type FeedingType,
} from '@/lib/feeding-records'
import {
  buildHealthRecordPayload,
  buildVaccineSuggestions,
  findSelectedVaccineSuggestion,
  type HealthFieldValues,
  type HealthType,
  type VaccineSuggestion,
} from '@/lib/health-records'
import { extractDateStr, formatBeijingTime, getBeijingNow, getBeijingToday, toBeijingISO } from '@/lib/time'
import {
  getRecordKind,
  getRecordTypeMeta,
  type ActiveRecordTimer,
  type BabyOption,
  type ComposerDraft,
  type ComposerRecordType,
  type DraftPatch,
  type SavedRecord,
} from './record-types'

interface Props {
  onAdjustTimer:(value:string)=>void
  type: ComposerRecordType
  babies: BabyOption[]
  draft: ComposerDraft
  timer: ActiveRecordTimer | null
  timerNow: number
  onChange: (patch: DraftPatch, markDirty?: boolean) => void
  onSaved: (record: SavedRecord) => void
  onStartSleepTimer: (babyId: string) => void | Promise<void>
  onCancelSleepTimer: () => void | Promise<void>
  onFinishTimer: () => void
  sleepTimerBusy?: boolean
  sleepTimerError?: string
}

function formatElapsed(totalSeconds: number) {
  const safeSeconds = Math.max(0, totalSeconds)
  const hours = Math.floor(safeSeconds / 3600)
  const minutes = Math.floor((safeSeconds % 3600) / 60)
  const seconds = safeSeconds % 60
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
  }
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

function getRelativeTimeLabel(value: string) {
  if (!value) return '选择时间'
  const iso = toBeijingISO(value)
  const parsed = new Date(iso)
  const time = parsed.getTime()
  if (!Number.isFinite(time)) return '选择时间'
  const diff = Math.abs(Date.now() - time)
  if (diff < 5 * 60 * 1000) return '刚刚'
  const dateStr = extractDateStr(iso)
  const todayStr = getBeijingToday()
  const timeLabel = formatBeijingTime(iso)
  if (dateStr === todayStr) return `今天 ${timeLabel}`
  const parts = dateStr.split('-')
  if (parts.length === 3) {
    return `${Number(parts[1])}月${Number(parts[2])}日 ${timeLabel}`
  }
  return timeLabel
}

function buildSummary(type: ComposerRecordType, draft: ComposerDraft) {
  switch (type) {
    case 'BREAST_MILK': {
      const parts = []
      if (draft.leftBreastDuration) parts.push(`左${draft.leftBreastDuration}分钟`)
      if (draft.rightBreastDuration) parts.push(`右${draft.rightBreastDuration}分钟`)
      return `亲喂 · ${parts.join(' / ')}`
    }
    case 'BREAST_MILK_BOTTLE': return `瓶喂母乳 · ${draft.breastMilkAmount}ml`
    case 'FORMULA': return `奶粉 · ${draft.formulaAmount}ml`
    case 'SOLID_FOOD': return `辅食 · ${draft.solidFoodName}`
    case 'DIAPER': return `尿布 · ${draft.diaperType === 'PEE' ? '嘘嘘' : draft.diaperType === 'POOP' ? '臭臭' : '都有'}`
    case 'SLEEP': return '睡眠记录'
    case 'AD_VITAMIN': {
      const supplements = [draft.adGiven ? 'AD' : null, draft.vitaminDGiven ? '维生素D' : null].filter(Boolean)
      return `营养补充 · ${supplements.join(' + ')}`
    }
    case 'WEIGHT': return `体重 · ${draft.weight}kg`
    case 'HEIGHT': return `身高 · ${draft.height}cm`
    case 'TEMPERATURE': return `体温 · ${draft.temperature}°C`
    case 'MEDICATION': return `服药 · ${draft.medicationName}`
    case 'VACCINE': return `疫苗 · ${draft.vaccineName}`
    case 'TOOTH_ERUPTION': return `长牙 · ${draft.toothCodes.length}颗`
    case 'CUSTOM': return `自定义 · ${draft.customName}`
    case 'MEMO': return `备忘 · ${draft.memoTitle}`
  }
}

export default function RecordComposerEditor({
  type,
  babies,
  draft,
  timer,
  timerNow,
  onChange,
  onSaved,
  onStartSleepTimer,
  onCancelSleepTimer,
  onFinishTimer,onAdjustTimer,
  sleepTimerBusy = false,
  sleepTimerError = '',
}: Props) {
  const [loading, setLoading] = useState(false)
  const [submitAttempted, setSubmitAttempted] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [notesOpen, setNotesOpen] = useState(Boolean(draft.notes))
  const [timerMode, setTimerMode] = useState<'timer' | 'manual'>(draft.backfill||draft.editingRecordId||draft.feedingEnd?'manual':'timer')
  const [vaccineSuggestions, setVaccineSuggestions] = useState<VaccineSuggestion[]>([])
  const [vaccineSuggestionsLoading, setVaccineSuggestionsLoading] = useState(false)
  const [selectedVaccineSuggestionKey, setSelectedVaccineSuggestionKey] = useState('')
  const formRef = useRef<HTMLFormElement>(null)
  const submitLock = useRef(false)
  const meta = getRecordTypeMeta(type)
  const kind = getRecordKind(type)

  useEffect(() => {
    setSubmitAttempted(false)
    setSubmitError('')
    setNotesOpen(type === 'CUSTOM' || Boolean(draft.notes))
    setTimerMode(draft.backfill||draft.editingRecordId||draft.feedingEnd?'manual':'timer')
    // Draft values are intentionally sampled only when entering a record type.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type])

  useEffect(() => {
    if (type !== 'VACCINE' || !draft.babyId) {
      setVaccineSuggestions([])
      setVaccineSuggestionsLoading(false)
      return
    }

    let cancelled = false
    setVaccineSuggestionsLoading(true)
    fetch(`/api/health?babyId=${draft.babyId}&type=VACCINE`)
      .then(async response => {
        if (!response.ok) throw new Error('获取疫苗记录失败')
        return response.json()
      })
      .then(records => {
        if (!cancelled) setVaccineSuggestions(buildVaccineSuggestions(Array.isArray(records) ? records : []))
      })
      .catch(error => {
        console.error(error)
        if (!cancelled) setVaccineSuggestions([])
      })
      .finally(() => {
        if (!cancelled) setVaccineSuggestionsLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [draft.babyId, type])

  useEffect(() => {
    if (submitError) setSubmitError('')
    // Only clear server errors; inline validation should stay visible and update after submit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft])

  const feedingValues: FeedingFieldValues = useMemo(() => ({
    leftBreastDuration: draft.leftBreastDuration,
    rightBreastDuration: draft.rightBreastDuration,
    breastMilkAmount: draft.breastMilkAmount,
    formulaAmount: draft.formulaAmount,
    solidFoodName: draft.solidFoodName,
    solidFoodAmount: draft.solidFoodAmount,
  }), [draft])

  const healthValues: HealthFieldValues = useMemo(() => ({
    weight: draft.weight,
    height: draft.height,
    temperature: draft.temperature,
    medicationName: draft.medicationName,
    medicationDose: draft.medicationDose,
    vaccineName: draft.vaccineName,
    vaccineManufacturer: draft.vaccineManufacturer,
    vaccineDoseNumber: draft.vaccineDoseNumber,
    vaccineTotalDoses: draft.vaccineTotalDoses,
    diaperType: draft.diaperType,
    diaperStatus: draft.diaperStatus,
    adGiven: draft.adGiven,
    vitaminDGiven: draft.vitaminDGiven,
    customName: draft.customName,
    sleepStartTime: draft.sleepStartTime,
    sleepEndTime: draft.sleepEndTime,
    sleepQuality: draft.sleepQuality,
    toothCodes: draft.toothCodes,
  }), [draft])

  const validationMessage = useMemo(() => {
    if (!draft.babyId) return '请先选择宝宝'
    if(type==='SLEEP'&&!draft.sleepEndTime)return '请选择醒来时间'
    if (kind === 'feeding') return getFeedingValidationMessage(type as FeedingType, feedingValues)
    if (kind === 'health') return getHealthFieldValidationMessage(type as HealthType, type === 'SLEEP' ? {
      ...healthValues,
      sleepStartTime: resolveSleepTimerTime(draft.sleepStartTime, draft.sleepTimerStartTime),
      sleepEndTime: draft.sleepEndTime ? resolveSleepTimerTime(draft.sleepEndTime, draft.sleepTimerEndTime) : '',
    } : healthValues)
    if (!draft.memoTitle.trim()) return '请输入备忘标题'
    return ''
  }, [draft.babyId, draft.memoTitle, draft.sleepStartTime, draft.sleepEndTime, draft.sleepTimerStartTime, draft.sleepTimerEndTime, feedingValues, healthValues, kind, type])

  const update = (patch: DraftPatch) => onChange(patch)

  const applyVaccineSuggestion = (suggestion: VaccineSuggestion) => {
    setSelectedVaccineSuggestionKey(suggestion.key)
    update({
      vaccineName: suggestion.vaccineName,
      vaccineManufacturer: suggestion.vaccineManufacturer,
      vaccineDoseNumber: String(suggestion.nextDoseNumber),
      vaccineTotalDoses: String(suggestion.totalDoses),
    })
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (submitLock.current) return
    setSubmitAttempted(true)

    if (validationMessage) {
      window.requestAnimationFrame(() => {
        const firstInput = formRef.current?.querySelector<HTMLElement>('input:not([type="hidden"]), textarea, select')
        firstInput?.focus()
      })
      return
    }

    submitLock.current = true
    setLoading(true)
    setSubmitError('')

    try {
      let endpoint = '/api/feeding'
      let method: 'POST' | 'PUT' = 'POST'
      let body: Record<string, unknown>
      const isClosingOngoingSleep = type === 'SLEEP' && Boolean(draft.editingRecordId)

      if (kind === 'feeding') {
        body = {
          babyId: draft.babyId,
          type,
          startTime: toBeijingISO(draft.eventTime || getBeijingNow()),
          notes: draft.notes.trim() || null,
          ...buildFeedingRecordPayload(type as FeedingType, feedingValues),
        }
      } else if (kind === 'health') {
        endpoint = isClosingOngoingSleep
          ? `/api/health/${draft.editingRecordId}?babyId=${encodeURIComponent(draft.babyId)}`
          : '/api/health'
        method = isClosingOngoingSleep ? 'PUT' : 'POST'
        const recordTime = type === 'SLEEP'
          ? draft.sleepEndTime || draft.sleepStartTime || draft.eventTime || getBeijingNow()
          : draft.eventTime || getBeijingNow()
        body = {
          babyId: draft.babyId,
          type,
          recordedAt: toBeijingISO(recordTime),
          notes: draft.notes.trim() || null,
          ...buildHealthRecordPayload(type as HealthType, healthValues),
        }
      } else {
        endpoint = '/api/memo'
        body = {
          babyId: draft.babyId,
          title: draft.memoTitle.trim(),
          content: draft.memoContent.trim() || null,
          scheduledAt: toBeijingISO(draft.eventTime || getBeijingNow()),
        }
      }

      if(type==='SLEEP'){
        body.sleepStartTime = resolveSleepTimerTime(draft.sleepStartTime, draft.sleepTimerStartTime)
        body.sleepEndTime = resolveSleepTimerTime(draft.sleepEndTime, draft.sleepTimerEndTime)
        body.recordedAt = body.sleepEndTime
        const res=await fetch(`/api/health?babyId=${encodeURIComponent(draft.babyId)}&date=${draft.sleepStartTime.slice(0,10)}&type=SLEEP`)
        if(res.ok){const rows=await res.json();const conflict=rows.find((row:{id:string;sleepStartTime:string;sleepEndTime:string|null})=>row.id!==draft.editingRecordId&&row.sleepStartTime&&Date.parse(row.sleepStartTime)<Date.parse(body.sleepEndTime as string)&&(!row.sleepEndTime||Date.parse(row.sleepEndTime)>Date.parse(body.sleepStartTime as string)))
          if(conflict)throw new Error(`与 ${formatBeijingTime(conflict.sleepStartTime)} 开始的睡眠重叠，请核对时间。`)
        }
      }
      const response = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || '保存失败，请重试')

      invalidateRecordRelatedCaches(draft.babyId)
      window.sessionStorage.setItem('record_saved_ts', String(Date.now()))
      window.sessionStorage.removeItem('baby-feed:add-record-feeding-draft')
      window.sessionStorage.removeItem('baby-feed:add-record-health-draft')
      window.sessionStorage.removeItem('baby-feed:add-record-memo-draft')
      window.sessionStorage.removeItem('baby-feed:add-record-shared-draft')

      onSaved({
        id: result.id,
        kind,
        babyId: draft.babyId,
        summary: (draft.backfill ? dayText((type==='SLEEP'?draft.sleepStartTime:draft.eventTime).slice(0,10))+' '+(type==='SLEEP'?draft.sleepStartTime:draft.eventTime).slice(11)+' · ':'')+(isClosingOngoingSleep ? '已结束睡眠' : buildSummary(type, draft)),
        isUpdate: isClosingOngoingSleep,
      })
    } catch (error) {
      submitLock.current = false
      setSubmitError(error instanceof Error ? error.message : '保存失败，请重试')
    } finally {
      setLoading(false)
    }
  }

  const isClosingOngoingSleep = type === 'SLEEP' && Boolean(draft.editingRecordId)
  const activeSleepTimer = !draft.backfill && !isClosingOngoingSleep && timer?.kind === 'sleep' && timer.babyId === draft.babyId ? timer : null
  const sleepElapsed = activeSleepTimer ? Math.max(0, Math.floor((timerNow - activeSleepTimer.startedAt) / 1000)) : 0
  const timerIsRunningForThisType = (type === 'SLEEP' && Boolean(activeSleepTimer))
  const isLiveTimerMode = !draft.backfill && !draft.feedingEnd && (type === 'SLEEP' && !isClosingOngoingSleep) && timerMode === 'timer'
  const showFormActions = !timerIsRunningForThisType && !isLiveTimerMode

  const renderTimerChoice = () => {
    if (type !== 'SLEEP' || timerIsRunningForThisType || isClosingOngoingSleep || draft.backfill || draft.feedingEnd) return null
    const choices = [
      {
        mode: 'timer' as const,
        title: '现在入睡',
        description: '开始计时',
        icon: Timer,
      },
      {
        mode: 'manual' as const,
        title: '补记睡眠',
        description: '填写起止',
        icon: PenLine,
      },
    ]

    return (
      <fieldset className="mb-4">
        <legend className="mb-1.5 text-sm font-medium text-foreground-soft">记录方式</legend>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="记录方式">
          {choices.map(choice => {
            const selected = timerMode === choice.mode
            const ChoiceIcon = choice.icon
            return (
              <button
                key={choice.mode}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setTimerMode(choice.mode)}
                className={`relative flex min-h-[68px] items-center gap-2.5 rounded-lg border py-2 pl-2.5 pr-7 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 ${selected
                  ? 'border-plum-300 bg-plum-50/70'
                  : 'border-border-strong bg-white hover:border-border-strong hover:bg-surface-muted'
                }`}
              >
                <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${selected
                    ? 'bg-white text-plum-600'
                    : 'bg-surface-sunken text-foreground-soft'
                  }`}>
                  <ChoiceIcon size={17} aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-foreground">{choice.title}</span>
                  <span className="mt-0.5 block truncate text-xs text-foreground-soft">{choice.description}</span>
                </span>
                {selected ? <CircleCheck size={16} className={`absolute right-2 top-2 ${'text-plum-600'}`} aria-hidden="true" /> : null}
              </button>
            )
          })}
        </div>
      </fieldset>
    )
  }

  useEffect(() => {
    if (activeSleepTimer && timerMode !== 'timer') setTimerMode('timer')
  }, [activeSleepTimer, timerMode])

  const renderSleepTimer = () => {
    if (!activeSleepTimer) {
      return (
        <div className="rounded-lg border border-plum-100 bg-plum-50/60 p-4">
          <p className="text-sm font-medium text-foreground">宝宝准备睡觉了吗？</p>
          <p className="mt-1 text-sm text-foreground-soft">开始后会同步保存到云端，跨设备或次日都能一键结束睡眠。</p>
          {sleepTimerError ? (
            <p role="alert" className="mt-2 text-xs text-red-600">{sleepTimerError}</p>
          ) : null}
          <button
            type="button"
            disabled={sleepTimerBusy || !draft.babyId}
            onClick={() => void onStartSleepTimer(draft.babyId)}
            className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-plum-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-plum-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-plum-500 focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-70"
          >
            {sleepTimerBusy ? <><Loader2 size={17} className="animate-spin" />保存中...</> : <><MoonIcon />开始睡眠</>}
          </button>
        </div>
      )
    }

    return (
      <div className="rounded-lg border border-plum-200 bg-plum-50/70 p-4 text-center">
        <p className="text-sm font-medium text-plum-800">
          宝宝正在睡
        </p>
        <p className="mt-2 font-mono text-3xl font-semibold tabular-nums text-foreground">{formatElapsed(sleepElapsed)}</p>
        <div className="mt-3"><RecordClock label="入睡时间" value={localOf(activeSleepTimer.startedAt)} onChange={onAdjustTimer} disabled={sleepTimerBusy}/></div>
        {sleepTimerError ? (
          <p role="alert" className="mt-2 text-xs text-red-600">{sleepTimerError}</p>
        ) : null}
        <button type="button" disabled={sleepTimerBusy} onClick={() => { onFinishTimer(); setTimerMode('manual') }} className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:opacity-70">
          <Check size={17} />醒了，确认时间
        </button>
        <button
          type="button"
          disabled={sleepTimerBusy}
          onClick={() => void onCancelSleepTimer()}
          className="mt-2 min-h-9 w-full rounded-lg text-xs font-medium text-foreground-muted hover:bg-plum-100/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-plum-500 disabled:opacity-70"
        >
          取消本次入睡
        </button>
      </div>
    )
  }

  const renderFields = () => {
    if (kind === 'feeding') {
      return (
        <FeedingRecordFields
          type={type as FeedingType}
          breastMode={type === 'BREAST_MILK_BOTTLE' ? 'bottle' : 'direct'}
          mode="edit"
          values={feedingValues}
          setters={{
            setType: () => {},
            setBreastMode: () => {},
            setLeftBreastDuration: value => update({ leftBreastDuration: value, measuredSeconds: undefined }),
            setRightBreastDuration: value => update({ rightBreastDuration: value, measuredSeconds: undefined }),
            setBreastMilkAmount: value => update({ breastMilkAmount: value }),
            setFormulaAmount: value => update({ formulaAmount: value }),
            setSolidFoodName: value => update({ solidFoodName: value }),
            setSolidFoodAmount: value => update({ solidFoodAmount: value }),
          }}
        />
      )
    }

    if (kind === 'health') {
      if (type === 'SLEEP' && (activeSleepTimer || isLiveTimerMode)) return renderSleepTimer()
      return (
        <HealthRecordFields
          type={type as HealthType}
          mode="edit"
          babyId={draft.babyId}
          recordedAt={draft.eventTime}
          values={healthValues}
          validationMessage={submitAttempted ? validationMessage : ''}
          vaccineSuggestions={vaccineSuggestions}
          vaccineSuggestionsLoading={vaccineSuggestionsLoading}
          selectedVaccineSuggestionKey={selectedVaccineSuggestionKey || findSelectedVaccineSuggestion(vaccineSuggestions, healthValues)?.key || ''}
          onApplyVaccineSuggestion={applyVaccineSuggestion}
          setters={{
            setWeight: value => update({ weight: value }),
            setHeight: value => update({ height: value }),
            setTemperature: value => update({ temperature: value }),
            setMedicationName: value => update({ medicationName: value }),
            setMedicationDose: value => update({ medicationDose: value }),
            setVaccineName: value => update({ vaccineName: value }),
            setVaccineManufacturer: value => update({ vaccineManufacturer: value }),
            setVaccineDoseNumber: value => update({ vaccineDoseNumber: value }),
            setVaccineTotalDoses: value => update({ vaccineTotalDoses: value }),
            setDiaperType: value => update({ diaperType: value }),
            setDiaperStatus: value => update({ diaperStatus: value }),
            setAdGiven: value => update({ adGiven: value }),
            setVitaminDGiven: value => update({ vitaminDGiven: value }),
            setCustomName: value => update({ customName: value }),
            setSleepStartTime: value => update({ sleepStartTime: value }),
            setSleepEndTime: value => update({ sleepEndTime: value }),
            setSleepQuality: value => update({ sleepQuality: value }),
            setToothCodes: value => update({ toothCodes: value }),
          }}
        />
      )
    }

    return (
      <div className="space-y-4">
        <div>
          <label htmlFor="composer-memo-title" className="mb-1.5 block text-sm font-medium text-foreground-soft">备忘标题 <span className="text-red-600">*</span></label>
          <input id="composer-memo-title" value={draft.memoTitle} onChange={event => update({ memoTitle: event.target.value })} maxLength={100} autoFocus placeholder="例如：接种第二针乙肝疫苗" aria-invalid={submitAttempted && !draft.memoTitle.trim()} className="min-h-12 w-full rounded-lg border border-border-strong bg-white px-3.5 text-base text-foreground outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-100" />
        </div>
        <div>
          <label htmlFor="composer-memo-content" className="mb-1.5 block text-sm font-medium text-foreground-soft">详细描述 <span className="font-normal text-foreground-muted">（可选）</span></label>
          <textarea id="composer-memo-content" value={draft.memoContent} onChange={event => update({ memoContent: event.target.value })} maxLength={500} rows={3} placeholder="添加需要记住的内容" className="w-full resize-none rounded-lg border border-border-strong bg-white px-3.5 py-3 text-base text-foreground outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-100" />
        </div>
      </div>
    )
  }

  return (
    <form ref={formRef} onSubmit={handleSubmit} className="record-composer flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-5 pt-5 sm:px-6">
        <div className="mx-auto max-w-xl">
          {babies.length > 1 && !timerIsRunningForThisType && !isClosingOngoingSleep && !draft.feedingEnd ? (
            <div className="mb-5">
              <label htmlFor="composer-baby" className="mb-1.5 block text-sm font-medium text-foreground-soft">记录宝宝</label>
              <select id="composer-baby" value={draft.babyId} onChange={event => update({ babyId: event.target.value })} className="min-h-12 w-full rounded-lg border border-border-strong bg-white py-2 pl-3.5 pr-10 text-base font-medium text-foreground focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100">
                {babies.map(baby => <option key={baby.id} value={baby.id} disabled={baby.role==='VIEWER'}>{baby.name}{baby.role==='VIEWER'?'（只读）':''}</option>)}
              </select>
            </div>
          ) : null}

          {renderTimerChoice()}

          {showFormActions && kind!=='memo' && type!=='SLEEP'&&<div className="mb-3">
            <RecordClock label={type==='DIAPER'?'更换时间':type==='SOLID_FOOD'?'进食时间':kind==='feeding'?'开始时间':'记录时间'} value={draft.eventTime} onChange={v=>update({eventTime:v})}/>
          </div>}
          <div className="composer-fields">
            {renderFields()}
          </div>

          {showFormActions ? (
            <div className="mt-5 border-t border-border-soft pt-4">
              {kind === 'memo' ? (
                <RecordClock label="备忘时间" future value={draft.eventTime} onChange={v=>update({eventTime:v})}/>
              ) : (
                <>
                  {type !== 'CUSTOM' ? <button type="button" onClick={()=>setNotesOpen(v=>!v)} aria-expanded={notesOpen} className="flex min-h-11 items-center gap-1.5 text-sm text-foreground-soft"><MessageSquarePlus size={17}/>{notesOpen?'收起备注':'添加备注'}</button>:null}
                  {notesOpen ? (
                    <div className="mt-3">
                      <label htmlFor="composer-notes" className="mb-1.5 block text-sm font-medium text-foreground-soft">备注 <span className="font-normal text-foreground-muted">（可选）</span></label>
                      <textarea id="composer-notes" value={draft.notes} onChange={event => update({ notes: event.target.value })} rows={2} placeholder="添加这次记录的补充信息" className="w-full resize-none rounded-lg border border-border-strong bg-white px-3.5 py-3 text-base text-foreground outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100" />
                    </div>
                  ) : null}
                </>
              )}
            </div>
          ) : null}
        </div>
      </div>

      {showFormActions ? (
        <div className="border-t border-border-strong bg-white px-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] pt-3 sm:px-6 sm:pb-4">
          <div className="mx-auto max-w-xl">
            {submitError ? (
              <div role="alert" className="mb-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700">
                <AlertCircle size={17} className="mt-0.5 shrink-0" />{submitError}
              </div>
            ) : submitAttempted && validationMessage ? (
              <div role="alert" className="mb-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
                <AlertCircle size={17} className="mt-0.5 shrink-0" />{validationMessage}
              </div>
            ) : null}
            <button type="submit" disabled={loading || babies.length === 0} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-button gradient-primary px-4 text-base font-semibold text-white shadow-elevated transition hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-stone-300 disabled:shadow-none">
              {loading ? <><Loader2 size={18} className="animate-spin" />保存中...</> : <><Check size={18} />{isClosingOngoingSleep ? '确认醒来并保存' : `保存${meta.label}记录`}</>}
            </button>
          </div>
        </div>
      ) : null}
    </form>
  )
}

function MoonIcon() {
  return <Play size={17} aria-hidden="true" />
}
