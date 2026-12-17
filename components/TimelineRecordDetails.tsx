'use client'

import { useEffect, useRef } from 'react'
import { Pencil, X } from 'lucide-react'
import AdaptiveDialog from './AdaptiveDialog'
import { timelineRecordLines, timelineRange, timelineEventTime, type TimelineRecord } from '@/lib/timeline-records'
import { formatBeijingDateTimeLabel } from '@/lib/time'
import { diaperDetails } from '@/lib/diaper-details'
import { formatToothNames } from '@/lib/tooth-eruptions'
import { nursingSeconds, formatNursingSide } from '@/lib/nursing-records'
import type { HealthRecordDisplay } from '@/lib/record-display'

interface Props { record: TimelineRecord; date: string; interval?: string; readOnly: boolean; onClose: () => void; onEdit: () => void }

export default function TimelineRecordDetails({ record, date, interval, readOnly, onClose, onEdit }: Props) {
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    panel.current?.querySelector<HTMLElement>('button')?.focus()
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); onClose() }
      if (event.key === 'Tab') {
        const buttons = Array.from(panel.current?.querySelectorAll<HTMLElement>('button:not([disabled])') || [])
        const first = buttons[0], last = buttons[buttons.length - 1]
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
      }
    }
    document.addEventListener('keydown', key)
    return () => { document.body.style.overflow = overflow; document.removeEventListener('keydown', key); previous?.focus({ preventScroll: true }) }
  }, [onClose])
  const lines = timelineRecordLines(record, date)
  const rows: { label: string; value: string }[] = []
  const add = (label: string, value: unknown) => { if (value !== null && value !== undefined && value !== '') rows.push({ label, value: String(value) }) }
  add('记录时间', formatBeijingDateTimeLabel(timelineEventTime(record)))
  if (record.recordType === 'feeding') {
    if (record.type === 'BREAST_MILK') {
      add('左侧时长', formatNursingSide('', record.leftBreastSeconds, record.leftBreastDuration))
      add('右侧时长', formatNursingSide('', record.rightBreastSeconds, record.rightBreastDuration))
      add('合计时长', `${nursingSeconds(record).total}秒`)
      add('起止时间', timelineRange(record.startTime, record.endTime, date))
    } else if (record.type === 'SOLID_FOOD') { add('食物', record.solidFoodName); add('份量', record.solidFoodAmount) }
    else add('奶量', lines.value)
  } else {
    const health = record as HealthRecordDisplay
    switch (health.type) {
      case 'SLEEP':
        add('入睡时间', health.sleepStartTime ? formatBeijingDateTimeLabel(health.sleepStartTime) : '未填写')
        add('醒来时间', health.sleepEndTime ? formatBeijingDateTimeLabel(health.sleepEndTime) : '未结束')
        add('时长', lines.value); add('睡眠质量', health.sleepQuality)
        break
      case 'DIAPER': {
        const stool = diaperDetails(health)
        add('尿布状态', lines.name)
        if (health.diaperType !== 'PEE') { add('颜色', stool.stoolColor); add('形状', stool.stoolShapes.join('、')); add('量级', stool.stoolAmount) }
        add('红屁股', stool.diaperRash == null ? '未观察' : stool.diaperRash ? '有' : '没有')
        add('其他状态', health.diaperStatus)
        break
      }
      case 'VACCINE': add('疫苗名称', health.vaccineName); add('生产厂商', health.vaccineManufacturer); add('针次', lines.value); break
      case 'MEDICATION': add('药物名称', health.medicationName); add('剂量', health.medicationDose); break
      case 'TOOTH_ERUPTION': add('牙位', formatToothNames((health.toothEruptions || []).map(t => t.toothCode))); add('颗数', lines.value); break
      case 'AD_VITAMIN': add('AD', health.adGiven == null ? '未记录' : health.adGiven ? '已补充' : '未补充'); add('维生素D', health.vitaminDGiven == null ? '未记录' : health.vitaminDGiven ? '已补充' : '未补充'); break
      default: add('记录内容', lines.value)
    }
  }
  add('备注', record.notes)
  add('距离上次', interval)
  return <AdaptiveDialog ref={panel} labelledBy="timeline-details-title" onDismiss={onClose} maxWidthClassName="sm:max-w-lg">
    <header className="flex min-h-16 items-center justify-between border-b border-border-soft px-4">
      <h2 id="timeline-details-title" className="text-lg font-semibold">{lines.name}详情</h2>
      <button type="button" aria-label="关闭详情" onClick={onClose} className="flex h-11 w-11 items-center justify-center rounded-lg bg-transparent text-foreground-muted"><X size={20}/></button>
    </header>
    <dl className="overflow-y-auto px-4 py-2">{rows.map((row, index) => <div key={index} className="grid grid-cols-[5rem_minmax(0,1fr)] gap-3 border-b border-border-soft py-3 last:border-0"><dt className="text-sm text-foreground-muted">{row.label}</dt><dd className="whitespace-pre-wrap break-words text-sm text-foreground">{row.value}</dd></div>)}</dl>
    {!readOnly && <footer className="border-t border-border-soft p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]"><button type="button" onClick={onEdit} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-button gradient-primary font-semibold text-white"><Pencil size={16}/>修改记录</button></footer>}
  </AdaptiveDialog>
}
