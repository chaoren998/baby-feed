import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { findReconcilableOpenSleep, findActiveOngoingSleep } from '../lib/sleep-trend.ts'
import { nursingInputError } from '../lib/nursing-records.ts'

const source = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8')

test('sleep completion and live start edits validate only their own times', () => {
  const editor = source('components/record-composer/RecordComposerEditor.tsx')
  const provider = source('components/RecordComposerProvider.tsx')
  assert.doesNotMatch(editor, /const conflict=|睡眠重叠|type=SLEEP/)
  const adjust = provider.slice(provider.indexOf('  const adjustTimer='), provider.indexOf('  const cancelSleepTimer'))
  assert.doesNotMatch(adjust, /const recent=|睡眠重叠|type=SLEEP/)
  assert.match(editor, /resolveSleepTimerTime\(draft.sleepStartTime/)
  assert.match(editor, /getHealthFieldValidationMessage/)
  assert.match(adjust, /method:'PUT'/)
  assert.match(provider, /if \(sleepTimer\?\.babyId === babyId\) return/)
})

test('sleep keeps start-before-end and past-time checks in its shared fields', () => {
  const fields = source('components/HealthRecordFields.tsx')
  assert.match(fields, /if \(end <= start\)/)
  assert.match(fields, /醒来时间必须晚于入睡时间/)
  const clock = source('components/RecordClock.tsx')
  assert.match(clock, /!future && working > getBeijingNow\(\)/)
  assert.match(clock, /请选择现在或更早的时间/)
})

test('nursing keeps the 99:59 limit and derived end time must not be in the future', () => {
  const at = Date.now()
  assert.equal(nursingInputError({ type: 'BREAST_MILK', leftBreastSeconds: 5999, rightBreastSeconds: 0, startTime: new Date(at - 6000000).toISOString() }), '')
  assert.ok(nursingInputError({ type: 'BREAST_MILK', leftBreastSeconds: 6000, rightBreastSeconds: 0 }))
  assert.match(nursingInputError({ type: 'BREAST_MILK', leftBreastSeconds: 60, rightBreastSeconds: 0, startTime: new Date(at).toISOString() }), /结束时间不能晚于现在/)
})

test('repeated sleep starts within thirty minutes reuse the unfinished record', () => {
  const start = Date.parse('2026-12-17T08:00:00+08:00')
  const open = [{ id: 'sleep', startTime: new Date(start).toISOString() }]
  for (const minutes of [-30, -5, 0, 5, 30]) {
    assert.equal(findReconcilableOpenSleep(open, new Date(start + minutes * 60000).toISOString(), null), 'sleep')
  }
  assert.equal(findReconcilableOpenSleep(open, new Date(start + 31 * 60000).toISOString(), null), null)
  assert.equal(findReconcilableOpenSleep(open, new Date(start - 31 * 60000).toISOString(), null), null)
  const route = source('app/api/health/route.ts')
  assert.match(route, /typedType === 'SLEEP' && typedSleepStartTime && !typedSleepEndTime/)
  assert.match(route, /mode: 'deduped'/)
  assert.doesNotMatch(route, /mode: 'closed'/)
})

test('overlapping completed sleep keeps the live timer available after refresh', () => {
  const now = Date.parse('2026-12-17T08:30:00+08:00')
  const records = [
    { id: 'open', startTime: '2026-12-17T08:00:00+08:00', endTime: null },
    { id: 'completed', startTime: '2026-12-17T07:55:00+08:00', endTime: '2026-12-17T08:20:00+08:00' },
  ]
  assert.equal(findActiveOngoingSleep(records, now).id, 'open')
  assert.equal(findActiveOngoingSleep([...records, { id: 'newer', startTime: '2026-12-17T08:25:00+08:00', endTime: null }], now).id, 'newer')
})
