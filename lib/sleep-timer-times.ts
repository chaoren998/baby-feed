import { toBeijingDatetimeLocal, toBeijingISO } from './time.ts'

/** 保留实时计时的秒数；用户修改日期或分钟后，采用新的选择值。 */
export function resolveSleepTimerTime(selected: string, timed?: string): string {
  return timed && selected === toBeijingDatetimeLocal(timed) ? timed : toBeijingISO(selected)
}
