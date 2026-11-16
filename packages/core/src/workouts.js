// workouts.js — the strength-training / calisthenics model for habit.json.
//
// A habit may be a WORKOUT habit: it carries a "pack" — the list of exercises
// the session is supposed to include (user-defined strings, nothing burned
// in). Checking a workout habit off can attach a SET LOG to the completion:
//   habit.workout  = { exercises: ['Push-ups', 'Dips', …] }   // the pack
//   completion.sets = [ { exercise: 'Push-ups', reps: 12 },
//                       { exercise: 'Push-ups', reps: 10, weight: 20 }, … ]
// `weight` is OPTIONAL on every set — calisthenics is bodyweight by default
// and the field only appears when the user adds load (dip belt, weighted
// vest, barbell). Everything is plain additive data: schemaVersion stays 1,
// healing never touches these keys (unknown habit/completion keys are
// preserved verbatim), and the additive rebase merges completions whole.
//
// Purity contract: same discipline as the rest of @habit-tracker/core —
// pure JS, no clock, no platform imports. Every function is deterministic
// so desktop and Android produce byte-identical structures.

// ---------------------------------------------------------------------------
// Exercise caps (defensive: a fat-fingered or synced-corrupted file must not
// produce a pathological workout log the UI then has to render).
// ---------------------------------------------------------------------------
const MAX_EXERCISES = 30 // per pack
const MAX_SETS = 200 // per logged session
const MAX_NAME_LEN = 60 // exercise name characters
const MAX_REPS = 1000
const MAX_WEIGHT = 2000 // kg or lb — far beyond any human set

// Default weight unit label (settings.units may override with 'lb').
const DEFAULT_UNIT = 'kg'

// ---------------------------------------------------------------------------
// Workout packs — calisthenics-first templates offered in the habit editor.
// DESIGN RULE (presets.js parity): plain rows of user data. Applying a
// template pre-fills the editor; nothing about the created habit is
// special-cased by any logic. Users rename, add and delete exercises freely.
// ---------------------------------------------------------------------------
const WORKOUT_TEMPLATES = [
  {
    key: 'cali-push',
    label: 'Calisthenics — Push',
    icon: '🤸',
    title: 'Push workout',
    frequencyKey: 'twice-weekly',
    slot: 'afternoon',
    exercises: ['Push-ups', 'Diamond push-ups', 'Pike push-ups', 'Bench dips']
  },
  {
    key: 'cali-pull',
    label: 'Calisthenics — Pull',
    icon: '💪',
    title: 'Pull workout',
    frequencyKey: 'twice-weekly',
    slot: 'afternoon',
    exercises: ['Pull-ups', 'Chin-ups', 'Australian rows', 'Scapular pulls']
  },
  {
    key: 'cali-legs',
    label: 'Calisthenics — Legs & Core',
    icon: '🦵',
    title: 'Legs & core workout',
    frequencyKey: 'twice-weekly',
    slot: 'afternoon',
    exercises: ['Bodyweight squats', 'Bulgarian split squats', 'Glute bridges', 'Calf raises', 'Plank', 'Hollow hold']
  },
  {
    key: 'cali-full',
    label: 'Calisthenics — Full body',
    icon: '🔥',
    title: 'Full-body workout',
    frequencyKey: 'thrice-weekly',
    slot: 'afternoon',
    exercises: ['Pull-ups', 'Push-ups', 'Bodyweight squats', 'Dips', 'Leg raises', 'Plank']
  },
  {
    key: 'cali-skills',
    label: 'Calisthenics — Skill work',
    icon: '🎯',
    title: 'Skill practice',
    frequencyKey: 'weekly',
    slot: 'afternoon',
    exercises: ['Handstand practice', 'L-sit practice', 'Skin the cat', 'Negative muscle-ups']
  },
  {
    key: 'weighted-push',
    label: 'Weighted — Upper body',
    icon: '🏋️',
    title: 'Upper body (weights)',
    frequencyKey: 'twice-weekly',
    slot: 'evening',
    exercises: ['Weighted pull-ups', 'Weighted dips', 'Row', 'Overhead press']
  },
  {
    key: 'weighted-lower',
    label: 'Weighted — Lower body',
    icon: '🦿',
    title: 'Lower body (weights)',
    frequencyKey: 'weekly',
    slot: 'evening',
    exercises: ['Squat', 'Deadlift', 'Lunge', 'Calf raise (machine)']
  },
  {
    key: 'core-focus',
    label: 'Core focus',
    icon: '🧱',
    title: 'Core workout',
    frequencyKey: 'thrice-weekly',
    slot: 'morning',
    exercises: ['Plank', 'Side plank', 'Hollow hold', 'Hanging leg raises', 'Ab wheel rollouts']
  }
]

// ---------------------------------------------------------------------------
// Sanitizers (used on the write paths of BOTH apps — never inside
// validateAndHealData, which must stay byte-identical on clean files).
// ---------------------------------------------------------------------------

// The habit's pack as a clean exercise list, or null when the habit is not a
// workout habit. Accepts { exercises: [...] } (or a legacy bare array) and
// returns { exercises: [names…] } with blanks/dupes dropped and caps applied.
function workoutPackOf(habit) {
  const raw = habit && habit.workout
  if (!raw) return null
  const list = Array.isArray(raw) ? raw : Array.isArray(raw.exercises) ? raw.exercises : null
  if (!list) return null
  const seen = new Set()
  const exercises = []
  for (const name of list) {
    if (typeof name !== 'string' && typeof name !== 'number') continue
    const clean = String(name).trim().slice(0, MAX_NAME_LEN)
    if (!clean) continue
    const key = clean.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    exercises.push(clean)
    if (exercises.length >= MAX_EXERCISES) break
  }
  if (!exercises.length) return null
  return { exercises }
}

// Is this habit a workout habit (has a usable pack)?
function isWorkoutHabit(habit) {
  return workoutPackOf(habit) !== null
}

// Clean one set entry { exercise, reps, weight? } for storage. Returns null
// for junk. `weight` survives only as a finite number > 0 (0 / '' / null all
// mean bodyweight and are dropped — the presence of the key is what marks a
// loaded set).
function sanitizeSetEntry(entry) {
  if (!entry || typeof entry !== 'object') return null
  const exercise = typeof entry.exercise === 'string' || typeof entry.exercise === 'number'
    ? String(entry.exercise).trim().slice(0, MAX_NAME_LEN)
    : ''
  if (!exercise) return null
  const reps = Math.round(Number(entry.reps))
  if (!Number.isFinite(reps) || reps < 1 || reps > MAX_REPS) return null
  const out = { exercise, reps }
  const weight = Number(entry.weight)
  if (Number.isFinite(weight) && weight > 0 && weight <= MAX_WEIGHT) {
    out.weight = Math.round(weight * 100) / 100
  }
  return out
}

// Clean a whole logged session: junk dropped, order preserved, capped.
// Returns a non-empty array or null (null = "no log on this completion").
function sanitizeWorkoutSets(sets) {
  if (!Array.isArray(sets) || !sets.length) return null
  const out = []
  for (const entry of sets) {
    const clean = sanitizeSetEntry(entry)
    if (clean) out.push(clean)
    if (out.length >= MAX_SETS) break
  }
  return out.length ? out : null
}

// Does this completion carry a workout log?
function hasWorkoutLog(completion) {
  return !!(completion && sanitizeWorkoutSets(completion.sets))
}

// ---------------------------------------------------------------------------
// History helpers
// ---------------------------------------------------------------------------

// The most recent completion (by date, then createdAt) of a habit that
// carries a workout log, or null. Used to pre-fill the next session and to
// show "last time" in the logger.
function lastWorkoutLog(completions, habitId) {
  let best = null
  for (const c of completions || []) {
    if (!c || c.habitId !== habitId) continue
    if (!Array.isArray(c.sets) || !c.sets.length) continue
    const stamp = `${c.date || ''}|${c.createdAt || ''}`
    const bestStamp = best ? `${best.date || ''}|${best.createdAt || ''}` : ''
    if (!best || stamp > bestStamp) best = c
  }
  return best
}

// Draft the NEXT session for a workout habit: the pack's exercises, each
// seeded with the reps (and weight, when the last session had one) of the
// matching exercise in the last log. Exercises without history start with
// one empty set. Shape (UI state, not persisted directly):
//   [ { exercise: 'Push-ups', sets: [{ reps: 12, weight?: 20 }, …] }, … ]
function draftWorkoutSession(habit, lastLog) {
  const pack = workoutPackOf(habit)
  if (!pack) return []
  const lastByExercise = {}
  if (lastLog && Array.isArray(lastLog.sets)) {
    for (const s of lastLog.sets) {
      if (!s || typeof s.exercise !== 'string') continue
      const key = s.exercise.toLowerCase()
      if (!lastByExercise[key]) lastByExercise[key] = []
      lastByExercise[key].push(s)
    }
  }
  return pack.exercises.map(name => {
    const history = lastByExercise[name.toLowerCase()] || []
    const sets = history.length
      ? history.map(s => {
          const out = { reps: Math.max(1, Math.round(Number(s.reps) || 1)) }
          const w = Number(s.weight)
          if (Number.isFinite(w) && w > 0) out.weight = w
          return out
        })
      : [{ reps: '' }]
    return { exercise: name, sets }
  })
}

// Flatten a draft session (the UI shape above) into the completion's
// `sets` array. Returns null when nothing was filled in.
function draftToSets(draft) {
  if (!Array.isArray(draft)) return null
  const out = []
  for (const block of draft) {
    if (!block || typeof block !== 'object' || !block.exercise) continue
    for (const s of Array.isArray(block.sets) ? block.sets : []) {
      const clean = sanitizeSetEntry({
        exercise: typeof block.exercise === 'string' || typeof block.exercise === 'number'
          ? String(block.exercise)
          : '',
        reps: s && s.reps,
        weight: s && s.weight
      })
      if (clean) out.push(clean)
    }
  }
  return out.length ? out : null
}

// A one-line summary of a logged session for chips/rows:
// "5 exercises · 18 sets · 214 reps" (+ " · 1,240 kg moved" when weighted).
function summarizeWorkout(sets) {
  const clean = sanitizeWorkoutSets(sets)
  if (!clean) return null
  const exercises = new Set()
  let setCount = 0
  let reps = 0
  let volume = 0
  let weighted = false
  for (const s of clean) {
    exercises.add(s.exercise.toLowerCase())
    setCount++
    reps += s.reps
    if (typeof s.weight === 'number') {
      weighted = true
      volume += s.weight * s.reps
    }
  }
  return {
    exercises: exercises.size,
    sets: setCount,
    reps,
    weighted,
    volume: Math.round(volume * 100) / 100
  }
}

// Format a single set for display: "12" / "12 × 10 kg" (weight optional).
function formatSetEntry(entry, unit) {
  const clean = sanitizeSetEntry(entry)
  if (!clean) return ''
  if (typeof clean.weight === 'number') {
    return `${clean.reps} × ${clean.weight} ${unit || DEFAULT_UNIT}`
  }
  return `${clean.reps}`
}

module.exports = {
  // caps / constants
  MAX_EXERCISES,
  MAX_SETS,
  MAX_NAME_LEN,
  MAX_REPS,
  MAX_WEIGHT,
  DEFAULT_UNIT,
  WORKOUT_TEMPLATES,
  // sanitize / read
  workoutPackOf,
  isWorkoutHabit,
  sanitizeSetEntry,
  sanitizeWorkoutSets,
  hasWorkoutLog,
  // history
  lastWorkoutLog,
  draftWorkoutSession,
  draftToSets,
  summarizeWorkout,
  formatSetEntry
}
