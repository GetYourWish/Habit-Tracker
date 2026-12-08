# v1.4.0 — Day-end time, reading habits, postponement, weekday pins, notification actions, completion feedback

Scope decided with the user (2026-12-08). Nine asks, all shipped on BOTH
platforms (full parity — every data shape written by one app is written
byte-identically by the other through `@habit-tracker/core` 1.2.0 → 1.3.0):

1. **A habit that is done sends no offset (nudge/reminder) notification**
   — already true since v1.2.0 (the plan skips a satisfied habit's today
   entries); now additionally locked by explicit regression tests on both
   the plan and the desktop firing loop.
2. **Configurable day-end time** (`settings.dayEndTime`, default 02:00) —
   a 00:45 check-in still counts for the evening that just ended; set
   00:00 for the classic midnight rollover. Applies to check-in dating,
   the Today page and the reminder plan.
3. **Sound + animation on completion** — a short G5→C6 chime (Web Audio on
   desktop; bundled WAV via expo-audio on Android) plus a pop animation
   (CSS keyframe / Animated.spring). Gated by `settings.completionSound`
   (default on).
4. **Customizable reminder message** — `settings.notifications.
   reminderMessage` (global default) + `habit.reminder.message` (per
   habit), both editors, both Settings screens.
5. **Adaptive check-ins** — reading habits get a PAGES SLIDER
   (`habit.reading = { bookTitle, dailyPages }`); workout habits already
   had the set-logger picker. The book title rides into every log
   (`completion.reading = { pages, book }`) for future report generation
   (`core.summarizeReading` groups sessions by book).
6. **Notification click actions** — `habit.notificationAction.openFile`:
   clicking the habit's toast opens THAT FILE on desktop (shell.openPath,
   picked via a new file dialog IPC); on Android the tap opens that
   habit's editor (payload already carried habitId).
7. **Postponement** — `habit.postponedOn`: push a habit to the next day
   (⏭ button). A postponed day is not a due day: no streak hit, no
   reminders, shown in a "Postponed" bucket with an undo. Especially for
   3×/week habits.
8. **Habit description** — `habit.description` (≤ 280 chars), shown under
   the title on Today, editable in both editors.
9. **Nudge message pools** — `habit.nudge.messages` (one per line in the
   editor, ≤ 10): a different one of the user's own messages is picked
   each day (deterministic per habit+day, stable across re-syncs). Wins
   over the legacy single `message`, which still works.

Plus: **specific weekday picking** (the IMPORTANT ask) — `habit.weekdays`
pins any daily/weekly-style habit to chosen days of the week (a daily
habit pinned to Mon/Wed/Fri IS a Mon/Wed/Fri habit); the picker appears in
both editors for the supporting cadences.

## Data model (additive — schemaVersion stays 1, old installs keep working)

- `settings.dayEndTime = 'HH:MM'` (default resolved at runtime — no
  fixture churn)
- `settings.notifications.reminderMessage` (default
  `'Reminder: it's time to check it off.'`)
- `settings.completionSound = boolean` (default true)
- `habit.description`, `habit.weekdays` (0–6, 0 = Sunday),
  `habit.postponedOn` (sorted unique dates, capped 366),
  `habit.reading = { bookTitle?, dailyPages? }`,
  `habit.notificationAction = { openFile }`,
  `habit.reminder.message`, `habit.nudge.messages`
- `completion.reading = { pages, book? }`
- Healing, the schema gate and the golden fixtures are untouched — the new
  keys ride along (dual-runtime fixture tests re-verified).

## Core (@habit-tracker/core 1.2.0 → 1.3.0, pins updated in both apps)

- NEW `src/dayend.js` — `resolveDayEndTime` / `effectiveToday` /
  `isDayEndExtension` (pure, no clock).
- NEW `src/reading.js` — config detection, log sanitizing, last-session
  lookup, per-book summaries for reports.
- `src/recurrence.js` — `effectiveFrequency` (weekday pin merge; used by
  evaluateHabitStatus, calculateStreak, describeFrequency and the plan),
  postpone helpers (`isPostponedOn`, `postponeOn`, `unpostponeOn`,
  `sanitizePostponedOn`); postponed days never break streaks; status
  carries a `postponed` flag.
- `src/reminderplan.js` — customizable reminder body, nudge message pool
  (deterministic daily pick), day-end-aware "today", weekday-pin-aware
  scheduling, no entries on postponed days.
- Tests: NEW `dayend.test.js`, `reading.test.js`,
  `schedule-overrides.test.js`; `reminderplan.test.js` extended (message
  customization, pool, day-end plan, satisfied/postponed skip locks).

## Android (mobile/)

- TodayScreen: description line, 📖 book chip, postpone ⏭ + undo,
  postponed bucket, day-end hint under the hero date, pop animation on
  the check circle, chime on check-in (sound setting gated).
- NEW `ReadingSheet` — the pages slider (dependency-free custom slider),
  +5/+10/+25 chips, "like last time" prefill, add-or-edit save through
  `actions.logReadingCompletion`.
- NEW `src/celebrate.js` — lazy expo-audio chime (bundled
  `assets/complete.wav`) + the pop spring config.
- HabitSheet: description field, weekday picker chips, reading section
  (book title + daily pages goal), reminder message field, nudge pool
  textarea (one per line).
- Actions: `postponeHabit` / `unpostponeHabit` / `logReadingCompletion`;
  create/update handle the new habit fields with the same null-clears
  semantics as desktop.
- Settings: default reminder message, completion sound switch, day-end
  time picker (Calendar).
- App: notification tap opens that habit's editor (habitId payload).
- Dependency: `expo-audio@57.0.5` (local asset playback only — no network
  permission involved; the offline manifest markers are unchanged).
  REPLACED `expo-av@16.0.8` post-release (2026-12-08 crash report
  "compiles fine, crashes on open"): expo-av is unmaintained, does not
  support the New Architecture, and its legacy AVPackage eagerly
  constructs AVManager at APP STARTUP — `System.loadLibrary("expo-av")`
  plus a JNI `initHybrid()` on every launch, before any JS runs — so a
  native failure there kills the process with no JavaScript error to
  show. expo-audio registers only a lazy Kotlin module (zero native code
  at startup); the chime itself stays lazy + failure-tolerant in
  `src/celebrate.js`, and `package-contract.test.js` pins expo-av's
  removal exactly as the old drag-library removals are pinned.
- Tests: NEW `v1.4.0-features.test.js` (15 tests); notifications-plan and
  habit-sheet expectations updated for the new fields.

## Windows (desktop/)

- TodayView: description, 📖 reading button + NEW `ReadingLogDialog`
  (pages slider, quick chips, book prefill), postpone ⏭ + undo +
  postponed section, day-end hint, chime on check-in, check-circle pop
  (`.just-done` CSS keyframe).
- NEW `src/celebrate.js` — Web Audio two-note chime, no asset, no
  dependency.
- HabitEditor: description, weekday picker (hidden for date-phased
  cadences), reading section, custom reminder message, notification
  click-action file field with a native Browse… dialog, nudge pool
  textarea.
- Settings (Notifications tab): default reminder message + completion
  sound; (Calendar tab): day-end time.
- Electron: `show-notification` carries an optional `clickAction` —
  clicking opens the habit's chosen file (shell.openPath) instead of just
  focusing the window; NEW `choose-notification-file` dialog IPC.
- notifications.js: day-end-aware today, weekday-pin + postponement aware,
  custom bodies, openFile passthrough.
- Tests: NEW `TodayExtras.test.jsx` (14 tests); TodayView/WorkoutAndNudges
  label assertions updated.

## Fixes along the way

- `eslint` (newer flat-config resolution) surfaced 4 pre-existing errors
  on HEAD: an unused `weekStartsOn` parameter in core `isScheduledOn`
  (renamed `_weekStartsOn`) and node-builtin imports in the desktop
  offline-scan TEST (test files now explicitly allow node builtins — they
  are dev tooling that reads the filesystem; the shipped-source scan is
  unchanged). Lint is back to zero errors.
