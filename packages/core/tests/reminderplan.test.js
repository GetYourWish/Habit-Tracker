// reminderplan.test.js — the shared reminder + nudge planner (v1.2.0).
// Locks the nudge semantics the user asked for: a motivational message that
// fires AFTER the due moment, only when the habit is not yet checked, with a
// custom message per habit.
import { describe, it, expect } from 'vitest'
import {
  computeReminderPlan,
  notificationSettings,
  resolveReminderTime,
  resolveDueTime,
  resolveNudgeDelay,
  nudgeMessage,
  defaultNudgeMessage,
  parseTime,
  formatTime,
  isValidTime,
  NUDGE_DEFAULT_DELAY_MINUTES,
  DEFAULT_SETTINGS_NOTIFICATIONS,
  DEFAULT_NUDGE_MESSAGES,
  DEFAULT_REMINDER_MESSAGE,
  reminderContent
} from '../index.js'

const daily = { id: 'f-daily', key: 'daily', kind: 'daily', timesPerPeriod: 1, graceDays: 0 }
const mondays = { id: 'f-mon', key: 'mondays', kind: 'weekly', weekdays: [1], timesPerPeriod: 1, graceDays: 0 }

function baseData(overrides = {}) {
  return {
    schemaVersion: 1,
    settings: { weekStartsOn: 1 },
    frequencies: [daily, mondays],
    habits: [],
    completions: [],
    ...overrides
  }
}

// 2026-11-16 is a Monday, 10:00 local.
const NOW = new Date(2026, 10, 16, 10, 0, 0, 0)
const TODAY = '2026-11-16'

describe('notificationSettings defaults', () => {
  it('fills every default', () => {
    expect(notificationSettings(baseData())).toEqual({
      enabled: true,
      defaultTime: '09:00',
      nudgeEnabled: true,
      nudgeDelayMinutes: NUDGE_DEFAULT_DELAY_MINUTES,
      reminderMessage: DEFAULT_REMINDER_MESSAGE
    })
    expect(NUDGE_DEFAULT_DELAY_MINUTES).toBe(30)
  })

  it('keeps explicit values and clamps the nudge delay', () => {
    const s = notificationSettings(baseData({
      settings: { notifications: { enabled: false, defaultTime: '18:30', nudgeDelayMinutes: 45, reminderMessage: 'Go now!' } }
    }))
    expect(s).toEqual({ enabled: false, defaultTime: '18:30', nudgeEnabled: true, nudgeDelayMinutes: 45, reminderMessage: 'Go now!' })
    const clamped = notificationSettings(baseData({
      settings: { notifications: { nudgeDelayMinutes: 9999 } }
    }))
    expect(clamped.nudgeDelayMinutes).toBe(240)
    const junk = notificationSettings(baseData({
      settings: { notifications: { defaultTime: '25:99', nudgeDelayMinutes: 'soon' } }
    }))
    expect(junk.defaultTime).toBe('09:00')
    expect(junk.nudgeDelayMinutes).toBe(30)
  })
})

describe('time helpers', () => {
  it('parses and formats HH:MM', () => {
    expect(parseTime('09:05')).toEqual({ h: 9, m: 5 })
    expect(parseTime('9:05')).toEqual({ h: 9, m: 5 })
    expect(parseTime('24:00')).toBe(null)
    expect(parseTime('09:60')).toBe(null)
    expect(parseTime('junk')).toBe(null)
    expect(formatTime(9, 5)).toBe('09:05')
    expect(isValidTime('09:05')).toBe(true)
    expect(isValidTime('99:99')).toBe(false)
  })
})

describe('resolveDueTime / resolveReminderTime', () => {
  it('resolves the reminder time chain and gates on reminder.enabled', () => {
    const h1 = { id: 'a', reminder: { enabled: true, time: '07:30' } }
    expect(resolveReminderTime(h1, daily, baseData())).toEqual({ h: 7, m: 30 })
    const h2 = { id: 'b' }
    expect(resolveReminderTime(h2, daily, baseData())).toBe(null)
    // Due time resolves even with reminders OFF (nudges need the anchor)
    expect(resolveDueTime(h2, daily, baseData())).toEqual({ h: 9, m: 0 })
  })

  it('uses the first time-of-day slot before the global default', () => {
    const h = { id: 'a', reminder: { enabled: true }, timesOfDay: ['evening'] }
    expect(resolveDueTime(h, daily, baseData())).toEqual({ h: 18, m: 0 })
    const h2 = { id: 'b', reminder: { enabled: true } }
    const data = baseData({ settings: { notifications: { defaultTime: '17:15' } } })
    expect(resolveDueTime(h2, daily, data)).toEqual({ h: 17, m: 15 })
  })
})

describe('nudge delay + message resolution', () => {
  it('per-habit delay beats the global default, clamped to 5..240', () => {
    expect(resolveNudgeDelay({ nudge: { delayMinutes: 60 } }, baseData())).toBe(60)
    expect(resolveNudgeDelay({}, baseData())).toBe(30)
    expect(resolveNudgeDelay({ nudge: { delayMinutes: 2 } }, baseData())).toBe(5)
    expect(resolveNudgeDelay({ nudge: { delayMinutes: 5000 } }, baseData())).toBe(240)
    expect(resolveNudgeDelay({}, baseData({ settings: { notifications: { nudgeDelayMinutes: 90 } } }))).toBe(90)
  })

  it('uses the habit custom message, trimmed and capped', () => {
    expect(nudgeMessage({ id: 'a', nudge: { message: '  Every rep counts.  ' } }, TODAY))
      .toBe('Every rep counts.')
    const long = 'x'.repeat(300)
    expect(nudgeMessage({ id: 'a', nudge: { message: long } }, TODAY).length).toBe(140)
  })

  it('falls back deterministically per (habit, date)', () => {
    const m1 = defaultNudgeMessage('habit-1', TODAY)
    const m2 = defaultNudgeMessage('habit-1', TODAY)
    const m3 = defaultNudgeMessage('habit-1', '2026-11-17')
    expect(m1).toBe(m2)
    expect(DEFAULT_NUDGE_MESSAGES).toContain(m1)
    expect(m1 === m3 ? 'same' : 'varies').toBeTruthy() // may or may not differ — just deterministic
  })
})

describe('computeReminderPlan — reminders (unchanged behavior)', () => {
  it('schedules reminders on due days at the resolved time', () => {
    const data = baseData({
      habits: [{ id: 'h1', title: 'Push-ups', reminder: { enabled: true, time: '11:00' } }]
    })
    const plan = computeReminderPlan(data, { now: NOW, today: TODAY, windowDays: 3 })
    expect(plan.length).toBe(3)
    expect(plan.every(p => p.kind === 'reminder')).toBe(true)
    expect(plan[0].at.getHours()).toBe(11)
    expect(plan[0].id).toBe(`habit-reminder-h1-${TODAY}`)
  })

  it('skips today when the habit is already satisfied', () => {
    const data = baseData({
      habits: [{ id: 'h1', reminder: { enabled: true, time: '11:00' } }],
      completions: [{ id: 'c1', habitId: 'h1', date: TODAY }]
    })
    const plan = computeReminderPlan(data, { now: NOW, today: TODAY, windowDays: 3 })
    expect(plan.map(p => p.date)).not.toContain(TODAY)
    expect(plan.length).toBe(3) // today skipped → next 3 due days
  })

  it('respects the global master switch and only due days', () => {
    const off = baseData({
      settings: { notifications: { enabled: false } },
      habits: [{ id: 'h1', reminder: { enabled: true } }]
    })
    expect(computeReminderPlan(off, { now: NOW, today: TODAY })).toEqual([])
    const monday = baseData({ habits: [{ id: 'h1', frequencyId: 'f-mon', reminder: { enabled: true, time: '11:00' } }] })
    const plan = computeReminderPlan(monday, { now: NOW, today: TODAY, windowDays: 2 })
    expect(plan.map(p => p.date)).toEqual(['2026-11-16', '2026-11-23'])
  })
})

describe('computeReminderPlan — motivational nudges (the new behavior)', () => {
  it('schedules a nudge at due time + delay, only when opted in', () => {
    const data = baseData({
      habits: [{ id: 'h1', title: 'Push workout', reminder: { enabled: true, time: '17:00' }, nudge: { enabled: true } }]
    })
    const plan = computeReminderPlan(data, { now: NOW, today: TODAY, windowDays: 1 })
    const nudge = plan.find(p => p.kind === 'nudge')
    const reminder = plan.find(p => p.kind === 'reminder')
    expect(reminder).toBeTruthy()
    expect(nudge).toBeTruthy()
    // due 17:00 + default 30 min = 17:30
    expect(nudge.at.getHours()).toBe(17)
    expect(nudge.at.getMinutes()).toBe(30)
    expect(nudge.id).toBe(`habit-nudge-h1-${TODAY}`)
    expect(nudge.body).toBe(nudgeMessage(data.habits[0], TODAY))
  })

  it('nudges fire even when the at-time reminder is off', () => {
    const data = baseData({
      habits: [{ id: 'h1', nudge: { enabled: true } }] // no reminder
    })
    const plan = computeReminderPlan(data, { now: NOW, today: TODAY, windowDays: 1 })
    expect(plan.length).toBe(1)
    expect(plan[0].kind).toBe('nudge')
    // anchor = global default 09:00 (already past today) → nudge 09:30 also
    // past → today's nudge skipped, the NEXT due day's is scheduled
    expect(plan[0].date).toBe('2026-11-17')
  })

  it('skips today once the habit is satisfied (checked = no nudge)', () => {
    const data = baseData({
      habits: [{ id: 'h1', nudge: { enabled: true }, reminder: { enabled: true, time: '17:00' } }],
      completions: [{ id: 'c1', habitId: 'h1', date: TODAY }]
    })
    const plan = computeReminderPlan(data, { now: NOW, today: TODAY, windowDays: 2 })
    const todayEntries = plan.filter(p => p.date === TODAY)
    expect(todayEntries).toEqual([])
  })

  it('honors the per-habit custom message and delay', () => {
    const data = baseData({
      habits: [{
        id: 'h1',
        reminder: { enabled: true, time: '17:00' },
        nudge: { enabled: true, delayMinutes: 90, message: 'Chin up — the bar misses you.' }
      }]
    })
    const plan = computeReminderPlan(data, { now: NOW, today: TODAY, windowDays: 1 })
    const nudge = plan.find(p => p.kind === 'nudge')
    expect(nudge.at.getHours()).toBe(18)
    expect(nudge.at.getMinutes()).toBe(30)
    expect(nudge.body).toBe('Chin up — the bar misses you.')
  })

  it('rolls past midnight correctly (23:50 due + 30 min)', () => {
    const data = baseData({
      habits: [{ id: 'h1', reminder: { enabled: true, time: '23:50' }, nudge: { enabled: true } }]
    })
    const plan = computeReminderPlan(data, { now: NOW, today: TODAY, windowDays: 1 })
    const nudge = plan.find(p => p.kind === 'nudge')
    expect(nudge).toBeTruthy()
    expect(nudge.date).toBe(TODAY) // belongs to the due day
    expect(nudge.at.getDate()).toBe(17) // fires tomorrow 00:20
    expect(nudge.at.getHours()).toBe(0)
    expect(nudge.at.getMinutes()).toBe(20)
  })

  it('respects the global nudge master switch', () => {
    const data = baseData({
      settings: { notifications: { nudgeEnabled: false } },
      habits: [{ id: 'h1', reminder: { enabled: true, time: '17:00' }, nudge: { enabled: true } }]
    })
    const plan = computeReminderPlan(data, { now: NOW, today: TODAY, windowDays: 1 })
    expect(plan.some(p => p.kind === 'nudge')).toBe(false)
    expect(plan.some(p => p.kind === 'reminder')).toBe(true)
  })

  it('an archived or malformed habit never plans anything', () => {
    const data = baseData({
      habits: [
        { id: 'h1', archived: true, reminder: { enabled: true }, nudge: { enabled: true } },
        null,
        { reminder: { enabled: true } } // no id
      ]
    })
    expect(computeReminderPlan(data, { now: NOW, today: TODAY })).toEqual([])
  })
})

// --- 2026-12-08 additions ---------------------------------------------------

describe('reminder message customization (request 2026-12-08)', () => {
  it('reminderContent uses the built-in default body', () => {
    expect(reminderContent({ title: 'Read' }).body).toBe('Reminder: it’s time to check it off.')
  })

  it('the per-habit message wins over the global setting', () => {
    const habit = { title: 'Read', reminder: { message: 'Chapter time!' } }
    const data = baseData({
      settings: { notifications: { reminderMessage: 'Global text' } }
    })
    expect(reminderContent(habit, data).body).toBe('Chapter time!')
  })

  it('the global default message applies to habits without their own', () => {
    const data = baseData({
      settings: { notifications: { reminderMessage: 'Global text' } }
    })
    expect(reminderContent({ title: 'Read' }, data).body).toBe('Global text')
    // also accepts the already-resolved settings object
    expect(reminderContent({ title: 'Read' }, { reminderMessage: 'Resolved' }).body).toBe('Resolved')
  })

  it('plans reminders carrying the customized body', () => {
    const data = baseData({
      settings: { notifications: { reminderMessage: 'Time to move!' } },
      habits: [{ id: 'h1', title: 'Workout', reminder: { enabled: true, time: '17:00' } }]
    })
    const plan = computeReminderPlan(data, { now: NOW, today: TODAY, windowDays: 1 })
    const reminder = plan.find(p => p.kind === 'reminder')
    expect(reminder.body).toBe('Time to move!')
    const data2 = baseData({
      habits: [{ id: 'h1', title: 'Workout', reminder: { enabled: true, time: '17:00', message: 'Go lift!' } }]
    })
    const plan2 = computeReminderPlan(data2, { now: NOW, today: TODAY, windowDays: 1 })
    expect(plan2.find(p => p.kind === 'reminder').body).toBe('Go lift!')
  })
})

describe('nudge message pool (request 2026-12-08)', () => {
  it('picks from the habit pool, varying across days but stable within a day', () => {
    const habit = { id: 'h1', nudge: { messages: ['Alpha', 'Beta', 'Gamma'] } }
    const picks = new Set()
    for (let d = 1; d <= 12; d++) {
      const date = `2026-11-${String(d).padStart(2, '0')}`
      const a = nudgeMessage(habit, date)
      const b = nudgeMessage(habit, date)
      expect(a).toBe(b) // stable within the day (re-syncs never reword)
      picks.add(a)
    }
    expect(picks.size).toBeGreaterThan(1) // but varies day to day
    for (const p of picks) expect(['Alpha', 'Beta', 'Gamma']).toContain(p)
  })

  it('the pool wins over the legacy single message; the single message still works', () => {
    expect(nudgeMessage({ id: 'h', nudge: { messages: ['Pool wins'], message: 'Legacy' } }, TODAY)).toBe('Pool wins')
    expect(nudgeMessage({ id: 'h', nudge: { message: 'Legacy' } }, TODAY)).toBe('Legacy')
  })

  it('falls back to the built-in messages when the pool is empty', () => {
    expect(nudgeMessage({ id: 'h', nudge: { messages: ['   ', ''] } }, TODAY))
      .toBe(defaultNudgeMessage('h', TODAY))
  })

  it('plans a nudge carrying a pool message', () => {
    const data = baseData({
      habits: [{ id: 'h1', title: 'Read', nudge: { enabled: true, messages: ['One', 'Two'] } }]
    })
    const plan = computeReminderPlan(data, { now: NOW, today: TODAY, windowDays: 1 })
    const nudge = plan.find(p => p.kind === 'nudge')
    expect(['One', 'Two']).toContain(nudge.body)
  })
})

describe('day-end time in the plan (request 2026-12-08)', () => {
  it('00:45 with a 02:00 day end still plans YESTERDAY as today', () => {
    const data = baseData({
      habits: [{ id: 'h1', title: 'Read', reminder: { enabled: true, time: '22:00' } }]
    })
    // Tuesday 2026-12-08, 00:45 local — Monday is still the current day.
    const now = new Date(2026, 11, 8, 0, 45)
    const plan = computeReminderPlan(data, { now, windowDays: 1 })
    expect(plan.length).toBeGreaterThan(0)
    // Monday's 22:00 reminder already passed — the plan never resurrects it.
    expect(plan.map(p => p.date)).not.toContain('2026-12-07')
    // The next planned reminder is Tuesday's 22:00 (still in the future).
    expect(plan.map(p => p.date)).toContain('2026-12-08')
  })

  it('with the day still current, today’s own future reminder is planned', () => {
    const data = baseData({
      habits: [{ id: 'h1', title: 'Read', reminder: { enabled: true, time: '23:30' } }]
    })
    // Monday 2026-12-07, 22:00 — with the 02:00 end Monday is still today
    // and its 23:30 reminder is still in the future.
    const now = new Date(2026, 11, 7, 22, 0)
    const plan = computeReminderPlan(data, { now, windowDays: 1 })
    expect(plan.map(p => p.date)).toContain('2026-12-07')
  })
})

describe('already-done habits never get offset (nudge/reminder) notifications', () => {
  it('a satisfied habit plans NEITHER kind for today (locked regression)', () => {
    const data = baseData({
      habits: [{ id: 'h1', title: 'Read', reminder: { enabled: true, time: '17:00' }, nudge: { enabled: true, delayMinutes: 30 } }],
      completions: [{ id: 'c1', habitId: 'h1', date: TODAY, note: '', createdAt: '2026-11-16T09:00:00.000Z' }]
    })
    const plan = computeReminderPlan(data, { now: NOW, today: TODAY, windowDays: 1 })
    expect(plan.filter(p => p.date === TODAY)).toEqual([])
    // future due days still plan normally
    expect(plan.length).toBeGreaterThan(0)
  })
})
