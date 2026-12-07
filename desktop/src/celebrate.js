// celebrate.js — the completion feedback (user request 2026-12-08: "play a
// sound after the completion of a habit and a nice simple satisfying
// animation").
//
// SOUND: a tiny two-note chime synthesized with the Web Audio API — no
// audio file, no dependency, no network. Guards:
//   - a missing/blocked AudioContext (autoplay policy, tests) is a no-op;
//   - one lazily-created context is reused (browsers cap the count);
//   - the caller gates on settings (settings.completionSound !== false).
//
// ANIMATION: lives in CSS (habits.css `.just-done` pop) — TodayView adds
// the class to the check circle of the occurrence that just got checked.

let ctx = null

function audioCtx() {
  if (typeof window === 'undefined') return null
  const Ctor = window.AudioContext || window.webkitAudioContext
  if (!Ctor) return null
  try {
    if (!ctx) ctx = new Ctor()
    // A context suspended by the browser's autoplay policy resumes on the
    // first user gesture — a check-in click IS a user gesture.
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      ctx.resume().catch(() => {})
    }
    return ctx
  } catch {
    return null
  }
}

// One soft sine note with a quick exponential decay.
function tone(context, freq, at, dur, gainValue) {
  const osc = context.createOscillator()
  const gain = context.createGain()
  osc.type = 'sine'
  osc.frequency.value = freq
  gain.gain.setValueAtTime(0.0001, at)
  gain.gain.exponentialRampToValueAtTime(gainValue, at + 0.012)
  gain.gain.exponentialRampToValueAtTime(0.0001, at + dur)
  osc.connect(gain)
  gain.connect(context.destination)
  osc.start(at)
  osc.stop(at + dur + 0.05)
}

// The completion chime: G5 → C6 (a rising perfect fourth — reads as
// "done!" at any volume). Total ~0.35 s, quiet enough to not annoy.
export function playCompletionChime() {
  const context = audioCtx()
  if (!context) return false
  try {
    const t = context.currentTime
    tone(context, 783.99, t, 0.22, 0.09)       // G5
    tone(context, 1046.5, t + 0.09, 0.28, 0.11) // C6
    return true
  } catch {
    return false
  }
}
