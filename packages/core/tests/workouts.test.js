// workouts.test.js — the strength-training / calisthenics model:
// pack sanitizing, set logging, last-session prefill, summaries.
import { describe, it, expect } from 'vitest'
import {
  WORKOUT_TEMPLATES,
  workoutPackOf,
  isWorkoutHabit,
  sanitizeSetEntry,
  sanitizeWorkoutSets,
  hasWorkoutLog,
  lastWorkoutLog,
  draftWorkoutSession,
  draftToSets,
  summarizeWorkout,
  formatSetEntry,
  MAX_EXERCISES,
  MAX_SETS
} from '../index.js'

describe('workout templates', () => {
  it('ships calisthenics-first packs with exercises and valid frequency keys', () => {
    expect(WORKOUT_TEMPLATES.length).toBeGreaterThanOrEqual(6)
    for (const t of WORKOUT_TEMPLATES) {
      expect(typeof t.key).toBe('string')
      expect(t.label.length).toBeGreaterThan(0)
      expect(Array.isArray(t.exercises)).toBe(true)
      expect(t.exercises.length).toBeGreaterThan(0)
      expect(t.exercises.every(e => typeof e === 'string' && e.length > 0)).toBe(true)
    }
  })

  it('includes at least one weighted pack for adaptable users', () => {
    expect(WORKOUT_TEMPLATES.some(t => t.exercises.includes('Weighted pull-ups'))).toBe(true)
  })
})

describe('workoutPackOf (habit.workout sanitizing)', () => {
  it('returns null for habits without a pack', () => {
    expect(workoutPackOf({})).toBe(null)
    expect(workoutPackOf({ workout: undefined })).toBe(null)
    expect(workoutPackOf({ workout: {} })).toBe(null)
    expect(workoutPackOf({ workout: { exercises: [] } })).toBe(null)
    expect(workoutPackOf(null)).toBe(null)
  })

  it('normalizes names, drops blanks and dupes (case-insensitive)', () => {
    const pack = workoutPackOf({ workout: { exercises: [' Push-ups ', '', 'push-ups', 'Dips', '   '] } })
    expect(pack).toEqual({ exercises: ['Push-ups', 'Dips'] })
  })

  it('accepts a legacy bare array and caps the list', () => {
    expect(workoutPackOf({ workout: ['Pull-ups'] })).toEqual({ exercises: ['Pull-ups'] })
    const many = Array.from({ length: MAX_EXERCISES + 10 }, (_, i) => `Exercise ${i}`)
    expect(workoutPackOf({ workout: { exercises: many } }).exercises.length).toBe(MAX_EXERCISES)
  })

  it('isWorkoutHabit mirrors a usable pack', () => {
    expect(isWorkoutHabit({ workout: { exercises: ['Push-ups'] } })).toBe(true)
    expect(isWorkoutHabit({ workout: { exercises: [] } })).toBe(false)
    expect(isWorkoutHabit({})).toBe(false)
  })
})

describe('set entry sanitizing', () => {
  it('keeps reps and drops weight when absent or zero (bodyweight)', () => {
    expect(sanitizeSetEntry({ exercise: 'Push-ups', reps: 12 })).toEqual({ exercise: 'Push-ups', reps: 12 })
    expect(sanitizeSetEntry({ exercise: 'Push-ups', reps: 12, weight: 0 })).toEqual({ exercise: 'Push-ups', reps: 12 })
    expect(sanitizeSetEntry({ exercise: 'Push-ups', reps: 12, weight: '' })).toEqual({ exercise: 'Push-ups', reps: 12 })
  })

  it('keeps a positive finite weight, rounded to 2 decimals', () => {
    expect(sanitizeSetEntry({ exercise: 'Dips', reps: 8, weight: 20.555 })).toEqual({ exercise: 'Dips', reps: 8, weight: 20.56 })
    expect(sanitizeSetEntry({ exercise: 'Dips', reps: 8, weight: 20 })).toEqual({ exercise: 'Dips', reps: 8, weight: 20 })
  })

  it('rejects junk', () => {
    expect(sanitizeSetEntry(null)).toBe(null)
    expect(sanitizeSetEntry({ reps: 10 })).toBe(null)
    expect(sanitizeSetEntry({ exercise: 'Push-ups', reps: 0 })).toBe(null)
    expect(sanitizeSetEntry({ exercise: 'Push-ups', reps: -3 })).toBe(null)
    expect(sanitizeSetEntry({ exercise: 'Push-ups', reps: 'many' })).toBe(null)
    expect(sanitizeSetEntry({ exercise: '   ', reps: 10 })).toBe(null)
  })
})

describe('sanitizeWorkoutSets / hasWorkoutLog', () => {
  it('drops junk entries and keeps order, capped', () => {
    const sets = sanitizeWorkoutSets([
      { exercise: 'Push-ups', reps: 10 },
      null,
      { exercise: 'Junk', reps: 'x' },
      { exercise: 'Dips', reps: 8, weight: 15 }
    ])
    expect(sets).toEqual([
      { exercise: 'Push-ups', reps: 10 },
      { exercise: 'Dips', reps: 8, weight: 15 }
    ])
  })

  it('caps the log length and returns null for empty/absent logs', () => {
    const many = Array.from({ length: MAX_SETS + 50 }, () => ({ exercise: 'Squats', reps: 5 }))
    expect(sanitizeWorkoutSets(many).length).toBe(MAX_SETS)
    expect(sanitizeWorkoutSets([])).toBe(null)
    expect(sanitizeWorkoutSets(undefined)).toBe(null)
  })

  it('hasWorkoutLog detects a carried log', () => {
    expect(hasWorkoutLog({ sets: [{ exercise: 'Push-ups', reps: 10 }] })).toBe(true)
    expect(hasWorkoutLog({ sets: [] })).toBe(false)
    expect(hasWorkoutLog({})).toBe(false)
  })
})

describe('lastWorkoutLog + draftWorkoutSession prefill', () => {
  const habit = { id: 'h1', workout: { exercises: ['Push-ups', 'Pull-ups', 'Plank'] } }
  const completions = [
    { id: 'a', habitId: 'h1', date: '2026-01-01', sets: [{ exercise: 'Push-ups', reps: 20 }, { exercise: 'Push-ups', reps: 15 }] },
    { id: 'b', habitId: 'h1', date: '2026-01-03', sets: [{ exercise: 'Push-ups', reps: 18, weight: 10 }, { exercise: 'Pull-ups', reps: 6 }] },
    { id: 'c', habitId: 'h1', date: '2026-01-02' }, // no log
    { id: 'd', habitId: 'other', date: '2026-01-09', sets: [{ exercise: 'Push-ups', reps: 99 }] }
  ]

  it('finds the latest completion that carries a log', () => {
    expect(lastWorkoutLog(completions, 'h1').id).toBe('b')
    expect(lastWorkoutLog(completions, 'nope')).toBe(null)
  })

  it('drafts the next session from the pack, pre-filled from the last log', () => {
    const draft = draftWorkoutSession(habit, lastWorkoutLog(completions, 'h1'))
    expect(draft.map(b => b.exercise)).toEqual(['Push-ups', 'Pull-ups', 'Plank'])
    // Push-ups: the LAST log's single set, weight carried
    expect(draft[0].sets).toEqual([{ reps: 18, weight: 10 }])
    // Pull-ups: one set, bodyweight
    expect(draft[1].sets).toEqual([{ reps: 6 }])
    // Plank has no history: one blank set
    expect(draft[2].sets).toEqual([{ reps: '' }])
  })

  it('drafts every pack exercise with a blank set when there is no history', () => {
    const draft = draftWorkoutSession(habit, null)
    expect(draft.every(b => b.sets.length === 1 && b.sets[0].reps === '')).toBe(true)
  })

  it('returns [] for non-workout habits', () => {
    expect(draftWorkoutSession({ id: 'x' }, null)).toEqual([])
  })

  it('draftToSets flattens only filled sets (blank reps dropped)', () => {
    const draft = [
      { exercise: 'Push-ups', sets: [{ reps: 12 }, { reps: 10, weight: 20 }, { reps: '' }] },
      { exercise: 'Plank', sets: [{ reps: '' }] } // untouched exercise
    ]
    expect(draftToSets(draft)).toEqual([
      { exercise: 'Push-ups', reps: 12 },
      { exercise: 'Push-ups', reps: 10, weight: 20 }
    ])
    expect(draftToSets([{ exercise: 'Plank', sets: [{ reps: '' }] }])).toBe(null)
    expect(draftToSets(null)).toBe(null)
  })
})

describe('summarizeWorkout + formatSetEntry', () => {
  it('summarizes exercises, sets, reps and weighted volume', () => {
    const s = summarizeWorkout([
      { exercise: 'Push-ups', reps: 12 },
      { exercise: 'Push-ups', reps: 10 },
      { exercise: 'Dips', reps: 8, weight: 20 }
    ])
    expect(s).toEqual({ exercises: 2, sets: 3, reps: 30, weighted: true, volume: 160 })
  })

  it('marks pure bodyweight sessions', () => {
    const s = summarizeWorkout([{ exercise: 'Squats', reps: 30 }])
    expect(s.weighted).toBe(false)
    expect(s.volume).toBe(0)
  })

  it('returns null for junk', () => {
    expect(summarizeWorkout([])).toBe(null)
    expect(summarizeWorkout('nope')).toBe(null)
  })

  it('formats sets with and without weight', () => {
    expect(formatSetEntry({ exercise: 'Push-ups', reps: 12 }, 'kg')).toBe('12')
    expect(formatSetEntry({ exercise: 'Dips', reps: 8, weight: 20 }, 'kg')).toBe('8 × 20 kg')
    expect(formatSetEntry({ exercise: 'Dips', reps: 8, weight: 20 }, 'lb')).toBe('8 × 20 lb')
    expect(formatSetEntry({ exercise: 'Dips', reps: 8 }, undefined)).toBe('8')
  })
})
