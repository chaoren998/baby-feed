import test from 'node:test'
import assert from 'node:assert/strict'
import { timelineRecordLines, timelineIntervals, timelineContext, nextTimelineDay, timelineSummary, sortTimelineRecords, timelineRange } from '../lib/timeline-records.ts'

const feed = (id, type, startTime, fields = {}) => ({ id, type, startTime, babyId: 'baby', recordType: 'feeding', ...fields })
const health = (id, type, recordedAt, fields = {}) => ({ id, type, recordedAt, babyId: 'baby', recordType: 'health', ...fields })

test('sleep duration is in the heading and dates in the second line', () => {
  const r = health('s', 'SLEEP', '2026-12-17T08:00:00+08:00', { sleepStartTime: '2026-12-16T23:30:00+08:00', sleepEndTime: '2026-12-17T08:00:00+08:00' })
  const lines = timelineRecordLines(r, '2026-12-17')
  assert.equal(lines.name, '睡眠')
  assert.equal(lines.value, '8时30分')
  assert.deepEqual(lines.details, ['12月16日 23:30 — 08:00'])
  assert.equal(timelineRecordLines(health('o', 'SLEEP', r.recordedAt, { sleepStartTime: r.recordedAt }), '2026-12-17', Date.parse(r.recordedAt) + 25 * 60000).value, '已睡25分')
  assert.equal(timelineRecordLines(health('o', 'SLEEP', r.recordedAt, { sleepStartTime: r.recordedAt }), '2026-12-17', 0).value, '计时中')
})

test('nursing, diaper and vaccines split values from detailed text without losing fields', () => {
  const f = feed('f', 'BREAST_MILK', '2026-12-17T08:57:00+08:00', { leftBreastSeconds: 720, rightBreastSeconds: 420, endTime: '2026-12-17T09:16:00+08:00' })
  assert.deepEqual(timelineRecordLines(f, '2026-12-17'), { name: '亲喂', value: '左12分 · 右7分', details: ['08:57 — 09:16'] })
  const d = health('d', 'DIAPER', f.startTime, { diaperType: 'BOTH', stoolColor: '黄色', stoolShapes: '["糊状","奶瓣"]', stoolAmount: '适中', diaperRash: false })
  assert.deepEqual(timelineRecordLines(d, '2026-12-17'), { name: '大小便', value: '适中', details: ['黄色 · 糊状 · 奶瓣', '红屁股：没有'] })
  assert.equal(timelineRecordLines(health('v', 'VACCINE', f.startTime, { vaccineName: '示例疫苗', vaccineDoseNumber: 2, vaccineTotalDoses: 3 }), '2026-12-17').value, '第2/3针')
})

test('intervals include previous calendar dates, combine milk types and preserve category filtering', () => {
  const rows = [feed('f1', 'BREAST_MILK', '2026-12-16T23:00:00+08:00'), feed('f2', 'FORMULA', '2026-12-17T02:00:00+08:00'), feed('food', 'SOLID_FOOD', '2026-12-17T01:00:00+08:00'), health('s1', 'SLEEP', '2026-12-16T22:00:00+08:00', { sleepStartTime: '2026-12-16T22:00:00+08:00' }), health('s2', 'SLEEP', '2026-12-17T07:00:00+08:00', { sleepStartTime: '2026-12-17T07:00:00+08:00' })]
  const context = timelineContext(rows)
  const intervals = timelineIntervals([...context, ...context])
  assert.equal(intervals.get('f2'), '3时')
  assert.equal(intervals.get('s2'), '9时')
  assert.equal(intervals.has('f1'), false)
  assert.equal(intervals.has('food'), false)
})

test('scrolling chooses the previous calendar date including empty days and stops at the oldest', () => {
  assert.equal(nextTimelineDay('2026-12-17', ['2026-12-17', '2026-12-14']), '2026-12-16')
  assert.equal(nextTimelineDay('2026-12-14', ['2026-12-17', '2026-12-14']), null)
  assert.equal(nextTimelineDay('2026-12-17', []), null)
})

test('light daily summary includes only recorded types and uses existing sleep cycle totals', () => {
  const rows = [feed('b', 'BREAST_MILK', '2026-12-17T08:00:00+08:00', { leftBreastSeconds: 600, rightBreastSeconds: 300 }), feed('f', 'FORMULA', '2026-12-17T10:00:00+08:00', { formulaAmount: 90 }), health('d', 'DIAPER', '2026-12-17T09:00:00+08:00', { diaperType: 'BOTH' })]
  const summary = timelineSummary(rows, '2026-12-17')
  assert.equal(summary.length, 3)
  assert.match(summary[0].label, /亲喂 1次 15分/)
  assert.match(summary[1].label, /奶粉 1次 90ml/)
  assert.match(summary[2].label, /尿布 1次（小便1 · 大便1）/)
})

test('cross-day sleep positions preserve the existing wake-day time', () => {
  const s = health('s', 'SLEEP', '2026-12-17T08:00:00+08:00', { sleepStartTime: '2026-12-16T23:30:00+08:00', sleepEndTime: '2026-12-17T08:00:00+08:00' })
  const f = feed('f', 'FORMULA', '2026-12-17T07:00:00+08:00')
  assert.equal(sortTimelineRecords([f, s], '2026-12-17')[0].id, 's')
  assert.equal(timelineRange(s.sleepStartTime, s.sleepEndTime, '2026-12-17'), '12月16日 23:30 — 08:00')
})
