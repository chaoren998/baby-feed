import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseStoredActiveTimers, replaceActiveTimer } from '../lib/active-record-timers.ts'
import { resolveSleepTimerTime } from '../lib/sleep-timer-times.ts'
import { touchSide, measure } from '../components/record-composer/breast-clock.ts'

const startedAt = Date.parse('2026-12-16T06:00:47.321Z')
const sleep = { kind: 'sleep', babyId: 'baby', recordId: 'sleep-1', startedAt }
const breast = touchSide(null, 'left', 'baby', startedAt)

test('legacy nursing and sleep timers restore into their independent slots', () => {
  assert.deepEqual(parseStoredActiveTimers(JSON.stringify(breast)), { breast })
  assert.deepEqual(parseStoredActiveTimers(JSON.stringify(sleep)), { sleep })
})

test('both activities survive storage and invalid data does not replace a valid activity', () => {
  assert.deepEqual(parseStoredActiveTimers(JSON.stringify({ breast, sleep })), { breast, sleep })
  assert.deepEqual(parseStoredActiveTimers(JSON.stringify({ breast: { ...breast, leftSeconds: -1 }, sleep })), { sleep })
  assert.deepEqual(parseStoredActiveTimers(JSON.stringify({ sleep: breast, breast: sleep })), {})
  for (const value of ['null', '[]', 'not json', '{"kind":"sleep","startedAt":1}']) {
    assert.deepEqual(parseStoredActiveTimers(value), {})
  }
})

test('starting, pausing and switching nursing retains sleep and its original start', () => {
  let timers = replaceActiveTimer({ sleep }, 'breast', breast)
  const paused = touchSide(timers.breast, 'left', 'baby', startedAt + 3000)
  timers = replaceActiveTimer(timers, 'breast', paused)
  assert.equal(timers.sleep, sleep)
  assert.deepEqual(measure(timers.breast, startedAt + 15000), { left: 3, right: 0, total: 3 })
  timers = replaceActiveTimer(timers, 'breast', touchSide(timers.breast, 'right', 'baby', startedAt + 15000))
  assert.equal(timers.sleep.startedAt, startedAt)
  assert.deepEqual(measure(timers.breast, startedAt + 20000), { left: 3, right: 5, total: 8 })
})

test('starting, adjusting, completing and cancelling sleep retains nursing', () => {
  let timers = replaceActiveTimer({ breast }, 'sleep', sleep)
  timers = replaceActiveTimer(timers, 'sleep', { ...sleep, startedAt: startedAt - 300000 })
  assert.equal(timers.breast, breast)
  timers = replaceActiveTimer(timers, 'sleep', null)
  assert.deepEqual(timers, { breast })
  const restarted = { ...sleep, recordId: 'sleep-2', startedAt: startedAt + 45000 }
  timers = replaceActiveTimer(timers, 'sleep', restarted)
  assert.equal(timers.sleep.startedAt, startedAt + 45000)
  assert.equal(Math.floor((startedAt + 45000 - timers.sleep.startedAt) / 1000), 0)
  assert.equal(timers.breast, breast)
})

test('saving or cancelling nursing retains sleep and restarting nursing starts at zero', () => {
  const timers = replaceActiveTimer({ breast, sleep }, 'breast', null)
  assert.deepEqual(timers, { sleep })
  const restarted = touchSide(null, 'right', 'baby', startedAt + 70000)
  assert.deepEqual(measure(restarted, startedAt + 70000), { left: 0, right: 0, total: 0 })
  assert.equal(replaceActiveTimer(timers, 'breast', restarted).sleep, sleep)
})

test('live sleep preserves seconds and explicit minute edits use the selected time', () => {
  const timed = '2026-12-16T06:00:47.321Z'
  assert.equal(resolveSleepTimerTime('2026-12-16T14:00', timed), timed)
  assert.equal(resolveSleepTimerTime('2026-12-16T13:55', timed), '2026-12-16T13:55:00+08:00')
  assert.equal(resolveSleepTimerTime('2026-12-16T14:03'), '2026-12-16T14:03:00+08:00')
  const end = '2026-12-16T06:00:52.123Z'
  assert.ok(Date.parse(resolveSleepTimerTime('2026-12-16T14:00', end)) > Date.parse(resolveSleepTimerTime('2026-12-16T14:00', timed)))
})

test('nursing cancellation confirms before clearing only the current entry', () => {
  const source = readFileSync(new URL('../components/record-composer/NursingPage.tsx', import.meta.url), 'utf8')
  const cancel = source.slice(source.indexOf('    function cancelRecord()'), source.indexOf('    async function save()'))
  assert.match(cancel, /window\.confirm/)
  assert.match(cancel, /if \(!manual\)[\s\S]*cancelNursing\(currentId\)/)
  assert.match(cancel, /setChosenStart\(''\)/)
  assert.match(cancel, /setEntries\(\{ left: 0, right: 0, start: '' \}\)/)
  assert.match(source, /styles\.cancel[\s\S]*onClick=\{cancelRecord\}>取消记录/)
})
