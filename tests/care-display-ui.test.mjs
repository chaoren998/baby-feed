import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { formatNursingSide } from '../lib/nursing-records.ts'

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8')

test('home and timeline use the same concise nursing title and retain both side durations', () => {
  const display = read('lib/record-display.tsx')
  const title = display.slice(display.indexOf('export function formatBreastFeedingDetails'), display.indexOf('export function getRecordIcon'))
  assert.match(title, /return `亲喂（/)
  assert.match(title, /formatNursingSide\('左', record.leftBreastSeconds, record.leftBreastDuration, true\)/)
  assert.match(title, /formatNursingSide\('右', record.rightBreastSeconds, record.rightBreastDuration, true\)/)
  assert.match(read('components/Dashboard.tsx'), /getRecordTitle\(record as DisplayRecord\)/)
  assert.match(read('components/TimelineDayList.tsx'), /getRecordTitle\(record\)/)
  assert.match(read('components/TimelineEditRecordModal.tsx'), /case 'BREAST_MILK':\s*return '亲喂'/)
})

test('compact nursing labels keep exact seconds and fit short records without redundant zero minutes', () => {
  assert.equal(formatNursingSide('左', 24, 1, true), '左24秒')
  assert.equal(formatNursingSide('右', 0, 0, true), '右0分')
  assert.equal(formatNursingSide('左', 617, 10, true), '左10分17秒')
  assert.equal(formatNursingSide('右', null, 5, true), '右5分')
  assert.equal(formatNursingSide('左', null, null, true), '左未记录')
})

test('timeline, home and edit headings use concise bottle and formula names', () => {
  const display = read('lib/record-display.tsx')
  assert.match(display, /return `瓶喂 \$\{feeding.breastMilkAmount\}ml`/)
  assert.match(display, /return `奶粉 \$\{feeding.formulaAmount\}ml`/)
  const edit = read('components/TimelineEditRecordModal.tsx')
  assert.match(edit, /case 'BREAST_MILK_BOTTLE':\s*return '瓶喂'/)
  assert.match(edit, /case 'FORMULA':\s*return '奶粉'/)
})

test('ongoing sleep entry inherits the purple panel color and keeps its background transparent', () => {
  const dashboard = read('components/Dashboard.tsx')
  const entry = dashboard.slice(dashboard.indexOf('{sleep&&resolvedSelectedBabyId&&'), dashboard.indexOf('{breast &&'))
  assert.match(entry, /bg-plum-50/)
  assert.match(entry, /text-plum-700/)
  assert.match(entry, /className="[^"]*bg-transparent[^"]*text-inherit"/)
  assert.match(entry, /<Moon size=\{15\} className="shrink-0"/)
  assert.match(entry, /bg-plum-600[^"]*text-white/)
})

test('success toast is one line with a right-hand undo action below the iPhone safe area', () => {
  const provider = read('components/RecordComposerProvider.tsx')
  const toast = provider.slice(provider.indexOf('      {savedRecord ? ('))
  assert.match(toast, /data-record-toast=""/)
  assert.match(toast, /top-\[calc\(env\(safe-area-inset-top,0px\)\+0\.75rem\)\]/)
  assert.match(toast, /flex min-h-12[^"]*items-center/)
  assert.match(toast, /min-w-0 flex-1 truncate/)
  assert.match(toast, /toastError \|\| '记录成功'/)
  assert.match(toast, /!savedRecord.isUpdate/)
  assert.match(toast, /undoing \? '撤回中' : '撤回'/)
  assert.doesNotMatch(toast, /savedRecord.summary|继续记录|数据已经保存|flex-col|grid-cols/)
})

test('ongoing status follows the record name and notes use a one-line ellipsis with full details', () => {
  const list = read('components/TimelineDayList.tsx')
  assert.match(list, /data-record-name=""[^\n]*<strong[^>]*>\{lines.name\}<\/strong>\{lines.ongoing && <span data-record-status=""/)
  assert.equal((list.match(/data-record-status=""/g) || []).length, 1)
  assert.match(list, /data-record-note="" className="[^"]*block truncate[^"]*">\{record.notes\}/)
  assert.doesNotMatch(list, /line-clamp-2/)
  const details = read('components/TimelineRecordDetails.tsx')
  assert.match(details, /add\('备注', record.notes\)/)
  assert.match(details, /whitespace-pre-wrap break-words/)
})
