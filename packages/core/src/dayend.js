// dayend.js — the configurable "when does the day roll over?" model.
//
// The user asked for it on 2026-12-08: a habit done at 00:45 after a late
// evening should still count for YESTERDAY, not be lost to a generic
// midnight rollover. `settings.dayEndTime` ('HH:MM', default '02:00') is
// the moment the current habit-day ENDS: any wall-clock time BEFORE it
// still belongs to the previous calendar date.
//
//   settings.dayEndTime = '02:00'  (the default)
//     Mon 23:50 → 'Mon'      Mon 00:45 → 'Mon' (still Sunday's calendar
//     date? no — Sunday 23:xx and Monday 00:45 BOTH resolve to Sunday)
//     Mon 02:00 → 'Mon' (the new day begins exactly at the boundary)
//   settings.dayEndTime = '00:00'  → plain midnight rollover (legacy
//     behavior — 00:00 is never "before" itself)
//
// Purity contract: no clock access. effectiveToday takes `now` as an
// argument; both apps and the reminder planner pass their own clock so
// desktop and Android resolve the identical day from the same wall time.

// Self-contained 'HH:MM' parser (kept local on purpose: reminderplan.js
// requires this module for its own day resolution, so depending back on it
// would create a require cycle).
function parseTime(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ''))
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  if (h > 23 || min > 59) return null
  return { h, m: min }
}

// The shipped default: the day ends at 02:00 (late-night check-ins still
// count for the day that just "ended").
const DEFAULT_DAY_END_TIME = '02:00'

// Resolve the effective day-end 'HH:MM' from a settings object (accepts
// data.settings or a whole data file — both shapes are used by callers).
// Anything that is not a valid HH:MM falls back to the default.
function resolveDayEndTime(settings) {
  const raw = settings && typeof settings === 'object'
    ? (settings.dayEndTime != null ? settings.dayEndTime : (settings.settings && settings.settings.dayEndTime))
    : null
  const parsed = parseTime(raw)
  if (!parsed) return DEFAULT_DAY_END_TIME
  const p = n => String(n).padStart(2, '0')
  return `${p(parsed.h)}:${p(parsed.m)}`
}

// Local-calendar 'YYYY-MM-DD' for a Date (same convention as the whole app).
function localYmd(date) {
  const p = n => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`
}

// The CURRENT habit-day for a wall-clock moment: the calendar date of
// `now`, shifted back one day while the clock is still inside the tail of
// the previous habit-day (before dayEndTime). dayEndTime '00:00' behaves
// exactly like the old midnight rollover.
function effectiveToday(now, dayEndTime) {
  const de = parseTime(dayEndTime) || parseTime(DEFAULT_DAY_END_TIME)
  const d = new Date(now.getTime())
  const minutes = d.getHours() * 60 + d.getMinutes()
  const boundary = de.h * 60 + de.m
  if (boundary > 0 && minutes < boundary) {
    d.setDate(d.getDate() - 1)
  }
  return localYmd(d)
}

// True while `now` sits inside the extended tail of the previous day —
// used by the Today UI to hint "this still counts for <date>".
function isDayEndExtension(now, dayEndTime) {
  const de = parseTime(dayEndTime) || parseTime(DEFAULT_DAY_END_TIME)
  if (!de) return false
  const minutes = now.getHours() * 60 + now.getMinutes()
  const boundary = de.h * 60 + de.m
  return boundary > 0 && minutes < boundary
}

module.exports = {
  DEFAULT_DAY_END_TIME,
  resolveDayEndTime,
  effectiveToday,
  isDayEndExtension,
  localYmd
}
