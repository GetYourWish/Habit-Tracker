// plan.js — thin re-export of the PURE reminder + nudge planning rules.
//
// HISTORY: this module used to hold the planning logic itself (the
// 2026-10-22 notification system). As of v1.2.0 the exact same rules live
// in @habit-tracker/core (src/reminderplan.js) so the DESKTOP app can plan
// identical notifications from the same habit.json — the zero-drift rule
// that governs every other shared computation. This file remains as the
// mobile import surface: every screen and test that imported it keeps
// working, and the rules cannot fork between platforms.
//
// Everything here is still pure (no expo-notifications, no react-native).
// The impure half (scheduling through expo-notifications) lives in
// reminders.js.
//
// v1.2.0 additions beyond the original module: the NUDGE system —
// motivational messages that fire AFTER the due moment when a habit is
// still unchecked (habit.nudge = { enabled, delayMinutes?, message? },
// settings.notifications.nudgeEnabled / nudgeDelayMinutes). See
// core/src/reminderplan.js for the full data model and rules.

export {
  SLOT_REMINDER_TIMES,
  DEFAULT_SETTINGS_NOTIFICATIONS,
  PLAN_WINDOW_DAYS,
  PLAN_MAX_REMINDERS,
  NUDGE_DEFAULT_DELAY_MINUTES,
  NUDGE_DELAY_OPTIONS,
  NUDGE_MIN_DELAY,
  NUDGE_MAX_DELAY,
  NUDGE_MAX_MESSAGE_LEN,
  DEFAULT_NUDGE_MESSAGES,
  isValidTime,
  parseTime,
  formatTime,
  notificationSettings,
  resolveReminderTime,
  resolveDueTime,
  resolveNudgeDelay,
  nudgeAt,
  nudgeMessage,
  defaultNudgeMessage,
  computeReminderPlan
} from '@habit-tracker/core'
