// haptics.js — a subtle haptic tick on check-in toggles (v1.2.0 user
// request: "haptic tick on every check-in").
//
// Built on React Native's built-in Vibration module — NO new dependency,
// and the only new Android capability it needs is the normal-level
// VIBRATE permission (auto-granted at install, zero privacy surface; the
// offline manifest plugin now keeps it declared, see
// plugins/with-offline-manifest.js and the README permission inventory).
//
// Same discipline as notifications/reminders.js: lazy require, total
// failure tolerance. Haptics are pure sugar — a missing module, a device
// with no vibrator or a test environment must never take the tracker down.
//
// The tick is deliberately SHORT (a 12 ms tap, not a buzz) so checking off
// a long list stays pleasant.

let Vibration = null
let failed = false

function api() {
  if (Vibration === null && !failed) {
    try {
      // Lazy on purpose: keeps Node/jest test environments clean.
      Vibration = require('react-native').Vibration
    } catch (e) {
      failed = true
    }
  }
  return Vibration
}

const TICK_MS = 12

/** Fire the light check-in tick. Never throws, never returns a value. */
export function checkInTick() {
  try {
    const v = api()
    if (v && typeof v.vibrate === 'function') v.vibrate(TICK_MS)
  } catch (e) {
    /* a failed tick is never worth surfacing */
  }
}

/** A slightly longer confirmation for completing a workout log. */
export function workoutSavedTick() {
  try {
    const v = api()
    if (v && typeof v.vibrate === 'function') v.vibrate([0, 18, 60, 18])
  } catch (e) {
    /* ignore */
  }
}
