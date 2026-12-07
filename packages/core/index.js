// @habit-tracker/core — the single source of truth for every business
// rule the desktop and Android apps must agree on: recurrence/streaks,
// schema gate, validation/healing, dates, defaults, starter presets, IDs.
//
// PURITY CONTRACT: this package must stay pure JavaScript. No fs/path/os or
// any other Node builtin, no Electron, no React, no react-native. Runtime
// dependencies allowed: date-fns and uuid only. Enforced by eslint.config.js
// (no-restricted-imports / no-restricted-globals) and CI.
//
// Dates enter scoring/validation as arguments; no Date.now() in logic paths.

const { generateId } = require('./src/ids')
const { sanitizeInput } = require('./src/sanitize')
const {
  getCurrentDate,
  formatDate,
  parseDate,
  getStartOfWeek,
  getEndOfWeek,
  getWeekNumber,
  getDaysInMonth
} = require('./src/dates')
const {
  fatigueMultiplier,
  calculateTaskScoreBreakdown,
  calculateDayScore,
  groupTasksByDate
} = require('./src/scoring')
const { getTaskCategory } = require('./src/categories')
const { createDefaultData } = require('./src/defaults')
const { checkSchemaVersion, validateAndHealData } = require('./src/schema')
const recurrence = require('./src/recurrence')
const times = require('./src/times')
const workouts = require('./src/workouts')
const reading = require('./src/reading')
const reminderplan = require('./src/reminderplan')
const dayend = require('./src/dayend')
const { rebaseSaveOntoFresh } = require('./src/merge')
const { STARTER_GROUPS, STARTER_HABITS } = require('./src/presets')

module.exports = {
  // ids
  generateId,
  // sanitize
  sanitizeInput,
  // dates
  getCurrentDate,
  formatDate,
  parseDate,
  getStartOfWeek,
  getEndOfWeek,
  getWeekNumber,
  getDaysInMonth,
  // legacy scoring (kept so old task data stays readable)
  fatigueMultiplier,
  calculateTaskScoreBreakdown,
  calculateDayScore,
  groupTasksByDate,
  getTaskCategory,
  // defaults + presets
  createDefaultData,
  STARTER_GROUPS,
  STARTER_HABITS,
  // schema
  checkSchemaVersion,
  validateAndHealData,
  // additive rebase (SYNC-DESIGN Option A) — used by whole-file writers
  rebaseSaveOntoFresh,
  // recurrence engine (canonical habit math)
  systemFrequencies: recurrence.systemFrequencies,
  isScheduledOn: recurrence.isScheduledOn,
  effectiveFrequency: recurrence.effectiveFrequency,
  habitWeekdays: recurrence.habitWeekdays,
  weekdaysPinnable: recurrence.weekdaysPinnable,
  isPostponedOn: recurrence.isPostponedOn,
  sanitizePostponedOn: recurrence.sanitizePostponedOn,
  postponeOn: recurrence.postponeOn,
  unpostponeOn: recurrence.unpostponeOn,
  periodKey: recurrence.periodKey,
  periodLabel: recurrence.periodLabel,
  countDoneInPeriod: recurrence.countDoneInPeriod,
  evaluateHabitStatus: recurrence.evaluateHabitStatus,
  calculateStreak: recurrence.calculateStreak,
  calculateBestStreak: recurrence.calculateBestStreak,
  totalCompletions: recurrence.totalCompletions,
  indexCompletions: recurrence.indexCompletions,
  describeFrequency: recurrence.describeFrequency,
  nextDueDates: recurrence.nextDueDates,
  addDays: recurrence.addDays,
  diffDays: recurrence.diffDays,
  dayOfWeek: recurrence.dayOfWeek,
  startOfWeekOf: recurrence.startOfWeek,
  endOfWeekOf: recurrence.endOfWeek,
  // time-of-day slots ("N times a day" habits)
  SLOT_KEYS: times.SLOT_KEYS,
  TIME_OF_DAY_SLOTS: times.TIME_OF_DAY_SLOTS,
  isValidSlotKey: times.isValidSlotKey,
  slotInfo: times.slotInfo,
  slotForHour: times.slotForHour,
  effectiveTimesPerDay: times.effectiveTimesPerDay,
  resolveTimesOfDay: times.resolveTimesOfDay,
  countSlotDoneOnDate: times.countSlotDoneOnDate,
  // strength training / calisthenics (v1.2.0)
  MAX_EXERCISES: workouts.MAX_EXERCISES,
  MAX_SETS: workouts.MAX_SETS,
  DEFAULT_UNIT: workouts.DEFAULT_UNIT,
  WORKOUT_TEMPLATES: workouts.WORKOUT_TEMPLATES,
  workoutPackOf: workouts.workoutPackOf,
  isWorkoutHabit: workouts.isWorkoutHabit,
  sanitizeSetEntry: workouts.sanitizeSetEntry,
  sanitizeWorkoutSets: workouts.sanitizeWorkoutSets,
  hasWorkoutLog: workouts.hasWorkoutLog,
  lastWorkoutLog: workouts.lastWorkoutLog,
  draftWorkoutSession: workouts.draftWorkoutSession,
  draftToSets: workouts.draftToSets,
  summarizeWorkout: workouts.summarizeWorkout,
  formatSetEntry: workouts.formatSetEntry,
  // reading habits (book title + pages slider — 2026-12-08)
  MAX_BOOK_TITLE_LEN: reading.MAX_BOOK_TITLE_LEN,
  READING_MIN_PAGES: reading.MIN_PAGES,
  READING_MAX_PAGES: reading.MAX_PAGES,
  readingConfigOf: reading.readingConfigOf,
  isReadingHabit: reading.isReadingHabit,
  sanitizeReadingLog: reading.sanitizeReadingLog,
  hasReadingLog: reading.hasReadingLog,
  lastReadingLog: reading.lastReadingLog,
  summarizeReading: reading.summarizeReading,
  // configurable day-end time (2026-12-08)
  DEFAULT_DAY_END_TIME: dayend.DEFAULT_DAY_END_TIME,
  resolveDayEndTime: dayend.resolveDayEndTime,
  effectiveToday: dayend.effectiveToday,
  isDayEndExtension: dayend.isDayEndExtension,
  // reminder + nudge planning (v1.2.0 — shared by both apps)
  SLOT_REMINDER_TIMES: reminderplan.SLOT_REMINDER_TIMES,
  DEFAULT_SETTINGS_NOTIFICATIONS: reminderplan.DEFAULT_SETTINGS_NOTIFICATIONS,
  PLAN_WINDOW_DAYS: reminderplan.PLAN_WINDOW_DAYS,
  PLAN_MAX_REMINDERS: reminderplan.PLAN_MAX_REMINDERS,
  NUDGE_DEFAULT_DELAY_MINUTES: reminderplan.NUDGE_DEFAULT_DELAY_MINUTES,
  NUDGE_DELAY_OPTIONS: reminderplan.NUDGE_DELAY_OPTIONS,
  NUDGE_MIN_DELAY: reminderplan.NUDGE_MIN_DELAY,
  NUDGE_MAX_DELAY: reminderplan.NUDGE_MAX_DELAY,
  NUDGE_MAX_MESSAGE_LEN: reminderplan.NUDGE_MAX_MESSAGE_LEN,
  NUDGE_MAX_MESSAGES: reminderplan.NUDGE_MAX_MESSAGES,
  DEFAULT_NUDGE_MESSAGES: reminderplan.DEFAULT_NUDGE_MESSAGES,
  DEFAULT_REMINDER_MESSAGE: reminderplan.DEFAULT_REMINDER_MESSAGE,
  REMINDER_MAX_MESSAGE_LEN: reminderplan.REMINDER_MAX_MESSAGE_LEN,
  isValidTime: reminderplan.isValidTime,
  parseTime: reminderplan.parseTime,
  formatTime: reminderplan.formatTime,
  localYmd: reminderplan.localYmd,
  reminderContent: reminderplan.reminderContent,
  nudgeMessagesOf: reminderplan.nudgeMessagesOf,
  frequencyForReminders: reminderplan.frequencyForReminders,
  notificationSettings: reminderplan.notificationSettings,
  resolveReminderTime: reminderplan.resolveReminderTime,
  resolveDueTime: reminderplan.resolveDueTime,
  resolveNudgeDelay: reminderplan.resolveNudgeDelay,
  nudgeAt: reminderplan.nudgeAt,
  nudgeMessage: reminderplan.nudgeMessage,
  defaultNudgeMessage: reminderplan.defaultNudgeMessage,
  computeReminderPlan: reminderplan.computeReminderPlan
}
