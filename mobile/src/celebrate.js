// celebrate.js — the mobile completion feedback (user request 2026-12-08:
// "play a sound after the completion of a habit and a nice simple
// satisfying animation"). The desktop twin is desktop/src/celebrate.js
// (WebAudio chime + CSS pop) — same observable behavior, platform-native
// plumbing (the AGENT.md allows UI/notification plumbing to differ where
// the OS provides no shared primitive).
//
// SOUND: a bundled 0.37 s chime (assets/complete.wav — two rising notes,
// the same G5→C6 pair the desktop synthesizes) played through expo-audio.
//
// 2026-12-08 CRASH FIX (release v1.4.0 "app crashes on open"): the chime
// was originally built on expo-av@16.0.8. expo-av is UNMAINTAINED and does
// not support the New Architecture (expo-doctor flags it), and its native
// side is NOT lazy: its legacy AVPackage is eagerly instantiated by the
// Expo module registry AT APP STARTUP — before any JS runs — and the
// AVManager constructor does System.loadLibrary("expo-av") plus a JNI
// initHybrid() call on every single launch. A native failure there kills
// the process with no JavaScript error anywhere (exactly the reported
// symptom: compiles fine, crashes on open, nothing to see). expo-audio is
// the SDK-57-supported replacement and registers ONLY a lazy Kotlin
// module — zero native code runs unless the app actually asks for a
// sound. Swapping the package keeps the feature and removes the only
// eager native initialization v1.4.0 introduced.
//
// Guards (same discipline as notifications/reminders.js):
//   - expo-audio is loaded LAZILY inside the play call, so importing this
//     module never loads native code (the jest environment stays clean);
//   - any failure (module missing, playback error, muted device) is a
//     silent no-op — a celebration must never take the tracker down;
//   - 100% offline: a local asset, no network permission involved.
//
// ANIMATION: `popScale` — the spring config the Today screen feeds into
// React Native's Animated.spring to bounce the check circle when an
// occurrence turns done (desktop uses the .just-done CSS keyframe).

export const POP_SPRING = {
  friction: 4,
  tension: 220,
  useNativeDriver: true
}

let AudioApi = null
let player = null
let playerReady = false

function audioApi() {
  if (!AudioApi) {
    // Lazy on purpose (see file header). In the test env without a mock
    // this require may throw — contained here, callers stay clean.
    AudioApi = require('expo-audio')
  }
  return AudioApi
}

/**
 * Play the completion chime (best-effort, never throws).
 * @returns {boolean} true when playback was actually triggered
 */
export function playCompletionChime() {
  try {
    const api = audioApi()
    if (!api || typeof api.createAudioPlayer !== 'function') return false
    if (!playerReady) {
      // One persistent player for the app's lifetime; the bundled asset
      // is passed as the classic Metro require() asset id.
      player = api.createAudioPlayer(require('../assets/complete.wav'))
      playerReady = true
    }
    if (!player || typeof player.play !== 'function') return false
    // replay: rewind first so a second completion starts the chime over
    if (typeof player.seekTo === 'function') player.seekTo(0)
    player.play()
    return true
  } catch (e) {
    return false
  }
}
