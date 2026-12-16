const HOUR = 3_600_000
/** Remitting up to an hour early still counts for tonight. */
const EARLY_GRACE = HOUR

/** Today's (local) remittance time; falls back to 10 PM if the setting is not "HH:MM". */
function remitTimeOn(day: Date, setting: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(setting.trim())
  const [h, min] = m && +m[1] < 24 && +m[2] < 60 ? [+m[1], +m[2]] : [22, 0]
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, min).getTime()
}

/**
 * Whether the front desk still owes a remittance: the most recent remittance time has passed
 * and nothing was remitted since an hour before it. On first use, only tonight counts.
 */
export function remitDue(setting: string, now: number, lastEnd: number | undefined): boolean {
  const today = remitTimeOn(new Date(now), setting)
  if (lastEnd === undefined) return now >= today
  const yesterday = new Date(now)
  yesterday.setDate(yesterday.getDate() - 1)
  const latest = now >= today ? today : remitTimeOn(yesterday, setting)
  return lastEnd < latest - EARLY_GRACE
}
