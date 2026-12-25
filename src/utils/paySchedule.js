/** Pay-cut dates in a calendar month (1-based month). */
export function cutDatesInMonth(job, year, month) {
  const dim = new Date(year, month, 0).getDate()
  const clamp = (day) => Math.min(Math.max(1, day), dim)
  if (job.payFrequency === 'Weekly' || job.payFrequency === 'Biweekly') {
    if (!job.anchorDate) return []
    const step = job.payFrequency === 'Weekly' ? 7 : 14
    const anchor = new Date(`${String(job.anchorDate).slice(0, 10)}T00:00:00`)
    const out = []
    for (let d = 1; d <= dim; d++) {
      const diff = Math.round((new Date(year, month - 1, d) - anchor) / 86400000)
      const mod = ((diff % step) + step) % step
      if (mod === 0) out.push(new Date(year, month - 1, d))
    }
    return out
  }
  const days = [clamp(job.dayOfMonth || 1)]
  if (job.payFrequency === 'SemiMonthly') days.push(clamp(job.secondDayOfMonth || dim))
  return [...new Set(days)].sort((a, b) => a - b).map((d) => new Date(year, month - 1, d))
}

/** Monday–Friday days after the cut. Zero leaves the cut date unchanged. */
export function addBusinessDays(start, businessDays) {
  const date = new Date(start)
  date.setHours(0, 0, 0, 0)
  let left = Number(businessDays) || 0
  while (left > 0) {
    date.setDate(date.getDate() + 1)
    const dow = date.getDay()
    if (dow !== 0 && dow !== 6) left -= 1
  }
  return date
}

/** Calendar day in local time. Date-only strings stay on that day. */
export function parseDay(value) {
  if (value instanceof Date) return new Date(value.getFullYear(), value.getMonth(), value.getDate())
  const [y, m, d] = String(value).slice(0, 10).split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1)
}

/**
 * Cut a recorded payment belongs to. The deposit day is not the cut:
 * money can arrive later without extending the period.
 */
export function cutForIncome(job, income) {
  if (income?.payCutDate) return parseDay(income.payCutDate)
  const when = parseDay(income.date)
  let latest = null
  for (let offset = -3; offset <= 2; offset++) {
    const ref = new Date(when.getFullYear(), when.getMonth() + offset, 1)
    for (const cut of cutDatesInMonth(job, ref.getFullYear(), ref.getMonth() + 1)) {
      if (sameDay(cut, when) || sameDay(paymentDate(job, cut), when)) return cut
      if (cut <= when && (!latest || cut > latest)) latest = cut
    }
  }
  return latest || when
}

export function paymentDate(job, cut) {
  const lag = Number(job.paymentLagBusinessDays) || 0
  return lag > 0 ? addBusinessDays(cut, lag) : new Date(cut)
}

export function periodStart(job, cut) {
  const start = new Date(cut)
  start.setHours(0, 0, 0, 0)
  if (job.payFrequency === 'Weekly' || job.payFrequency === 'Biweekly') {
    const step = job.payFrequency === 'Weekly' ? 7 : 14
    start.setDate(start.getDate() - (step - 1))
    return start
  }
  // The previous cut can be earlier this month (twice a month) or in the month before.
  const before = new Date(cut.getFullYear(), cut.getMonth() - 1, 1)
  const cuts = cutDatesInMonth(job, before.getFullYear(), before.getMonth() + 1)
    .filter((d) => d < cut)
  const sameMonth = cutDatesInMonth(job, cut.getFullYear(), cut.getMonth() + 1)
    .filter((d) => d < cut)
  const prev = sameMonth.length ? sameMonth[sameMonth.length - 1] : (cuts.length ? cuts[cuts.length - 1] : null)
  if (!prev) return new Date(cut.getFullYear(), cut.getMonth(), 1)
  const next = new Date(prev)
  next.setDate(next.getDate() + 1)
  return next
}

export function sameDay(a, b) {
  const da = new Date(a)
  const db = new Date(b)
  return da.getFullYear() === db.getFullYear()
    && da.getMonth() === db.getMonth()
    && da.getDate() === db.getDate()
}

export function cutKey(date) {
  const d = new Date(date)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`
}

/** A cut already has an income, so changing the payment delay must not show it again. */
export function cutIsSettled(job, cut, incomes = []) {
  const marker = job.lastPostedPeriod || ''
  if (marker.length === 8 && marker >= cutKey(cut)) return true
  const pay = paymentDate(job, cut)
  return incomes.some((i) => {
    if (i.incomeScheduleId !== job.id) return false
    if (i.payCutDate && sameDay(i.payCutDate, cut)) return true
    return sameDay(i.date, cut) || sameDay(i.date, pay)
  })
}
