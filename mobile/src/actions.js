// actions.js — the pure mutation transforms the Android app applies to
// habit.json data. Every function mirrors the EXACT desktop behavior
// (desktop/src/components/HabitEditor.jsx / TodayView.jsx / HabitsView.jsx)
// and goes through @habit-tracker/core, so both apps write byte-identical
// structures from the same base. Inputs are never mutated.
//
// Every function takes an explicit `now` ISO timestamp (the mutation's
// wall-clock moment) — no hidden Date.now(), fully testable.
//
// v1.1.0: the task-era mutations are gone with the task-era UI. These are
// the habit-model transforms only (updateSettings survives — theme and
// weekStartsOn live in data.settings).

import {
  generateId,
  effectiveTimesPerDay,
  resolveTimesOfDay,
  sanitizeWorkoutSets,
  workoutPackOf
} from '@habit-tracker/core'

function withMeta(data, now) {
  return { ...data, meta: { ...(data.meta || {}), updatedAt: now } }
}

// --- Habits ---------------------------------------------------------------

// desktop HabitEditor.handleSave (create path): new habit + board APPEND.
// `fields` is the editor's payload — title, icon, color, categoryId,
// frequencyId, and optionally timesPerDay / timesOfDay (per-occurrence
// best-time-of-day picks) and reminder (the per-habit notification
// preference: { enabled, time } — Android-only UI, but the field rides in
// the shared habit.json and the desktop editor preserves it untouched).
export function createHabit(data, fields, now) {
  const newHabit = {
    id: generateId(),
    title: fields.title,
    icon: fields.icon || '⭐',
    color: fields.color || '#34d399',
    categoryId: fields.categoryId || null,
    frequencyId: fields.frequencyId,
    archived: false,
    order: (data.habits || []).length,
    createdAt: now
  }
  if (Number.isFinite(Number(fields.timesPerDay)) && Number(fields.timesPerDay) >= 1) {
    newHabit.timesPerDay = Math.min(12, Math.floor(Number(fields.timesPerDay)))
  }
  if (Array.isArray(fields.timesOfDay) && fields.timesOfDay.length) {
    newHabit.timesOfDay = fields.timesOfDay.slice()
  }
  if (fields.reminder && typeof fields.reminder === 'object') {
    newHabit.reminder = { ...fields.reminder }
  }
  // v1.2.0 motivational nudge preference (per-habit AFTER-the-due-time
  // message; planning rules live in core/reminderplan.js). Kept even when
  // OFF so toggling back on later retains the chosen delay + message.
  if (fields.nudge && typeof fields.nudge === 'object') {
    newHabit.nudge = { ...fields.nudge }
  }
  // v1.2.0 workout pack (the calisthenics/strength exercise list this habit
  // is supposed to include — the "pack habit" the user asked for).
  const pack = workoutPackOf({ workout: fields.workout })
  if (pack) {
    newHabit.workout = pack
  }
  return withMeta(
    {
      ...data,
      habits: [...(data.habits || []), newHabit],
      board: [...(data.board || []), { type: 'habit', habitId: newHabit.id }]
    },
    now
  )
}

// desktop HabitEditor.handleSave (edit path): the editor's fields merged
// over the existing habit. timesPerDay/timesOfDay/workout are REPLACED when
// present in the patch, dropped when null (back to the frequency default /
// a plain non-workout habit). reminder/nudge ride as whole objects.
export function updateHabit(data, habitId, fields, now) {
  return withMeta(
    {
      ...data,
      habits: (data.habits || []).map(h => {
        if (h.id !== habitId) return h
        const next = { ...h, ...fields }
        if ('timesPerDay' in fields) {
          if (fields.timesPerDay == null) delete next.timesPerDay
          else next.timesPerDay = Math.min(12, Math.max(1, Math.floor(Number(fields.timesPerDay) || 1)))
        }
        if ('timesOfDay' in fields) {
          if (fields.timesOfDay == null) delete next.timesOfDay
          else next.timesOfDay = fields.timesOfDay.slice()
        }
        // v1.2.0: workout pack — null (or an empty list) CLEARS it; a
        // valid list sanitizes through core (dedupe, trim, cap).
        if ('workout' in fields) {
          const pack = workoutPackOf({ workout: fields.workout })
          if (pack) next.workout = pack
          else delete next.workout
        }
        if ('nudge' in fields) {
          if (fields.nudge && typeof fields.nudge === 'object') next.nudge = { ...fields.nudge }
          else delete next.nudge
        }
        return next
      })
    },
    now
  )
}

// desktop HabitsView archive toggle
export function setHabitArchived(data, habitId, archived, now) {
  return withMeta(
    {
      ...data,
      habits: (data.habits || []).map(h => (h.id === habitId ? { ...h, archived } : h))
    },
    now
  )
}

// desktop App.jsx onDelete: drop the habit + its board rows + its history
export function deleteHabit(data, habitId, now) {
  return withMeta(
    {
      ...data,
      habits: (data.habits || []).filter(h => h.id !== habitId),
      board: (data.board || []).filter(
        item => !(item && item.type === 'habit' && item.habitId === habitId)
      ),
      completions: (data.completions || []).filter(c => c.habitId !== habitId)
    },
    now
  )
}

// --- Check-ins (desktop TodayView.toggleOccurrence, exact parity) ----------

// One tap on an occurrence row:
//  - `slot` set (a time-of-day occurrence): a matching completion toggles
//    (undo removes the latest; done adds one with that slot)
//  - `slot` null (an Anytime occurrence): taps fill one slotless completion
//    at a time up to `count`, then start removing the latest again
//  - a huge `count` (bonus check-in for a not-scheduled habit) always ADDS
export function toggleHabitCompletion(data, { habitId, date, slot, count = 1 }, now) {
  const existing = (data.completions || []).filter(c => c.habitId === habitId && c.date === date)
  const completions = [...(data.completions || [])]

  if (slot) {
    const matching = existing.filter(c => c.slot === slot)
    if (matching.length) {
      const target = matching[matching.length - 1]
      const idx = completions.findIndex(c => c.id === target.id)
      if (idx >= 0) completions.splice(idx, 1)
    } else {
      completions.push({
        id: generateId(),
        habitId,
        date,
        slot,
        note: '',
        createdAt: now
      })
    }
  } else {
    const slotless = existing.filter(c => !c.slot)
    if (slotless.length < (count || 1)) {
      completions.push({
        id: generateId(),
        habitId,
        date,
        note: '',
        createdAt: now
      })
    } else if (slotless.length) {
      const target = slotless[slotless.length - 1]
      const idx = completions.findIndex(c => c.id === target.id)
      if (idx >= 0) completions.splice(idx, 1)
    }
  }
  return withMeta({ ...data, completions }, now)
}

// --- Workout logs (v1.2.0 strength/calisthenics model) ----------------------
//
// Record (or edit) one workout session on a habit: a completion carrying
// `sets` — [{ exercise, reps, weight? }] with weight OPTIONAL (bodyweight
// sets simply omit it; see core/src/workouts.js). Mirrors the toggle
// semantics of toggleHabitCompletion:
//  - `slot` set: the matching completion for that slot gets the log, or a
//    new one is created with it
//  - `slot` null: the LATEST slotless completion of the day gets the log,
//    or a new one is created
// So opening the logger on an already-checked habit EDITS today's log
// instead of stacking a duplicate check-in.
export function logWorkoutCompletion(data, { habitId, date, slot, sets }, now) {
  const cleanSets = sanitizeWorkoutSets(sets)
  const completions = [...(data.completions || [])]
  const existing = completions.filter(c => c.habitId === habitId && c.date === date)
  const target = slot
    ? existing.filter(c => c.slot === slot).pop()
    : existing.filter(c => !c.slot).pop()

  if (target) {
    const idx = completions.findIndex(c => c.id === target.id)
    const next = { ...target }
    if (cleanSets) next.sets = cleanSets
    else delete next.sets
    completions[idx] = next
  } else {
    const completion = {
      id: generateId(),
      habitId,
      date,
      note: '',
      createdAt: now
    }
    if (slot) completion.slot = slot
    if (cleanSets) completion.sets = cleanSets
    completions.push(completion)
  }
  return withMeta({ ...data, completions }, now)
}

// --- Groups (categories) ----------------------------------------------------

// desktop HabitsView group manager create
export function createCategory(data, { name, color }, now) {
  const newCategory = {
    id: generateId(),
    name,
    color: color || '#34d399',
    order: (data.categories || []).length,
    archived: false
  }
  return withMeta({ ...data, categories: [...(data.categories || []), newCategory] }, now)
}

// desktop HabitsView.saveGroup (edit mode) — renames AND applies the picked
// color. The dialog has always offered a color picker when renaming; until
// now the picked color was silently dropped here (apps diverged: desktop
// saved it, mobile ignored it). `color` stays optional so existing callers
// and tests are unaffected.
export function renameCategory(data, categoryId, name, now, color) {
  return withMeta(
    {
      ...data,
      categories: (data.categories || []).map(c =>
        c.id === categoryId
          ? (color ? { ...c, name, color } : { ...c, name })
          : c
      )
    },
    now
  )
}

export function setCategoryArchived(data, categoryId, archived, now) {
  return withMeta(
    {
      ...data,
      categories: (data.categories || []).map(c =>
        c.id === categoryId ? { ...c, archived } : c
      )
    },
    now
  )
}

// --- Settings ---------------------------------------------------------------

// desktop Settings.handleSettingChange — merge one key into data.settings
export function updateSettings(data, patch, now) {
  return withMeta(
    { ...data, settings: { ...(data.settings || {}), ...patch } },
    now
  )
}

// --- helpers shared by the screens (kept pure & testable) -------------------

// The frequency a habit effectively runs on: the file's entry, or the daily
// fallback for broken/legacy references (desktop TodayView parity).
export function frequencyFor(data, habit) {
  const list = Array.isArray(data && data.frequencies) ? data.frequencies : []
  const direct = list.find(f => f && f.id === habit.frequencyId)
  if (direct) return direct
  const daily = list.find(f => f && f.key === 'daily')
  if (daily) return daily
  return null
}

export { effectiveTimesPerDay, resolveTimesOfDay }
