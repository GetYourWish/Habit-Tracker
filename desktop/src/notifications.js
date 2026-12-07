// notifications.js — the DESKTOP half of the v1.2.0 reminder/nudge parity.
//
// Android schedules OS alarms through expo-notifications (the plan from
// @habit-tracker/core); a desktop has no daemon, so Habit Tracker fires the
// SAME notifications from the shared core rules WHILE THE APP IS OPEN:
// every tick, `dueNotifications` computes which entries came due in the
// last DESKTOP_CATCHUP_MS window, are still unchecked, and have not been
// fired in this session — App.jsx displays them through Electron's
// Notification IPC (electron/main.cjs 'show-notification').
//
// The RULES are not re-implemented here: due time, nudge delay, the master
// switches, the custom message and the satisfied-check all come from
// @habit-tracker/core — the exact same functions the Android plan uses.
// Zero drift by construction. Everything is pure functions of (data, now,
// fired) so the whole module is unit-testable with a pinned clock.
//
// 2026-12-08: the plan honors the per-habit weekday pin and postponement
// (core.effectiveFrequency / isPostponedOn), the configurable day-end time
// (core.effectiveToday), the customizable reminder body (per habit and
// global setting), and carries `openFile` — the per-habit notification
// click action (electron opens that file when the toast is clicked).
//
// OFFLINE: desktop notifications are OS toasts raised by Electron — no
// network surface exists (netlock cancels every non-file request and
// Chromium's background networking is disabled at startup). The click
// action only ever opens a LOCAL file via shell.openPath.

import {
  evaluateHabitStatus,
  indexCompletions,
  isScheduledOn,
  notificationSettings,
  frequencyForReminders,
  effectiveFrequency,
  isPostponedOn,
  resolveNudgeDelay,
  nudgeAt,
  nudgeMessage,
  reminderContent,
  effectiveToday,
  resolveDayEndTime
} from '@habit-tracker/core'

// How long after its moment a notification is still worth firing — the app
// must have been RUNNING at (roughly) the due time; a 09:00 reminder is not
// replayed when the app opens at 15:00.
export const DESKTOP_CATCHUP_MS = 10 * 60 * 1000

// How often the scheduler ticks (App.jsx sets the interval).
export const DESKTOP_TICK_MS = 30 * 1000

/**
 * The notifications that are due RIGHT NOW and not yet fired.
 *
 * @param {object|null} data       healed habit.json content
 * @param {Date}        [now]      wall clock (tests pin this)
 * @param {Set<string>} [fired]    ids already shown this session
 * @param {number}      [windowMs] catch-up window (default 10 min)
 * @returns {Array<{id, kind: 'reminder'|'nudge', title, body, habitId, openFile?}>}
 *   `openFile` — habit.notificationAction.openFile: Electron opens this
 *   local file when the toast is clicked (user request 2026-12-08).
 */
export function dueNotifications(data, now = new Date(), fired = new Set(), windowMs = DESKTOP_CATCHUP_MS) {
  if (!data || !Array.isArray(data.habits)) return []
  const settings = notificationSettings(data)
  if (!settings.enabled) return []

  const today = effectiveToday(now, resolveDayEndTime(data.settings))
  const weekStartsOn = (data.settings && data.settings.weekStartsOn) ?? 1
  const completionsByHabit = indexCompletions(data.completions || [])
  const windowStart = new Date(now.getTime() - windowMs)
  const out = []

  for (const habit of data.habits) {
    if (!habit || typeof habit !== 'object' || !habit.id) continue
    if (habit.archived) continue
    const wantsReminder = !!(habit.reminder && habit.reminder.enabled === true)
    const wantsNudge = !!(habit.nudge && habit.nudge.enabled === true && settings.nudgeEnabled)
    if (!wantsReminder && !wantsNudge) continue
    const frequency = frequencyForReminders(data, habit)
    if (!frequency) continue
    const eff = effectiveFrequency(habit, frequency)
    // Only on days the habit is actually due — honoring the weekday pin —
    // and never on a postponed day (the same isScheduledOn/isPostponedOn
    // the shared plan walks with).
    if (!isScheduledOn(eff, today, weekStartsOn) || isPostponedOn(habit, today)) continue
    // A satisfied habit nags nobody — identical to the plan's skip rule.
    const status = evaluateHabitStatus(habit, eff, completionsByHabit, today, weekStartsOn)
    if (status.satisfied) continue

    // The per-habit click action (request 2026-12-08): tapping the toast
    // opens this local file instead of just focusing the app.
    const openFile = habit.notificationAction && typeof habit.notificationAction.openFile === 'string'
      ? habit.notificationAction.openFile
      : undefined

    if (wantsReminder) {
      const at = nudgeAt(habit, eff, data, today, 0) // due moment today
      const id = `desktop-reminder-${habit.id}-${today}`
      if (at && at > windowStart && at <= now && !fired.has(id)) {
        out.push({ id, kind: 'reminder', habitId: habit.id, openFile, ...reminderContent(habit, data) })
      }
    }
    if (wantsNudge) {
      const at = nudgeAt(habit, eff, data, today, resolveNudgeDelay(habit, data))
      const id = `desktop-nudge-${habit.id}-${today}`
      if (at && at > windowStart && at <= now && !fired.has(id)) {
        const icon = habit.icon && String(habit.icon).trim() ? `${habit.icon} ` : ''
        out.push({
          id,
          kind: 'nudge',
          habitId: habit.id,
          openFile,
          title: `${icon}${habit.title || 'Habit'}`.slice(0, 120),
          body: nudgeMessage(habit, today)
        })
      }
    }
  }
  return out
}
