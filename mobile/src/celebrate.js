// celebrate.js — the mobile completion feedback (user request 2026-12-08:
// "play a sound after the completion of a habit and a nice simple
// satisfying animation"). The desktop twin is desktop/src/celebrate.js
// (WebAudio chime + CSS pop) — same observable behavior, platform-native
// plumbing (the AGENT.md allows UI/notification plumbing to differ where
// the OS provides no shared primitive).
//
// SOUND: a bundled 0.37 s chime (assets/complete.wav — two rising notes,
// the same G5→C6 pair the desktop synthesizes) played through expo-av.
// Guards (same discipline as notifications/reminders.js):
//   - expo-av is loaded LAZILY inside the play call, so importing this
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

let Audio = null
let sound = null
let soundReady = false

function audioApi() {
  if (!Audio) {
    // Lazy on purpose (see file header). In the test env without a mock
    // this require may throw — contained here, callers stay clean.
    Audio = require('expo-av')
  }
  return Audio
}

/**
 * Play the completion chime (best-effort, never throws).
 * @returns {boolean} true when playback was actually triggered
 */
export async function playCompletionChime() {
  try {
    const api = audioApi()
    if (!api || !api.Audio || !api.Audio.Sound) return false
    if (!soundReady) {
      // eslint-disable-next-line global-require
      sound = new api.Audio.Sound()
      await sound.loadAsync(require('../assets/complete.wav'))
      soundReady = true
    }
    await sound.replayAsync()
    return true
  } catch (e) {
    return false
  }
}
