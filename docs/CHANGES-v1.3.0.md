# v1.3.0 — Strength training, motivational nudges, haptics

Scope decided with the user (2026-10-24): calisthenics-first workout
logging with fully user-definable exercises ("pack habits"), a
motivational nudge that fires 30 minutes after the due time while a habit
is still unchecked, a haptic tick on check-ins, quick workout logging
from the Today screen, kg as the default unit (switchable), and FULL
parity: every feature works on both Android and Windows.

## Data model (additive — schemaVersion stays 1, old installs keep working)

- `habit.workout = { exercises: [...] }` — the pack: the exercise list a
  workout habit should include. Presence of a usable pack makes the habit
  a workout habit. See `packages/core/src/workouts.js`.
- `completion.sets = [{ exercise, reps, weight? }]` — the logged session.
  `weight` is OPTIONAL: bodyweight sets omit it (kg/lb from
  `settings.units`, default kg). Logging uses add-or-edit semantics: it
  IS the check-in.
- `habit.nudge = { enabled, delayMinutes?, message? }` — the motivational
  nudge; `settings.notifications.nudgeEnabled` + `.nudgeDelayMinutes`
  (defaults true / 30).
- Healing, the schema gate and the golden fixtures are untouched — the
  new keys ride along (verified by the dual-runtime fixture tests).

## Core (@habit-tracker/core 1.1.0 → 1.2.0, pins updated in both apps)

- NEW `src/workouts.js` — packs, set sanitizing, last-session lookup,
  next-session drafts (prefill), summaries, formatting. Calisthenics-first
  `WORKOUT_TEMPLATES` (Push / Pull / Legs & Core / Full body / Skill /
  Weighted upper / Weighted lower / Core focus).
- NEW `src/reminderplan.js` — the reminder planner PROMOTED from the
  mobile app (mobile `src/notifications/plan.js` is now a re-export shim)
  and extended with the nudge kind: due time + delay, custom message with
  deterministic fallbacks, per-kind quotas, satisfied/due-day/master-switch
  rules identical for both platforms. Zero drift by construction.
- Tests: `tests/workouts.test.js`, `tests/reminderplan.test.js`.

## Android (mobile/)

- HabitSheet: workout template picker (create mode), "Track exercises &
  sets" pack editor, Reminder section, and the new Motivational nudge
  section (per-habit delay chips 15–120 min + custom message).
- NEW WorkoutSheet — the session logger: per-exercise set rows (reps
  required, weight optional), pre-filled from the last session, edits
  today's log when already checked.
- TodayScreen: 🏋️ "Log workout" button on workout habits; a haptic tick on
  every check-in (`src/haptics.js`, React Native's built-in Vibration).
- reminders.js: second channel "Motivational nudges", nudge id prefix in
  the cancel sweep, sample nudge in the Settings test button.
- Settings: Motivational nudges master + default delay; Strength training
  unit picker (kg/lb).
- Manifest: VIBRATE is now kept and declared (the haptic tick) — the
  offline plugin gained an upgrade path that strips a stale VIBRATE
  remove-marker from pre-1.3.0 serialized manifests. NO network permission
  was added; the offline surface is otherwise unchanged.
- Tests: NEW `workout-features.test.js` (15 tests); notification,
  manifest and today suites updated. Fixed a latent weekday flake in
  `today-features.test.js` (it silently failed every Monday).

## Windows (desktop/)

- HabitEditor: template picker, pack editor, reminder + nudge fields
  (full parity — the desktop can now set what the phone will honor).
- TodayView: 🏋️ "Log workout" button + NEW `WorkoutLogDialog` with the
  same prefill/save semantics (byte-identical data to the mobile writes).
- Settings: Notifications tab (reminder/nudge masters, default time and
  delay, sample toasts) and Strength tab (kg/lb).
- Local notification delivery while the app runs: `src/notifications.js`
  (pure planner over the SAME core rules) + Electron `Notification` IPC
  in main.cjs (`show-notification`). A desktop cannot wake itself up, so
  notifications only fire while the window is open — documented in the
  README. netlock and the offline source scans are untouched and green.

## Offline guarantee — unchanged and re-verified

No new dependency, no network code, no new network permission. Android
still strips INTERNET/NETWORK_STATE/push/attribution/badge permissions
from every variant (now with VIBRATE kept for haptics); desktop still
cancels every non-file request inside the app. `npm run test` runs the
mobile offline source scan and AAR ground-truth suite; desktop vitest
runs its netlock + source scans.

## Version bumps

- `packages/core` 1.2.0 (additive release; both app pins updated, drift
  guard green)
- `desktop` package 1.3.0
- `mobile` app.json 1.3.0, versionCode 17
