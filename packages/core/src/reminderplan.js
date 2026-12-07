// reminderplan.js — the PURE reminder + nudge planning rules shared by the
// Android app (expo-notifications scheduling) and the desktop app (Electron
// Notification firing while it runs). Promoted from
// mobile/src/notifications/plan.js (2026-10-24) so both platforms compute
// identical plans from the same habit.json — the zero-drift rule.
//
// DATA MODEL (additive, schemaVersion stays 1 — healing preserves unknown
// keys on habits/settings, so no migration is needed):
//   settings.notifications = {
//     enabled: boolean,          // master switch (default true)
//     defaultTime: 'HH:MM',     // fallback reminder time (default '09:00')
//     reminderMessage?: string, // DEFAULT body of the at-time reminder
//                               // (default 'Reminder: it’s time to check it
//                               // off.' — user request 2026-12-08); each
//                               // habit may override with its own text
//     nudgeEnabled: boolean,    // master switch for motivational nudges
//                               // (default true — each habit still opts in)
//     nudgeDelayMinutes: number // default minutes after the due moment
//                               // (default 30)
//   }
//   habit.reminder = { enabled: boolean, time: 'HH:MM' | undefined,
//                      message?: string }
//     — the AT-the-due-time notification. `message` (2026-12-08) overrides
//       the global default body for this habit.
//   habit.nudge = {
//       enabled: boolean,           // per-habit opt-in
//       delayMinutes?: number,      // override of the global default (15..240)
//       message?: string,           // custom motivational text (max 140 chars)
//       messages?: string[]         // POOL of custom texts (max 10 × 140) —
//                                   // one is picked per day so the nudges
//                                   // vary instead of repeating (request
//                                   // 2026-12-08). Wins over `message`.
//     }
//     — the AFTER-the-due-time motivational message. Fires at dueTime +
//     delay on due days ONLY when the habit is still not satisfied, which
//     is achieved exactly like reminders: future days are scheduled
//     optimistically and every data change re-syncs the plan (a check-in
//     cancels today's pending nudge). The nudge is INDEPENDENT of the
//     reminder: the due moment is resolved the same way even when
//     habit.reminder is off.
//
// RULES (identical for reminders and nudges)
//   - Only on days the habit is actually due — honoring the habit's
//     weekday pin (core.effectiveFrequency) and never on a postponed day
//     (habit.postponedOn, request 2026-12-08).
//   - Today's entry is skipped once the habit is satisfied for the current
//     period (check it off → no more nagging today).
//   - Entries already in the past are skipped.
//   - The plan's "today" follows the configurable DAY-END TIME
//     (settings.dayEndTime, default 02:00 — see core/dayend.js): a habit
//     still unchecked at 00:45 with a 02:00 day end belongs to YESTERDAY's
//     plan, exactly like its check-ins would.
//   - The plan covers the next PLAN_WINDOW_DAYS due days per habit and is
//     re-synced whenever habit.json changes or the app comes to the
//     foreground; reminders survive reboots (Android scheduling library
//     persists them).
//   - 100% LOCAL: nothing here can or does touch the network.

const {
  isScheduledOn,
  addDays,
  evaluateHabitStatus,
  indexCompletions,
  effectiveFrequency,
  isPostponedOn
} = require('./recurrence')
const { resolveTimesOfDay } = require('./times')
const { effectiveToday, resolveDayEndTime } = require('./dayend')

// Default reminder hour/minute per time-of-day slot, used when a habit has
// reminders on, no explicit time, but a preferred part of day.
const SLOT_REMINDER_TIMES = {
  morning: { h: 8, m: 0 },
  afternoon: { h: 13, m: 0 },
  evening: { h: 18, m: 0 },
  night: { h: 21, m: 0 }
}

// The default body of the at-time REMINDER notification. Customizable
// globally (settings.notifications.reminderMessage) and per habit
// (habit.reminder.message) — request 2026-12-08.
const DEFAULT_REMINDER_MESSAGE = 'Reminder: it\u2019s time to check it off.'
const REMINDER_MAX_MESSAGE_LEN = 140

const DEFAULT_SETTINGS_NOTIFICATIONS = {
  enabled: true,
  defaultTime: '09:00',
  nudgeEnabled: true,
  nudgeDelayMinutes: 30,
  reminderMessage: DEFAULT_REMINDER_MESSAGE
}

// How many DUE days per habit the plan covers.
const PLAN_WINDOW_DAYS = 30
// Absolute cap on planned notifications per kind (pathological files must
// not schedule thousands of alarms).
const PLAN_MAX_REMINDERS = 400
// Calendar-day guard for the due-day walk (a "6×/week" habit finds 30 due
// days in ~35 calendar days; 90 is plenty for any cadence).
const WALK_DAY_LIMIT = 90

// Motivational nudges: delay choices offered by the editors (minutes after
// the due moment) and the global default.
const NUDGE_DEFAULT_DELAY_MINUTES = 30
const NUDGE_DELAY_OPTIONS = [15, 30, 45, 60, 90, 120]
const NUDGE_MIN_DELAY = 5
const NUDGE_MAX_DELAY = 240
const NUDGE_MAX_MESSAGE_LEN = 140
// The per-habit custom message POOL (request 2026-12-08: "different nudge
// notifications of choice rather than the same thing").
const NUDGE_MAX_MESSAGES = 10

// Fallback motivational copy when a habit has no custom message. The pick is
// a PURE function of (habitId, date) so re-syncs are stable within a day but
// the wording still varies day to day.
const DEFAULT_NUDGE_MESSAGES = [
  'Still open — you have got this. One set counts.',
  'The hardest rep is the first one. Go start.',
  'Future you will thank you for starting now.',
  'You did not come this far to stop here.',
  'A short session today beats a perfect one never.',
  'Your streak is waiting. Show up for it.',
  'Everything you want is on the other side of starting.'
]

const HH_MM_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/

function isValidTime(hhmm) {
  return typeof hhmm === 'string' && HH_MM_RE.test(hhmm)
}

function parseTime(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ''))
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  if (h > 23 || min > 59) return null
  return { h, m: min }
}

function formatTime(h, m) {
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

// The effective global notification settings, with defaults filled in.
// The nudge delay is CLAMPED into [NUDGE_MIN_DELAY, NUDGE_MAX_DELAY]
// (same rule as resolveNudgeDelay) so a stray settings value can never
// produce an absurd notification time.
function notificationSettings(data) {
  const raw = (data && data.settings && data.settings.notifications) || {}
  const delay = Number(raw.nudgeDelayMinutes)
  const delayClean = Number.isFinite(delay) && delay >= 1
    ? Math.min(NUDGE_MAX_DELAY, Math.max(NUDGE_MIN_DELAY, Math.round(delay)))
    : DEFAULT_SETTINGS_NOTIFICATIONS.nudgeDelayMinutes
  const reminderMessage = typeof raw.reminderMessage === 'string'
    ? raw.reminderMessage.trim().slice(0, REMINDER_MAX_MESSAGE_LEN)
    : ''
  return {
    enabled: raw.enabled !== false,
    defaultTime: isValidTime(raw.defaultTime) ? raw.defaultTime : DEFAULT_SETTINGS_NOTIFICATIONS.defaultTime,
    nudgeEnabled: raw.nudgeEnabled !== false,
    nudgeDelayMinutes: delayClean,
    reminderMessage: reminderMessage || DEFAULT_SETTINGS_NOTIFICATIONS.reminderMessage
  }
}

// The frequency a plan runs on (same resolution the UI uses: exact id match,
// then the daily entry, else nothing — a habit whose cadence cannot be
// resolved gets no notifications rather than wrong ones).
function frequencyForReminders(data, habit) {
  const list = Array.isArray(data.frequencies) ? data.frequencies : []
  const direct = list.find(f => f && f.id === habit.frequencyId)
  if (direct) return direct
  return list.find(f => f && f.key === 'daily') || null
}

/**
 * The reminder time {h, m} a habit would fire at, or null when reminders
 * are off for it. Resolution order:
 *   1. habit.reminder.time ('HH:MM')
 *   2. the habit's first time-of-day slot (morning 08:00 …)
 *   3. settings.notifications.defaultTime
 *   4. '09:00'
 */
function resolveReminderTime(habit, frequency, data) {
  if (!habit || !habit.reminder || habit.reminder.enabled !== true) return null
  return resolveDueTime(habit, frequency, data)
}

/**
 * The DUE MOMENT {h, m} of a habit — the anchor both reminders and nudges
 * hang off. Same resolution chain as resolveReminderTime but WITHOUT the
 * reminder opt-in gate, so nudges work even when the at-time reminder is
 * off (the user asked for "after the moment you need to do the habit").
 */
function resolveDueTime(habit, frequency, data) {
  if (!habit) return null
  const explicit = parseTime(habit.reminder && habit.reminder.time)
  if (explicit) return explicit
  const slots = resolveTimesOfDay(habit, frequency).filter(Boolean)
  if (slots.length && SLOT_REMINDER_TIMES[slots[0]]) {
    return { ...SLOT_REMINDER_TIMES[slots[0]] }
  }
  const fallback = parseTime(notificationSettings(data).defaultTime)
  return fallback || { ...SLOT_REMINDER_TIMES.morning }
}

// The effective nudge delay for a habit (per-habit override wins, then the
// global setting, then 30). Always clamped into [NUDGE_MIN_DELAY, NUDGE_MAX_DELAY].
function resolveNudgeDelay(habit, data) {
  const own = Number(habit && habit.nudge && habit.nudge.delayMinutes)
  if (Number.isFinite(own) && own >= 1) {
    return Math.min(NUDGE_MAX_DELAY, Math.max(NUDGE_MIN_DELAY, Math.round(own)))
  }
  return notificationSettings(data).nudgeDelayMinutes
}

// The nudge time on a given due day: due time + delay, expressed as a full
// Date (which may roll past midnight into the next day — correct: a 23:50
// habit nudges at 00:20). `dateStr` is the due day the nudge BELONGS to.
function nudgeAt(habit, frequency, data, dateStr, delayMinutes) {
  const due = resolveDueTime(habit, frequency, data)
  if (!due) return null
  const [y, mo, d] = dateStr.split('-').map(Number)
  const at = new Date(y, mo - 1, d, due.h, due.m, 0, 0)
  at.setMinutes(at.getMinutes() + (delayMinutes || 0))
  return at
}

// Deterministic fallback message for (habitId, date) — stable across
// re-syncs within the day, varied across days.
function defaultNudgeMessage(habitId, dateStr) {
  let h = 0x811c9dc5
  const s = `${habitId}|${dateStr}`
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return DEFAULT_NUDGE_MESSAGES[h % DEFAULT_NUDGE_MESSAGES.length]
}

// The habit's custom message POOL for nudges: habit.nudge.messages (an
// array of strings, sanitized) wins over the legacy single
// habit.nudge.message (kept as a one-entry pool).
function nudgeMessagesOf(habit) {
  const n = habit && habit.nudge
  if (!n || typeof n !== 'object') return []
  const raw = Array.isArray(n.messages) ? n.messages : []
  const out = []
  for (const m of raw) {
    if (typeof m !== 'string') continue
    const clean = m.trim().slice(0, NUDGE_MAX_MESSAGE_LEN)
    if (clean) out.push(clean)
    if (out.length >= NUDGE_MAX_MESSAGES) break
  }
  if (out.length) return out
  const single = typeof n.message === 'string' ? n.message.trim().slice(0, NUDGE_MAX_MESSAGE_LEN) : ''
  return single ? [single] : []
}

// The motivational message for one nudge: a deterministic pick from the
// habit's pool (varies day to day, stable within the day across re-syncs),
// the single custom message, or the built-in fallback — in that order.
function nudgeMessage(habit, dateStr) {
  const pool = nudgeMessagesOf(habit)
  if (pool.length) {
    let h = 0x811c9dc5
    const s = `${(habit && habit.id) || ''}|${dateStr}`
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i)
      h = Math.imul(h, 0x01000193) >>> 0
    }
    return pool[h % pool.length]
  }
  return defaultNudgeMessage(habit && habit.id, dateStr)
}

// Local-calendar 'YYYY-MM-DD' for a Date (same convention as the whole app).
function localYmd(date) {
  const p = n => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`
}

function reminderContent(habit, data) {
  const icon = habit.icon && String(habit.icon).trim() ? `${habit.icon} ` : ''
  // Body resolution (request 2026-12-08): the habit's own message, then the
  // global default message from settings, then the built-in default.
  // Accepts a whole data file or the already-resolved notifications object.
  let body = ''
  if (habit && habit.reminder && typeof habit.reminder.message === 'string') {
    body = habit.reminder.message.trim().slice(0, REMINDER_MAX_MESSAGE_LEN)
  }
  if (!body && data) {
    const settings = data.settings && data.settings.notifications
      ? notificationSettings(data)
      : (data.reminderMessage != null ? data : notificationSettings(null))
    body = settings.reminderMessage || ''
  }
  if (!body) body = DEFAULT_REMINDER_MESSAGE
  return {
    title: `${icon}${habit.title || 'Habit'}`.slice(0, 120),
    body
  }
}

function nudgeContent(habit, dateStr) {
  const icon = habit.icon && String(habit.icon).trim() ? `${habit.icon} ` : ''
  return {
    title: `${icon}${habit.title || 'Habit'}`.slice(0, 120),
    body: nudgeMessage(habit, dateStr)
  }
}

/**
 * Compute the full notification plan: reminders AND nudges.
 *
 * @param {object|null} data  healed habit.json content
 * @param {object} [opts]
 * @param {Date}    [opts.now]               wall clock (tests pin this)
 * @param {string}  [opts.today]             local 'YYYY-MM-DD' override
 * @param {number}  [opts.windowDays=30]     due days covered per habit
 * @returns {Array<{id, kind: 'reminder'|'nudge', habitId, at: Date, title, body, date}>}
 */
function computeReminderPlan(data, opts = {}) {
  if (!data || !Array.isArray(data.habits)) return []
  const now = opts.now || new Date()
  // The plan's "today" honors the day-end time (default 02:00): while the
  // clock is inside the previous day's tail, that day is still "today".
  const today = opts.today || effectiveToday(now, resolveDayEndTime(data.settings))
  const windowDays = Math.max(1, Number(opts.windowDays) || PLAN_WINDOW_DAYS)
  const globalOn = notificationSettings(data).enabled
  if (!globalOn) return []

  const settings = notificationSettings(data)
  const nudgesOn = settings.nudgeEnabled
  const completionsByHabit = indexCompletions(data.completions || [])
  const weekStartsOn = (data.settings && data.settings.weekStartsOn) ?? 1
  const plan = []

  for (const habit of data.habits) {
    if (!habit || typeof habit !== 'object' || !habit.id) continue
    if (habit.archived) continue
    const wantsReminder = !!(habit.reminder && habit.reminder.enabled === true)
    const wantsNudge = !!(habit.nudge && habit.nudge.enabled === true && nudgesOn)
    if (!wantsReminder && !wantsNudge) continue
    const frequency = frequencyForReminders(data, habit)
    if (!frequency) continue
    const eff = effectiveFrequency(habit, frequency)
    const time = resolveDueTime(habit, eff, data)
    if (!time) continue
    const delay = wantsNudge ? resolveNudgeDelay(habit, data) : 0

    // Today's entries are skipped once the habit is satisfied for the
    // current period — checking a habit off must stop today's nagging
    // (future days stay scheduled; they cannot be predicted yet).
    const status = evaluateHabitStatus(habit, eff, completionsByHabit, today, weekStartsOn)
    const satisfiedToday = status.satisfied

    // Walk forward collecting due days. `windowDays` is the number of
    // SCHEDULED entries per KIND per habit — a skipped today (already
    // satisfied, or a time already past) does NOT consume the quota. Each
    // kind's push is gated by its own quota (a reminder-only habit must not
    // keep scheduling reminders just because its nudge quota is unused).
    let cursor = today
    let scheduledReminders = 0
    let scheduledNudges = 0
    for (let walk = 0; walk < WALK_DAY_LIMIT && (scheduledReminders < windowDays || scheduledNudges < windowDays); walk++) {
      if (isScheduledOn(eff, cursor, weekStartsOn) && !isPostponedOn(habit, cursor)) {
        const skip = cursor === today && satisfiedToday
        if (!skip) {
          const [y, mo, d] = cursor.split('-').map(Number)
          if (wantsReminder && scheduledReminders < windowDays) {
            const at = new Date(y, mo - 1, d, time.h, time.m, 0, 0)
            if (at.getTime() > now.getTime()) {
              const content = reminderContent(habit, data)
              plan.push({
                id: `habit-reminder-${habit.id}-${cursor}`,
                kind: 'reminder',
                habitId: habit.id,
                date: cursor,
                at,
                ...content
              })
              scheduledReminders++
            }
          }
          if (wantsNudge && scheduledNudges < windowDays) {
            const at = nudgeAt(habit, eff, data, cursor, delay)
            if (at && at.getTime() > now.getTime()) {
              const content = nudgeContent(habit, cursor)
              plan.push({
                id: `habit-nudge-${habit.id}-${cursor}`,
                kind: 'nudge',
                habitId: habit.id,
                date: cursor,
                at,
                ...content
              })
              scheduledNudges++
            }
          }
          if (plan.length >= PLAN_MAX_REMINDERS * 2) return plan
        }
      }
      cursor = addDays(cursor, 1)
    }
  }
  return plan
}

module.exports = {
  // constants
  SLOT_REMINDER_TIMES,
  DEFAULT_SETTINGS_NOTIFICATIONS,
  PLAN_WINDOW_DAYS,
  PLAN_MAX_REMINDERS,
  WALK_DAY_LIMIT,
  NUDGE_DEFAULT_DELAY_MINUTES,
  NUDGE_DELAY_OPTIONS,
  NUDGE_MIN_DELAY,
  NUDGE_MAX_DELAY,
  NUDGE_MAX_MESSAGE_LEN,
  NUDGE_MAX_MESSAGES,
  DEFAULT_NUDGE_MESSAGES,
  DEFAULT_REMINDER_MESSAGE,
  REMINDER_MAX_MESSAGE_LEN,
  // time helpers
  isValidTime,
  parseTime,
  formatTime,
  localYmd,
  reminderContent,
  nudgeMessagesOf,
  // settings + resolution
  notificationSettings,
  frequencyForReminders,
  resolveReminderTime,
  resolveDueTime,
  resolveNudgeDelay,
  nudgeAt,
  nudgeMessage,
  defaultNudgeMessage,
  // the plan
  computeReminderPlan
}
