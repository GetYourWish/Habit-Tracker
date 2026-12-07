// schedule-overrides.test.js — the two per-habit schedule overrides added
// 2026-12-08: SPECIFIC WEEKDAY PICKING (habit.weekdays) and POSTPONEMENT
// (habit.postponedOn). Both must flow through evaluateHabitStatus,
// calculateStreak and the reminder plan identically on both platforms.
import { describe, it, expect } from 'vitest'
import {
  systemFrequencies,
  effectiveFrequency,
  habitWeekdays,
  weekdaysPinnable,
  isPostponedOn,
  postponeOn,
  unpostponeOn,
  sanitizePostponedOn,
  evaluateHabitStatus,
  calculateStreak,
  indexCompletions,
  computeReminderPlan,
  describeFrequency
} from '../index.js'

const FREQS = {}
for (const f of systemFrequencies()) FREQS[f.key] = f

// 2026-12-07..11 = Mon..Fri
const MON = '2026-12-07'
const TUE = '2026-12-08'
const WED = '2026-12-09'
const THU = '2026-12-10'
const FRI = '2026-12-11'

describe('effectiveFrequency — weekday pinning', () => {
  it('sanitizes habit.weekdays (dedupe, numbers, sorted)', () => {
    expect(habitWeekdays({ weekdays: [3, 1, 3, '2', 9, -1] })).toEqual([1, 2, 3])
    expect(habitWeekdays({ weekdays: [] })).toBeNull()
    expect(habitWeekdays({ weekdays: 'nope' })).toBeNull()
    expect(habitWeekdays({})).toBeNull()
  })

  it('returns the frequency untouched without a pin (identity)', () => {
    const daily = FREQS.daily
    expect(effectiveFrequency({}, daily)).toBe(daily)
    expect(effectiveFrequency({ weekdays: [1] }, FREQS.monthly)).toBe(FREQS.monthly)
  })

  it('a daily habit pinned to Mon/Wed/Fri is due only those days', () => {
    const habit = { id: 'h', weekdays: [1, 3, 5] }
    const eff = effectiveFrequency(habit, FREQS.daily)
    expect(eff.kind).toBe('weekdays')
    expect(eff.weekdays).toEqual([1, 3, 5])
    expect(eff.timesPerPeriod).toBe(FREQS.daily.timesPerPeriod)
    expect(evaluateHabitStatus(habit, FREQS.daily, {}, MON).scheduled).toBe(true)
    expect(evaluateHabitStatus(habit, FREQS.daily, {}, TUE).scheduled).toBe(false)
    expect(evaluateHabitStatus(habit, FREQS.daily, {}, WED).scheduled).toBe(true)
    expect(evaluateHabitStatus(habit, FREQS.daily, {}, THU).scheduled).toBe(false)
    expect(evaluateHabitStatus(habit, FREQS.daily, {}, FRI).scheduled).toBe(true)
  })

  it('a weekly habit keeps its per-week goal with pinned days', () => {
    const habit = { id: 'h', weekdays: [1, 3] }
    const st = evaluateHabitStatus(habit, FREQS['thrice-weekly'], {}, WED)
    expect(st.scheduled).toBe(true)
    expect(st.goal).toBe(3) // 3 per week, unchanged by the pin
    expect(st.periodLabel).toBe('12-07 → 12-13')
  })

  it('describeFrequency reflects the pin ("Every Mon · Wed · Fri")', () => {
    expect(describeFrequency(FREQS.daily, { weekdays: [1, 3, 5] })).toBe('Every Mon · Wed · Fri')
  })

  it('weekdaysPinnable lists the supported kinds', () => {
    expect(weekdaysPinnable(FREQS.daily)).toBe(true)
    expect(weekdaysPinnable(FREQS.weekdays)).toBe(true)
    expect(weekdaysPinnable(FREQS.weekly)).toBe(true)
    expect(weekdaysPinnable(FREQS['every-2-weeks'])).toBe(true)
    expect(weekdaysPinnable(FREQS.monthly)).toBe(false)
    expect(weekdaysPinnable(FREQS.yearly)).toBe(false)
    expect(weekdaysPinnable(FREQS['every-3-days'])).toBe(false)
  })
})

describe('postponement', () => {
  it('postponeOn adds a date, dedupes, sorts; unpostponeOn removes it', () => {
    const base = { id: 'h' }
    const h = postponeOn(base, TUE)
    expect(h.postponedOn).toEqual([TUE])
    const twice = postponeOn(h, MON)
    expect(twice.postponedOn).toEqual([MON, TUE])
    // postponing the same day again is a no-op value-wise
    expect(postponeOn(twice, TUE).postponedOn).toEqual([MON, TUE])
    const back = unpostponeOn(twice, TUE)
    expect(back.postponedOn).toEqual([MON])
    // the last unpostpone drops the key entirely (clean data)
    const clean = unpostponeOn(back, MON)
    expect('postponedOn' in clean).toBe(false)
    // the original habit object is never mutated
    expect(base.postponedOn).toBeUndefined()
  })

  it('sanitizePostponedOn rejects junk and caps the list', () => {
    expect(sanitizePostponedOn(['2026-12-08', 'junk', '2026-12-08', 42, '2026-12-07']))
      .toEqual(['2026-12-07', '2026-12-08'])
    // 500 UNIQUE dates → capped at 366, newest kept
    const many = []
    for (let i = 0; i < 500; i++) {
      const d = new Date(Date.UTC(2023, 0, 1) + i * 86400000)
      const p = n => String(n).padStart(2, '0')
      many.push(`${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`)
    }
    const capped = sanitizePostponedOn(many)
    expect(capped.length).toBe(366)
    expect(capped[capped.length - 1]).toBe(many[many.length - 1]) // newest survives
  })

  it('a postponed day is not scheduled, does not break the streak, gets no notifications', () => {
    const habit = { id: 'h' }
    // Daily habit done Mon+Tue, postponed Wed, done Thu, "today" = Fri
    const completions = [
      { id: 'c1', habitId: 'h', date: MON },
      { id: 'c2', habitId: 'h', date: TUE },
      { id: 'c3', habitId: 'h', date: THU }
    ]
    const postponed = postponeOn(habit, WED)
    const byHabit = indexCompletions(completions)

    const stWed = evaluateHabitStatus(postponed, FREQS.daily, byHabit, WED)
    expect(stWed.scheduled).toBe(false)
    expect(stWed.postponed).toBe(true)

    const stThu = evaluateHabitStatus(postponed, FREQS.daily, byHabit, THU)
    expect(stThu.scheduled).toBe(true)
    expect(stThu.postponed).toBe(false)

    // Streak Mon..Fri: without the postponement Wed breaks it (streak = 3:
    // Thu+Fri-today pending... walk: Fri pending, Thu done, Wed miss →
    // break → streak 1); with it, Wed is skipped → Tue, Mon count too.
    expect(calculateStreak(habit, FREQS.daily, byHabit, FRI)).toBe(1)
    expect(calculateStreak(postponed, FREQS.daily, byHabit, FRI)).toBe(3)

    // Reminder plan: no reminder or nudge entries on the postponed day.
    const data = {
      settings: { weekStartsOn: 1 },
      frequencies: [FREQS.daily],
      habits: [{
        ...postponed,
        title: 'P',
        reminder: { enabled: true, time: '09:00' },
        nudge: { enabled: true, delayMinutes: 30 }
      }],
      completions: []
    }
    const now = new Date(2026, 11, 6, 8, 0) // Sunday before
    const plan = computeReminderPlan(data, { now, windowDays: 5 })
    const dates = plan.map(p => p.date)
    expect(dates).not.toContain(WED)
    expect(dates).toContain(THU)
  })

  it('postponing today also skips the desktop-style "due right now" window', () => {
    const habit = postponeOn({ id: 'h', title: 'P', reminder: { enabled: true, time: '09:00' } }, WED)
    const byHabit = indexCompletions([])
    // The exact pattern desktop/src/notifications.js checks per tick:
    const status = evaluateHabitStatus(habit, FREQS.daily, byHabit, WED)
    expect(status.scheduled).toBe(false)
  })
})
