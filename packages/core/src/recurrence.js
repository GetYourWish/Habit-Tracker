// recurrence.js — the single source of truth for WHEN a habit is due and
// how streaks/completions are computed. Pure JS, no clock: every function
// takes dates as 'YYYY-MM-DD' strings so desktop and mobile agree exactly
// (and tests are deterministic).
//
// Data model (all user-editable — nothing here is burned into the UI):
//   frequency = {
//     id, key, label, icon, color,
//     kind: 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'every-n'
//          | 'every-n-weeks' | 'yearly',
//     weekdays?: [0..6]   // used by kind 'weekdays' (0 = Sunday)
//                          // and by 'weekly'/'every-n-weeks' to pin due days
//     monthDays?: [1..31]  // used by kind 'monthly' to pin due days of month
//     interval?: number    // used by 'every-n' (every N days) and
//                          // 'every-n-weeks' (every N weeks)
//     anchorDate?: 'YYYY-MM-DD' // phase for 'every-n' / 'every-n-weeks'
//     timesPerPeriod?: 1   // goal habits: how many completions "count" per period
//     timesPerDay?: 1      // e.g. "take medication twice a day" — on every
//                          // scheduled day the habit is due this many times
//     graceDays?: 0        // extra misses tolerated before the streak breaks
//     system?: true        // restored by healing if deleted (still editable)
//   }
//   habit.frequencyId points at one of these. Changing the frequency of a
//   habit never rewrites history; streaks/due-ness are always recomputed
//   from the completion log + current frequencies.
//
//   A habit may ALSO override the per-day count per habit (see times.js):
//     habit.timesPerDay  wins over frequency.timesPerDay
//     habit.timesOfDay   one time-of-day slot per occurrence
//                         (['morning','evening'] for 2× brushing)
//   completions may carry `slot` — which occurrence they satisfied.

const MS_DAY = 86400000
const {
  effectiveTimesPerDay,
  resolveTimesOfDay,
  countSlotDoneOnDate
} = require('./times')

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/

// ---------- date helpers (self-contained, UTC/ISO-based) ----------

function parseYmd(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''))
  if (!m) throw new Error(`bad date: ${s}`)
  return { y: +m[1], m: +m[2], d: +m[3] }
}

function toUtc({ y, m, d }) {
  return Date.UTC(y, m - 1, d)
}

function fromUtc(ms) {
  const dt = new Date(ms)
  const p = n => String(n).padStart(2, '0')
  return `${dt.getUTCFullYear()}-${p(dt.getUTCMonth() + 1)}-${p(dt.getUTCDate())}`
}

function addDays(dateStr, n) {
  const { y, m, d } = parseYmd(dateStr)
  return fromUtc(toUtc({ y, m, d }) + n * MS_DAY)
}

function diffDays(a, b) {
  // a - b in whole days
  const pa = parseYmd(a); const pb = parseYmd(b)
  return Math.round((toUtc(pa) - toUtc(pb)) / MS_DAY)
}

// 0 = Sunday .. 6 = Saturday
function dayOfWeek(dateStr) {
  const { y, m, d } = parseYmd(dateStr)
  return new Date(toUtc({ y, m, d })).getUTCDay()
}

function startOfWeek(dateStr, weekStartsOn = 1) {
  const dow = dayOfWeek(dateStr)
  const delta = (dow - weekStartsOn + 7) % 7
  return addDays(dateStr, -delta)
}

function endOfWeek(dateStr, weekStartsOn = 1) {
  return addDays(startOfWeek(dateStr, weekStartsOn), 6)
}

function startOfMonth(dateStr) {
  const { y, m } = parseYmd(dateStr)
  return `${y}-${String(m).padStart(2, '0')}-01`
}

function endOfMonth(dateStr) {
  const { y, m } = parseYmd(dateStr)
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`
}

// ISO-8601 week number (weeks start Monday, week 1 contains first Thursday)
function isoWeek(dateStr) {
  const { y, m, d } = parseYmd(dateStr)
  const dt = new Date(Date.UTC(y, m - 1, d))
  const dayNum = (dt.getUTCDay() + 6) % 7
  dt.setUTCDate(dt.getUTCDate() - dayNum + 3)
  const firstThursday = new Date(Date.UTC(dt.getUTCFullYear(), 0, 4))
  const ftDayNum = (firstThursday.getUTCDay() + 6) % 7
  firstThursday.setUTCDate(firstThursday.getUTCDate() - ftDayNum + 3)
  return 1 + Math.round((dt.getTime() - firstThursday.getTime()) / (7 * MS_DAY))
}

function isoWeekYear(dateStr) {
  const { y, m, d } = parseYmd(dateStr)
  const dt = new Date(Date.UTC(y, m - 1, d))
  const dayNum = (dt.getUTCDay() + 6) % 7
  dt.setUTCDate(dt.getUTCDate() - dayNum + 3)
  return dt.getUTCFullYear()
}

// ---------- system frequency catalogue ----------
// DEFAULTS seeded into a fresh habit.json. Plain data: the user can rename,
// recolor, delete or invent cadences. `system: true` only means healing
// restores missing entries — edits to existing ones are never overwritten.

function systemFrequencies() {
  return [
    { key: 'daily', label: 'Every day', icon: '☀️', color: '#34d399', kind: 'daily', timesPerPeriod: 1, graceDays: 0, system: true },
    { key: 'weekdays', label: 'Weekdays', icon: '💼', color: '#60a5fa', kind: 'weekdays', weekdays: [1, 2, 3, 4, 5], timesPerPeriod: 1, graceDays: 0, system: true },
    { key: 'weekends', label: 'Weekends', icon: '🌇', color: '#fbbf24', kind: 'weekdays', weekdays: [0, 6], timesPerPeriod: 1, graceDays: 0, system: true },
    { key: 'every-other-day', label: 'Every other day', icon: '🔁', color: '#2dd4bf', kind: 'every-n', interval: 2, timesPerPeriod: 1, graceDays: 1, system: true },
    { key: 'weekly', label: 'Once a week', icon: '📅', color: '#a78bfa', kind: 'weekly', timesPerPeriod: 1, graceDays: 0, system: true },
    { key: 'twice-weekly', label: 'Twice a week', icon: '✌️', color: '#f472b6', kind: 'weekly', timesPerPeriod: 2, graceDays: 0, system: true },
    { key: 'monthly', label: 'Once a month', icon: '🗓️', color: '#22d3ee', kind: 'monthly', timesPerPeriod: 1, graceDays: 0, system: true },
    { key: 'thrice-weekly', label: 'Three times a week', icon: '🎯', color: '#fb7185', kind: 'weekly', timesPerPeriod: 3, graceDays: 0, system: true },
    { key: 'mondays', label: 'Every Monday', icon: '1️⃣', color: '#38bdf8', kind: 'weekly', weekdays: [1], timesPerPeriod: 1, graceDays: 0, system: true },
    { key: 'saturdays', label: 'Every Saturday', icon: '6️⃣', color: '#fb923c', kind: 'weekly', weekdays: [6], timesPerPeriod: 1, graceDays: 0, system: true },
    { key: 'every-3-days', label: 'Every 3 days', icon: '🔁', color: '#c084fc', kind: 'every-n', interval: 3, timesPerPeriod: 1, graceDays: 1, system: true },
    { key: 'every-2-weeks', label: 'Every 2 weeks', icon: '🔂', color: '#facc15', kind: 'every-n-weeks', interval: 2, timesPerPeriod: 1, graceDays: 7, system: true },
    { key: 'twice-daily', label: 'Twice a day', icon: '✌️', color: '#2dd4bf', kind: 'daily', timesPerDay: 2, timesPerPeriod: 1, graceDays: 0, system: true },
    { key: 'yearly', label: 'Once a year', icon: '🎂', color: '#f43f5e', kind: 'yearly', timesPerPeriod: 1, graceDays: 0, system: true }
  ]
}

// ---------- per-habit weekday pinning (2026-12-08 request) --------------
// A habit may pin SPECIFIC DAYS OF THE WEEK on top of its cadence:
//   habit.weekdays = [0..6]  (0 = Sunday), non-empty, deduped, sorted
// For cadences whose kind supports weekdays ('daily', 'weekdays', 'weekly',
// 'every-n-weeks') the pin restricts the due days; a 'daily' habit pinned to
// [1, 3, 5] behaves exactly like a Mon/Wed/Fri habit. Kinds that phase on
// dates instead of weekdays (monthly, yearly, every-n) ignore the pin —
// the editors hide the picker for them.
function habitWeekdays(habit) {
  if (!habit || !Array.isArray(habit.weekdays) || habit.weekdays.length === 0) return null
  const clean = [...new Set(habit.weekdays
    .map(Number)
    .filter(d => Number.isInteger(d) && d >= 0 && d <= 6)
  )].sort((a, b) => a - b)
  return clean.length ? clean : null
}

const WEEKDAY_PINNABLE_KINDS = ['daily', 'weekdays', 'weekly', 'every-n-weeks']

function weekdaysPinnable(frequency) {
  return WEEKDAY_PINNABLE_KINDS.includes(frequency && frequency.kind)
}

// The frequency a habit EFFECTIVELY runs on: its catalogue entry with the
// habit's weekday pin applied. Returns the ORIGINAL object when there is
// no pin (identity — callers can pass the result along untouched). Every
// consumer that has the habit (status, streak, reminder plan, chips) must
// go through this so both apps agree on due-ness everywhere at once.
function effectiveFrequency(habit, frequency) {
  if (!frequency) return frequency
  const days = habitWeekdays(habit)
  if (!days || !weekdaysPinnable(frequency)) return frequency
  const kind = (frequency.kind === 'daily' || frequency.kind === 'weekdays')
    ? 'weekdays'
    : frequency.kind
  return { ...frequency, kind, weekdays: days }
}

// ---------- postponement (2026-12-08 request) -----------------------------
// A habit may be POSTPONED for specific days:
//   habit.postponedOn = ['YYYY-MM-DD', …] (sorted, unique, capped)
// A postponed day is NOT a due day: it never breaks a streak, never counts
// against the period goal, gets no reminder and no nudge — and shows as
// "postponed" on the Today page (with an undo). Postponing is per-day
// history, not a schedule edit: the cadence itself is untouched.
const POSTPONED_MAX_DAYS = 366

function isPostponedOn(habit, dateStr) {
  if (!habit || !Array.isArray(habit.postponedOn)) return false
  return habit.postponedOn.includes(dateStr)
}

// Sanitize a postponedOn list: valid 'YYYY-MM-DD' entries only, unique,
// sorted ascending, capped (oldest dropped beyond the cap).
function sanitizePostponedOn(list) {
  if (!Array.isArray(list)) return []
  const clean = [...new Set(list.filter(d => typeof d === 'string' && DATE_ONLY_RE.test(d)))]
  clean.sort()
  return clean.slice(Math.max(0, clean.length - POSTPONED_MAX_DAYS))
}

// Pure habit-level mutations shared by both apps (identical data for the
// same user action — the zero-drift rule):
function postponeOn(habit, dateStr) {
  if (typeof dateStr !== 'string' || !DATE_ONLY_RE.test(dateStr)) return habit
  return { ...habit, postponedOn: sanitizePostponedOn([...(habit.postponedOn || []), dateStr]) }
}

function unpostponeOn(habit, dateStr) {
  if (!Array.isArray(habit.postponedOn)) return habit
  const next = habit.postponedOn.filter(d => d !== dateStr)
  return next.length ? { ...habit, postponedOn: sanitizePostponedOn(next) } : (() => {
    const out = { ...habit }
    delete out.postponedOn
    return out
  })()
}

// ---------- scheduling ----------

// Is this habit SCHEDULED (due) on the given date? (The weekStartsOn
// parameter is accepted for signature parity with the other scheduling
// helpers but unused here — every branch is purely weekday/month/day
// math on the date itself.)
function isScheduledOn(frequency, dateStr, _weekStartsOn = 1) {
  if (!frequency) return false
  switch (frequency.kind) {
    case 'daily':
      return true
    case 'weekdays': {
      const days = Array.isArray(frequency.weekdays) && frequency.weekdays.length
        ? frequency.weekdays
        : [1, 2, 3, 4, 5]
      return days.includes(dayOfWeek(dateStr))
    }
    case 'weekly': {
      // A weekly habit is due every day of its week UNLESS the user pinned
      // specific weekdays ("every Monday", "Mon+Thu"), in which case only
      // those days are scheduled.
      if (Array.isArray(frequency.weekdays) && frequency.weekdays.length) {
        return frequency.weekdays.includes(dayOfWeek(dateStr))
      }
      return true
    }
    case 'monthly': {
      // Due all month unless specific days-of-month were pinned (e.g. the
      // 1st and the 15th). Months shorter than a pinned day just skip it.
      if (Array.isArray(frequency.monthDays) && frequency.monthDays.length) {
        const { d } = parseYmd(dateStr)
        return frequency.monthDays.includes(d)
      }
      return true
    }
    case 'yearly': {
      // Due all year unless anchored — then only the anniversary window
      // (same month/day as the anchor) is scheduled.
      const anchor = frequency.anchorDate
      if (!anchor) return true
      return dateStr.slice(5) === anchor.slice(5)
    }
    case 'every-n': {
      const n = Math.max(1, Number(frequency.interval) || 1)
      const anchor = frequency.anchorDate
      if (!anchor) return true
      return ((diffDays(dateStr, anchor) % n) + n) % n === 0
    }
    case 'every-n-weeks': {
      const n = Math.max(1, Number(frequency.interval) || 1)
      const anchor = frequency.anchorDate
      if (!anchor) return true
      const weeks = Math.floor(diffDays(dateStr, anchor) / 7)
      const phase = ((weeks % n) + n) % n
      if (phase !== 0) return false
      // In its due week: all days, or only the pinned weekdays.
      if (Array.isArray(frequency.weekdays) && frequency.weekdays.length) {
        return frequency.weekdays.includes(dayOfWeek(dateStr))
      }
      return true
    }
    default:
      return false
  }
}

// The calendar period a date belongs to, keyed per frequency kind so we can
// group completions into periods ("which week?", "which month?").
function periodKey(frequency, dateStr, weekStartsOn = 1) {
  switch (frequency && frequency.kind) {
    case 'weekly':
      return `${isoWeekYear(dateStr)}-W${String(isoWeek(dateStr)).padStart(2, '0')}`
    case 'every-n-weeks': {
      const n = Math.max(1, Number(frequency.interval) || 1)
      const anchor = frequency.anchorDate || startOfWeek(dateStr, weekStartsOn)
      const weeks = Math.floor(diffDays(startOfWeek(dateStr, weekStartsOn), startOfWeek(anchor, weekStartsOn)) / 7)
      const idx = Math.floor(weeks / n)
      return `every${n}w:${idx}`
    }
    case 'monthly':
      return dateStr.slice(0, 7)
    case 'yearly':
      return dateStr.slice(0, 4)
    case 'every-n': {
      const n = Math.max(1, Number(frequency.interval) || 1)
      const anchor = frequency.anchorDate || dateStr
      const idx = Math.floor(diffDays(dateStr, anchor) / n)
      return `every${n}:${idx}`
    }
    default:
      return dateStr // daily / weekdays: one period per day
  }
}

function periodLabel(frequency, dateStr, weekStartsOn = 1) {
  switch (frequency && frequency.kind) {
    case 'weekly': {
      const s = startOfWeek(dateStr, weekStartsOn)
      const e = endOfWeek(dateStr, weekStartsOn)
      return `${s.slice(5)} → ${e.slice(5)}`
    }
    case 'every-n-weeks': {
      const n = Math.max(1, Number(frequency.interval) || 1)
      const anchor = frequency.anchorDate || dateStr
      const pk = periodKey(frequency, dateStr, weekStartsOn)
      const idx = Number(pk.split(':')[1])
      const start = addDays(startOfWeek(anchor, weekStartsOn), idx * n * 7)
      const end = addDays(start, n * 7 - 1)
      return `${start.slice(5)} → ${end.slice(5)}`
    }
    case 'monthly':
      return dateStr.slice(0, 7)
    case 'yearly':
      return dateStr.slice(0, 4)
    default:
      return dateStr
  }
}

// How many completions of this habit fall inside the period containing dateStr.
function countDoneInPeriod(habit, frequency, completionsByHabit, dateStr, weekStartsOn = 1) {
  const list = completionsByHabit[habit.id] || []
  const pk = periodKey(frequency, dateStr, weekStartsOn)
  let n = 0
  for (const c of list) {
    if (periodKey(frequency, c.date, weekStartsOn) === pk) n++
  }
  return n
}

// ---------- status for one habit on one date ----------
// { scheduled, done, goal, remaining, satisfied, notDueToday, periodLabel,
//   perDay, slots, postponed }
//   perDay     — effective times per day (habit override beats frequency)
//   slots      — [{ key, done, satisfied }] one entry per declared time-of-day
//                slot; [] when the habit has no slot preferences. A slot is
//                satisfied when at least one completion that date carries it.
//                Slotless ("anytime") completions still count toward `done`.
//   postponed  — the habit was pushed off THIS date (not due, no streak hit)
// The schedule honors BOTH per-habit overrides: the weekday pin
// (effectiveFrequency) and the day's postponement.
function evaluateHabitStatus(habit, frequency, completionsByHabit, dateStr, weekStartsOn = 1) {
  const eff = effectiveFrequency(habit, frequency)
  const postponed = isPostponedOn(habit, dateStr)
  const scheduled = isScheduledOn(eff, dateStr, weekStartsOn) && !postponed
  // timesPerDay multiplies the bar over the whole period: "twice a day"
  // inside a week cadence means 2 × timesPerPeriod completions per week.
  // The HABIT's own override (habit.timesPerDay) wins over the frequency
  // default so two habits on the same cadence can have different per-day
  // counts without duplicating catalog entries.
  const perDay = effectiveTimesPerDay(habit, eff)
  const baseGoal = Math.max(1, Number(eff && eff.timesPerPeriod) || 1)
  const goal = baseGoal * perDay
  const done = countDoneInPeriod(habit, eff, completionsByHabit, dateStr, weekStartsOn)
  const remaining = Math.max(0, goal - done)
  const dayCompletions = (completionsByHabit[habit.id] || []).filter(c => c.date === dateStr)
  const slotKeys = resolveTimesOfDay(habit, eff)
  const slots = slotKeys.filter(k => k).map(key => ({
    key,
    done: countSlotDoneOnDate(habit, dayCompletions, dateStr, key),
    satisfied: dayCompletions.some(c => c.slot === key)
  }))
  return {
    scheduled,
    done,
    goal,
    remaining,
    satisfied: done >= goal,
    notDueToday: !scheduled && goal <= 1,
    periodLabel: periodLabel(eff, dateStr, weekStartsOn),
    perDay,
    slots,
    postponed
  }
}

// ---------- streaks ----------
// Walk backwards from `today`. A missed scheduled day breaks the streak
// (after graceDays worth of tolerated misses). Today itself never breaks it
// while still unchecked. Non-scheduled days are skipped silently (weekend
// off for a weekdays habit). Weekly/monthly habits count consecutive
// satisfied PERIODS instead.
function calculateStreak(habit, frequency, completionsByHabit, today, weekStartsOn = 1) {
  if (!frequency) return 0
  frequency = effectiveFrequency(habit, frequency)
  const grace = Math.max(0, Number(frequency.graceDays) || 0)
  // habit override wins (times.js) — "Twice a day" cadence with a habit
  // pinned to 3× per day means 3 completions satisfy a day.
  const perDay = effectiveTimesPerDay(habit, frequency)
  const doneDates = {}
  for (const c of completionsByHabit[habit.id] || []) {
    doneDates[c.date] = (doneDates[c.date] || 0) + 1
  }
  const daySatisfied = d => (doneDates[d] || 0) >= perDay

  if (frequency.kind === 'daily' || frequency.kind === 'weekdays') {
    let streak = 0
    let misses = 0
    let cursor = today
    for (let guard = 0; guard < 3660; guard++) {
      if (isScheduledOn(frequency, cursor, weekStartsOn)) {
        if (isPostponedOn(habit, cursor)) {
          // postponed = deliberately not due — like a non-scheduled day
        } else if (daySatisfied(cursor)) {
          streak++
        } else if (cursor === today) {
          // today pending — does not break the streak
        } else {
          misses++
          if (misses > grace) break
        }
      }
      cursor = addDays(cursor, -1)
      if (diffDays(today, cursor) > 730) break
    }
    return streak
  }

  if (frequency.kind === 'every-n') {
    // consecutive scheduled days done, walking back; non-due days skipped.
    // graceDays applies here exactly as for daily/weekdays: a missed due day
    // is tolerated up to `grace` times before the streak breaks (the
    // shipped 'Every other day' cadence declares graceDays: 1 — before this
    // branch ignored it and broke on the very first miss).
    let misses = 0
    let streak = 0
    let cursor = today
    for (let guard = 0; guard < 3660; guard++) {
      if (isScheduledOn(frequency, cursor, weekStartsOn)) {
        if (isPostponedOn(habit, cursor)) {
          // postponed = deliberately not due — grace applies as if off-day
        } else if (daySatisfied(cursor)) {
          streak++
        } else if (cursor === today) {
          // today pending — does not break the streak
        } else {
          misses++
          if (misses > grace) break
        }
      }
      cursor = addDays(cursor, -1)
      if (diffDays(today, cursor) > 730) break
    }
    return streak
  }

  // weekly / every-n-weeks / monthly / yearly: consecutive satisfied
  // PERIODS ending with the current one
  const doneCounts = {}
  for (const c of completionsByHabit[habit.id] || []) {
    const k = periodKey(frequency, c.date, weekStartsOn)
    doneCounts[k] = (doneCounts[k] || 0) + 1
  }
  const goal = Math.max(1, Number(frequency.timesPerPeriod) || 1) * perDay
  let streak = 0
  let cursor = today
  const currentPk = periodKey(frequency, today, weekStartsOn)
  for (let i = 0; i < 120; i++) {
    const k = periodKey(frequency, cursor, weekStartsOn)
    if ((doneCounts[k] || 0) >= goal) {
      streak++
    } else if (k === currentPk) {
      // current period still in progress — doesn't break the chain
    } else {
      break
    }
    // Step to the last day of the PREVIOUS period. A fixed day-count step
    // (28 days for months, 365 for years) is wrong: months are 28–31 days,
    // so stepping 28 days from Mar 31 lands on Mar 3 — the SAME month is
    // visited twice (a satisfied month counted double) and months can be
    // skipped entirely; a 365-day step across a leap year lands on Jan 1
    // of the same leap year. Stepping via period boundaries visits every
    // period exactly once: weekly -7 days, every-n-weeks -7n days,
    // monthly → last day of the previous month, yearly → Dec 31 of the
    // previous year.
    if (frequency.kind === 'monthly') {
      cursor = addDays(startOfMonth(cursor), -1)
    } else if (frequency.kind === 'yearly') {
      // periodKey for yearly is the CALENDAR year (slice(0,4)), so step to
      // Dec 31 of the previous calendar year — NOT the ISO week year.
      cursor = addDays(`${cursor.slice(0, 4)}-01-01`, -1)
    } else if (frequency.kind === 'weekly') {
      cursor = addDays(cursor, -7)
    } else {
      cursor = addDays(cursor, -7 * Math.max(1, Number(frequency.interval) || 1))
    }
  }
  return streak
}

// Longest run ever achieved (same rules as calculateStreak but anchored at
// every historical completion date). Used by dashboard/reviews.
function calculateBestStreak(habit, frequency, completionsByHabit, today, weekStartsOn = 1) {
  const list = (completionsByHabit[habit.id] || []).map(c => c.date).sort()
  if (!list.length || !frequency) return 0
  let best = 0
  const anchors = [...new Set([...list, today])]
  for (const a of anchors) {
    const s = calculateStreak(habit, frequency, completionsByHabit, a, weekStartsOn)
    if (s > best) best = s
  }
  return best
}

function totalCompletions(habit, completionsByHabit) {
  return (completionsByHabit[habit.id] || []).length
}

// Index completions once per render/save pass.
function indexCompletions(completions) {
  const byHabit = {}
  for (const c of completions || []) {
    if (!byHabit[c.habitId]) byHabit[c.habitId] = []
    byHabit[c.habitId].push(c)
  }
  for (const k of Object.keys(byHabit)) {
    byHabit[k].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  }
  return byHabit
}

// Human-readable cadence sentence for chips/dialogs, built from the
// frequency DATA (not the label) so user-edited cadences describe correctly:
//   "Every day", "Every Mon · Thu", "3× per week", "Twice a day",
//   "Every 2 weeks on Sat", "Monthly on the 1st, 15th" …
// Pass the habit to reflect per-habit overrides ("3 times a day" on an
// every-day cadence); omit it for the frequency alone.
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const TIMES_WORDS = ['', '', 'Twice', 'Thrice', '4 times', '5 times', '6 times']

function timesWord(n) {
  return TIMES_WORDS[n] || `${n} times`
}

function ordinalDay(d) {
  if (d >= 11 && d <= 13) return `${d}th`
  return `${d}` + (['th', 'st', 'nd', 'rd'][d % 10] || 'th')
}

function describeFrequency(frequency, habit) {
  if (!frequency) return ''
  const f = effectiveFrequency(habit, frequency)
  const days = Array.isArray(f.weekdays) && f.weekdays.length
    ? [...f.weekdays].sort((a, b) => a - b).map(d => DAY_NAMES[d]).join(' · ')
    : null
  let base
  switch (f.kind) {
    case 'daily': base = 'Every day'; break
    case 'weekdays': base = days ? `Every ${days}` : 'Weekdays'; break
    case 'weekly': base = days ? `Weekly on ${days}` : 'Weekly'; break
    case 'monthly': {
      const md = Array.isArray(f.monthDays) && f.monthDays.length
        ? [...f.monthDays].sort((a, b) => a - b).map(ordinalDay).join(', ')
        : null
      base = md ? `Monthly on the ${md}` : 'Monthly'
      break
    }
    case 'yearly': base = f.anchorDate ? `Yearly (${f.anchorDate.slice(5)})` : 'Yearly'; break
    case 'every-n': base = `Every ${Math.max(1, Number(f.interval) || 1)} days`; break
    case 'every-n-weeks': {
      base = `Every ${Math.max(1, Number(f.interval) || 1)} weeks`
      if (days) base += ` on ${days}`
      break
    }
    default: base = String(f.label || '')
  }
  const perDay = effectiveTimesPerDay(habit, frequency)
  if (perDay > 1) base += ` — ${timesWord(perDay).toLowerCase()} a day`
  else if (Math.max(1, Number(f.timesPerPeriod) || 1) > 1 && (f.kind === 'weekly' || f.kind === 'every-n-weeks')) {
    base = `${timesWord(Number(f.timesPerPeriod))} per week` + (days ? ` (${days})` : '')
  } else if (Math.max(1, Number(f.timesPerPeriod) || 1) > 1 && f.kind === 'monthly') {
    base = `${timesWord(Number(f.timesPerPeriod))} per month`
  }
  return base.charAt(0).toUpperCase() + base.slice(1)
}

// The next `count` dates (starting at `from`, inclusive) on which the habit
// is scheduled. Used by UIs to preview "next up: Mon, Thu…" and by tests.
function nextDueDates(frequency, from, count = 7, weekStartsOn = 1) {
  const out = []
  let cursor = from
  for (let guard = 0; guard < 800 && out.length < count; guard++) {
    if (isScheduledOn(frequency, cursor, weekStartsOn)) out.push(cursor)
    cursor = addDays(cursor, 1)
  }
  return out
}

module.exports = {
  parseYmd,
  toUtc,
  fromUtc,
  addDays,
  diffDays,
  dayOfWeek,
  startOfWeek,
  endOfWeek,
  startOfMonth,
  endOfMonth,
  isoWeek,
  systemFrequencies,
  isScheduledOn,
  effectiveFrequency,
  habitWeekdays,
  weekdaysPinnable,
  isPostponedOn,
  sanitizePostponedOn,
  postponeOn,
  unpostponeOn,
  periodKey,
  periodLabel,
  describeFrequency,
  nextDueDates,
  countDoneInPeriod,
  evaluateHabitStatus,
  calculateStreak,
  calculateBestStreak,
  totalCompletions,
  indexCompletions
}
