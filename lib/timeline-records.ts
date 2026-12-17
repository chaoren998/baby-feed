import type { DisplayRecord, HealthRecordDisplay, FeedingRecordDisplay } from './record-display.tsx'
import { formatBeijingTime, formatDurationChinese, extractDateStr, getBeijingToday } from './time.ts'
import { nursingSeconds, formatNursingSide } from './nursing-records.ts'
import { diaperDetails } from './diaper-details.ts'
import { buildSleepCycleDays } from './sleep-trend.ts'
import { formatToothNames } from './tooth-eruptions.ts'

export type TimelineRecord = DisplayRecord & { babyId: string }
export type TimelineCategory = 'all' | 'feeding' | 'sleep' | 'diaper' | 'health'
export interface TimelineLines { name: string; value: string; details: string[]; ongoing?: boolean }
export interface TimelineContext { id: string; type: string; recordType: string; time: string }

export function timelineCategory(record: DisplayRecord): Exclude<TimelineCategory, 'all'> {
  return record.recordType === 'feeding' ? 'feeding' : record.type === 'SLEEP' ? 'sleep' : record.type === 'DIAPER' ? 'diaper' : 'health'
}

export function timelineEventTime(record: DisplayRecord): string {
  return record.recordType === 'feeding' ? record.startTime : record.type === 'SLEEP' ? record.sleepStartTime || record.recordedAt : record.recordedAt
}

export function timelineDisplayTime(record: DisplayRecord, day: string): string {
  if (record.recordType === 'health' && record.type === 'SLEEP' && record.sleepStartTime && extractDateStr(record.sleepStartTime) !== day) return record.sleepEndTime || record.recordedAt
  return timelineEventTime(record)
}

export function sortTimelineRecords(records: TimelineRecord[], day: string): TimelineRecord[] {
  return [...records].sort((a, b) => Date.parse(timelineDisplayTime(b, day)) - Date.parse(timelineDisplayTime(a, day)))
}

export function timelineDateLabel(date: string, today = getBeijingToday()): string {
  const gap = Math.round((Date.parse(today) - Date.parse(date)) / 86400000)
  if (gap === 0) return '今天'
  if (gap === 1) return '昨天'
  if (gap === 2) return '前天'
  return `${date.slice(0, 4) !== today.slice(0, 4) ? date.slice(0, 4) + '年' : ''}${Number(date.slice(5, 7))}月${Number(date.slice(8, 10))}日`
}

export function timelineRange(start: string, end: string | null | undefined, day: string): string {
  const moment = (value: string) => {
    const date = extractDateStr(value)
    return `${date === day ? '' : `${Number(date.slice(5, 7))}月${Number(date.slice(8, 10))}日 `}${formatBeijingTime(value)}`
  }
  return end ? `${moment(start)} — ${moment(end)}` : `${moment(start)} 开始`
}

function secondsLabel(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds))
  const minutes = Math.floor(safe / 60), rest = safe % 60
  return rest ? `${minutes ? formatDurationChinese(minutes, true) : ''}${rest}秒` : formatDurationChinese(minutes, true)
}

export function timelineRecordLines(record: DisplayRecord, day: string, now = Date.now()): TimelineLines {
  if (record.recordType === 'feeding') {
    switch (record.type) {
      case 'BREAST_MILK': return { name: '亲喂', value: `${formatNursingSide('左', record.leftBreastSeconds, record.leftBreastDuration, true)} · ${formatNursingSide('右', record.rightBreastSeconds, record.rightBreastDuration, true)}`, details: [timelineRange(record.startTime, record.endTime, day)] }
      case 'BREAST_MILK_BOTTLE': return { name: '瓶喂', value: record.breastMilkAmount == null ? '未填写奶量' : `${record.breastMilkAmount}ml`, details: [] }
      case 'FORMULA': return { name: '奶粉', value: record.formulaAmount == null ? '未填写奶量' : `${record.formulaAmount}ml`, details: [] }
      case 'SOLID_FOOD': return { name: '辅食', value: record.solidFoodAmount || '', details: record.solidFoodName ? [record.solidFoodName] : [] }
    }
  }
  const health = record as HealthRecordDisplay
  switch (record.type) {
    case 'SLEEP': {
      const start = health.sleepStartTime, end = health.sleepEndTime
      const valid = start && Number.isFinite(Date.parse(start))
      if (!valid) return { name: '睡眠', value: '时间未填写', details: [] }
      const seconds = Math.max(0, Math.floor(((end ? Date.parse(end) : now) - Date.parse(start)) / 1000))
      return { name: '睡眠', value: end ? secondsLabel(seconds) : now === 0 ? '计时中' : seconds <= 86400 ? `已睡${secondsLabel(seconds)}` : '未结束', details: [timelineRange(start, end, day)], ongoing: !end }
    }
    case 'DIAPER': {
      const stool = diaperDetails(health)
      const name = health.diaperType === 'PEE' ? '小便' : health.diaperType === 'POOP' ? '大便' : '大小便'
      const hasStool = health.diaperType !== 'PEE'
      const lines = [hasStool ? [stool.stoolColor, ...stool.stoolShapes].filter(Boolean).join(' · ') : '', stool.diaperRash == null ? '' : `红屁股：${stool.diaperRash ? '有' : '没有'}`].filter(Boolean)
      return { name, value: hasStool ? stool.stoolAmount || '' : '', details: lines }
    }
    case 'AD_VITAMIN': return { name: '营养补充', value: [health.adGiven ? 'AD' : '', health.vitaminDGiven ? '维生素D' : ''].filter(Boolean).join(' · ') || (health.adGiven === false ? '未服用' : '状态未填写'), details: [] }
    case 'WEIGHT': return { name: '体重', value: health.weight == null ? '未填写' : `${health.weight}kg`, details: [] }
    case 'HEIGHT': return { name: '身高', value: health.height == null ? '未填写' : `${health.height}cm`, details: [] }
    case 'TEMPERATURE': return { name: '体温', value: health.temperature == null ? '未填写' : `${health.temperature}°C`, details: [] }
    case 'MEDICATION': return { name: '服药', value: health.medicationDose || '', details: health.medicationName ? [health.medicationName] : [] }
    case 'VACCINE': return { name: '疫苗', value: health.vaccineDoseNumber && health.vaccineTotalDoses ? `第${health.vaccineDoseNumber}/${health.vaccineTotalDoses}针` : '', details: health.vaccineName ? [health.vaccineName] : [] }
    case 'TOOTH_ERUPTION': return { name: '长牙', value: health.toothEruptions?.length ? `${health.toothEruptions.length}颗` : '牙位未填写', details: health.toothEruptions?.length ? [formatToothNames(health.toothEruptions.map(t => t.toothCode))] : [] }
    case 'CUSTOM': return { name: health.customName?.trim() || '自定义', value: '', details: [] }
    default: return { name: '记录', value: '', details: [] }
  }
}

export function timelineContext(records: DisplayRecord[]): TimelineContext[] {
  return records.map(record => ({ id: record.id, type: record.type, recordType: record.recordType, time: timelineEventTime(record) }))
}

/** 喂奶三种方式仍合并计算；其他项目按各自类型计算开始到开始的间隔。 */
export function timelineIntervals(context: TimelineContext[]): Map<string, string> {
  const map = new Map<string, string>(), previous = new Map<string, number>()
  const unique = new Map(context.map(row => [row.id, row]))
  const rows = [...unique.values()].filter(row => Number.isFinite(Date.parse(row.time))).sort((a, b) => Date.parse(a.time) - Date.parse(b.time) || a.id.localeCompare(b.id))
  for (const row of rows) {
    const group = ['BREAST_MILK', 'BREAST_MILK_BOTTLE', 'FORMULA'].includes(row.type) ? 'milk' : row.type
    const time = Date.parse(row.time), last = previous.get(group)
    if (last != null) map.set(row.id, formatDurationChinese(Math.max(0, Math.round((time - last) / 60000)), true))
    previous.set(group, time)
  }
  return map
}

export function timelineSummary(records: DisplayRecord[], day: string, now = Date.now()) {
  const items: { label: string; tone: string }[] = []
  const rows = (type: string) => records.filter(r => r.type === type)
  const breast = rows('BREAST_MILK') as FeedingRecordDisplay[]
  if (breast.length) {
    const left = breast.reduce((sum, r) => sum + nursingSeconds(r).left, 0), right = breast.reduce((sum, r) => sum + nursingSeconds(r).right, 0)
    items.push({ label: `亲喂 ${breast.length}次 ${secondsLabel(left + right)}（左${secondsLabel(left)} · 右${secondsLabel(right)}）`, tone: 'pink' })
  }
  for (const [type, name, field] of [['BREAST_MILK_BOTTLE', '瓶喂', 'breastMilkAmount'], ['FORMULA', '奶粉', 'formulaAmount']] as const) {
    const feedings = rows(type) as FeedingRecordDisplay[]
    if (feedings.length) items.push({ label: `${name} ${feedings.length}次 ${feedings.reduce((sum, r) => sum + (r[field] || 0), 0)}ml`, tone: type === 'FORMULA' ? 'brand' : 'pink' })
  }
  const sleeps = rows('SLEEP') as HealthRecordDisplay[]
  const cycle = buildSleepCycleDays(sleeps.filter(r => r.sleepStartTime).map(r => ({ id: r.id, startTime: r.sleepStartTime!, endTime: r.sleepEndTime || null })), { nowMs: now }).find(d => d.date === day)
  if (sleeps.length) {
    const open = sleeps.filter(r => r.sleepStartTime && !r.sleepEndTime).length
    const label = cycle?.sleepCount ? `睡眠 ${cycle.sleepCount}次 ${formatDurationChinese(cycle.totalMinutes, true)}` : '睡眠'
    const carry = sleeps.some(r => r.sleepEndTime && extractDateStr(r.sleepEndTime) > day)
    items.push({ label: label + (open ? ` · ${open}次未结束` : '') + (carry ? ' · 含跨日睡眠' : ''), tone: 'plum' })
  }
  const diapers = rows('DIAPER') as HealthRecordDisplay[]
  if (diapers.length) items.push({ label: `尿布 ${diapers.length}次（小便${diapers.filter(r => r.diaperType !== 'POOP').length} · 大便${diapers.filter(r => r.diaperType !== 'PEE').length}）`, tone: 'amber' })
  const others = [['SOLID_FOOD', '辅食'], ['AD_VITAMIN', '营养补充'], ['WEIGHT', '体重'], ['HEIGHT', '身高'], ['TEMPERATURE', '体温'], ['MEDICATION', '服药'], ['VACCINE', '疫苗'], ['TOOTH_ERUPTION', '长牙'], ['CUSTOM', '自定义']]
  for (const [type, name] of others) if (rows(type).length) items.push({ label: `${name} ${rows(type).length}次`, tone: 'muted' })
  return items
}

export function nextTimelineDay(last: string, validDates: string[]): string | null {
  const yesterday = new Date(Date.parse(last + 'T12:00:00Z') - 86400000).toISOString().slice(0, 10)
  const oldest = [...validDates].sort()[0]
  return oldest && yesterday >= oldest ? yesterday : null
}
