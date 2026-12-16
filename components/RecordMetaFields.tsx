'use client'

import RecordClock from '@/components/RecordClock'

interface RecordTimeFieldProps {
  label?: string
  value: string
  onChange: (value: string) => void
  mode?: 'create' | 'edit'
}

interface RecordNotesFieldProps {
  label?: string
  value: string
  onChange: (value: string) => void
  mode?: 'create' | 'edit'
  rows?: number
  placeholder?: string
  clearable?: boolean
}

export function RecordTimeField({
  label = '记录时间',
  value,
  onChange,
  mode = 'create',
}: RecordTimeFieldProps) {
  const wrapperClassName = mode === 'create'
    ? 'rounded-2xl border border-border-soft bg-white p-2.5 shadow-sm sm:p-3'
    : ''
  return <div className={wrapperClassName}><RecordClock label={label} value={value} onChange={onChange}/></div>
}

export function RecordNotesField({
  label = '备注（可选）',
  value,
  onChange,
  mode = 'create',
  rows = 2,
  placeholder = '添加备注...',
  clearable = true,
}: RecordNotesFieldProps) {
  const wrapperClassName = mode === 'create'
    ? 'rounded-2xl border border-border-soft bg-white p-3.5 shadow-sm sm:p-4'
    : ''
  const textareaClassName = mode === 'create'
    ? 'w-full resize-none rounded-xl border border-border-strong px-3.5 py-2.5 text-sm outline-none transition focus:border-transparent focus:ring-2 focus:ring-brand-500'
    : 'w-full resize-none rounded-xl border border-border-strong px-4 py-3 text-base outline-none focus:border-transparent focus:ring-2 focus:ring-brand-500'

  return (
    <div className={wrapperClassName}>
      <div className="mb-1.5 flex items-center justify-between gap-3">
        <label className="block text-sm font-medium text-foreground-soft">
          {label}
        </label>
        {clearable && value ? (
          <button
            type="button"
            onClick={() => onChange('')}
            className="mobile-touch-target rounded-lg bg-surface-muted px-2 py-1 text-[11px] font-medium text-foreground-muted transition hover:bg-surface-sunken hover:text-foreground-soft"
          >
            清空
          </button>
        ) : null}
      </div>
      <textarea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        rows={rows}
        className={textareaClassName}
        placeholder={placeholder}
      />
    </div>
  )
}
