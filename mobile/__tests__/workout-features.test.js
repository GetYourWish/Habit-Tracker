// workout-features.test.js — the v1.2.0 strength/calisthenics model on the
// Android side:
//   1. actions.logWorkoutCompletion — add-or-edit semantics (a second save
//      EDITS today's log, never stacks a duplicate check-in), slot routing,
//      junk-set sanitizing, and the plain-toggle undo still works
//   2. HabitSheet — the workout pack editor saves habit.workout, and a
//      nudge-enabled habit persists habit.nudge (delay + message)
//   3. WorkoutSheet — opens with the pack + last session pre-filled, saves
//      sets onto a completion through the store
//   4. TodayScreen — a workout habit renders the "Log workout" button; a
//      plain habit does not; check-ins tick the haptics module

import React from 'react'
import TestRenderer, { act } from 'react-test-renderer'
import { createHabit, updateHabit, logWorkoutCompletion, toggleHabitCompletion } from '../src/actions.js'
import { WorkoutSheet } from '../src/components/WorkoutSheet.js'
import { HabitSheet } from '../src/components/HabitSheet.js'
import { TodayScreen } from '../src/components/TodayScreen.js'
import { buildTheme } from '../src/theme.js'
import { checkInTick, workoutSavedTick } from '../src/haptics.js'

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 24, bottom: 24, left: 0, right: 0 })
}))

jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(async () => ({ id: 'habit-reminders' })),
  getPermissionsAsync: jest.fn(async () => ({ granted: true, status: 'granted' })),
  requestPermissionsAsync: jest.fn(async () => ({ granted: true, status: 'granted' })),
  getAllScheduledNotificationsAsync: jest.fn(async () => []),
  cancelScheduledNotificationAsync: jest.fn(async () => {}),
  scheduleNotificationAsync: jest.fn(async () => 'mock-id'),
  AndroidImportance: { DEFAULT: 3, HIGH: 4 },
  SchedulableTriggerInputTypes: { DATE: 'date', TIME_INTERVAL: 'timeInterval' }
}))

jest.mock('../src/hooks/useToday.js', () => ({
  useToday: () => '2026-11-15'
}))

jest.mock('../src/haptics.js', () => ({
  checkInTick: jest.fn(),
  workoutSavedTick: jest.fn()
}))

const theme = buildTheme('dark', 'dark')
const TODAY = '2026-11-15'
const NOW = '2026-11-15T17:30:00.000Z'

function baseData(overrides = {}) {
  return {
    schemaVersion: 1,
    meta: { createdAt: '2026-09-01T10:00:00.000Z', updatedAt: '2026-09-01T10:00:00.000Z' },
    settings: { theme: 'system', weekStartsOn: 1 },
    frequencies: [
      { id: 'f-daily', key: 'daily', label: 'Every day', kind: 'daily', timesPerPeriod: 1, icon: '☀️', color: '#34d399' }
    ],
    categories: [],
    habits: [],
    completions: [],
    board: [],
    logs: [],
    ...overrides
  }
}

const workoutHabit = {
  id: 'h-wo',
  title: 'Pull workout',
  icon: '💪',
  color: '#f472b6',
  frequencyId: 'f-daily',
  archived: false,
  workout: { exercises: ['Pull-ups', 'Chin-ups'] }
}

const plainHabit = {
  id: 'h-plain',
  title: 'Read 20 minutes',
  icon: '📖',
  color: '#a78bfa',
  frequencyId: 'f-daily',
  archived: false
}

function makeStore() {
  const calls = []
  return { calls, mutate: async buildNext => { calls.push(buildNext) } }
}

function textOf(tree) {
  const out = []
  const visit = n => {
    if (Array.isArray(n)) {
      n.forEach(visit)
      return
    }
    if (n && typeof n === 'object') {
      if (n.type === 'Text' && Array.isArray(n.children)) {
        n.children.forEach(c => {
          if (typeof c === 'string') out.push(c)
        })
      }
      if (n.children) visit(n.children)
    }
  }
  visit(tree.toJSON())
  return out
}

function labelsOf(tree) {
  const out = []
  const visit = n => {
    if (Array.isArray(n)) {
      n.forEach(visit)
      return
    }
    if (n && typeof n === 'object') {
      const label = n.props && n.props.accessibilityLabel
      if (typeof label === 'string') out.push(label)
      if (n.children) visit(n.children)
    }
  }
  visit(tree.toJSON())
  return out
}

// ---------------------------------------------------------------------------
// 1. actions — the pure data transforms
// ---------------------------------------------------------------------------
describe('logWorkoutCompletion (actions)', () => {
  test('adds a slotless completion carrying sanitized sets', () => {
    const data = baseData({ habits: [workoutHabit] })
    const next = logWorkoutCompletion(data, {
      habitId: 'h-wo',
      date: TODAY,
      slot: null,
      sets: [
        { exercise: 'Pull-ups', reps: 8 },
        { exercise: 'Pull-ups', reps: 7, weight: 10 },
        { exercise: 'Junk', reps: 'nope' }, // dropped
        { exercise: 'Chin-ups', reps: 6, weight: 0 } // weight 0 = bodyweight → dropped key
      ]
    }, NOW)

    expect(next.completions).toHaveLength(1)
    const c = next.completions[0]
    expect(c.habitId).toBe('h-wo')
    expect(c.date).toBe(TODAY)
    expect(c.slot).toBeUndefined()
    expect(c.sets).toEqual([
      { exercise: 'Pull-ups', reps: 8 },
      { exercise: 'Pull-ups', reps: 7, weight: 10 },
      { exercise: 'Chin-ups', reps: 6 }
    ])
    expect(next.meta.updatedAt).toBe(NOW)
  })

  test('saving again EDITS today’s log instead of stacking a check-in', () => {
    let data = baseData({ habits: [workoutHabit] })
    data = logWorkoutCompletion(data, { habitId: 'h-wo', date: TODAY, slot: null, sets: [{ exercise: 'Pull-ups', reps: 8 }] }, NOW)
    const firstId = data.completions[0].id
    const next = logWorkoutCompletion(data, { habitId: 'h-wo', date: TODAY, slot: null, sets: [{ exercise: 'Pull-ups', reps: 10 }] }, NOW)

    expect(next.completions).toHaveLength(1)
    expect(next.completions[0].id).toBe(firstId)
    expect(next.completions[0].sets).toEqual([{ exercise: 'Pull-ups', reps: 10 }])
  })

  test('routes onto the slot completion when the occurrence is slotted', () => {
    let data = baseData({
      habits: [{ ...workoutHabit, timesPerDay: 2, timesOfDay: ['morning', 'evening'] }],
      completions: [{ id: 'c-am', habitId: 'h-wo', date: TODAY, slot: 'morning', note: '', createdAt: NOW }]
    })
    const next = logWorkoutCompletion(data, { habitId: 'h-wo', date: TODAY, slot: 'evening', sets: [{ exercise: 'Pull-ups', reps: 5 }] }, NOW)
    expect(next.completions).toHaveLength(2)
    expect(next.completions.find(c => c.slot === 'evening').sets).toEqual([{ exercise: 'Pull-ups', reps: 5 }])
    expect(next.completions.find(c => c.slot === 'morning').sets).toBeUndefined()
  })

  test('an empty session clears the log but keeps the check-in', () => {
    let data = baseData({ habits: [workoutHabit] })
    data = logWorkoutCompletion(data, { habitId: 'h-wo', date: TODAY, slot: null, sets: [{ exercise: 'Pull-ups', reps: 8 }] }, NOW)
    const next = logWorkoutCompletion(data, { habitId: 'h-wo', date: TODAY, slot: null, sets: [] }, NOW)
    expect(next.completions).toHaveLength(1)
    expect(next.completions[0].sets).toBeUndefined()
  })

  test('the plain toggle still unchecks a logged workout (undo path)', () => {
    let data = baseData({ habits: [workoutHabit] })
    data = logWorkoutCompletion(data, { habitId: 'h-wo', date: TODAY, slot: null, sets: [{ exercise: 'Pull-ups', reps: 8 }] }, NOW)
    const next = toggleHabitCompletion(data, { habitId: 'h-wo', date: TODAY, slot: null, count: 1 }, NOW)
    expect(next.completions).toHaveLength(0)
  })
})

describe('createHabit / updateHabit workout + nudge fields', () => {
  test('createHabit persists a pack and a nudge with message', () => {
    const data = baseData()
    const next = createHabit(data, {
      title: 'Push workout',
      icon: '🤸',
      color: '#34d399',
      frequencyId: 'f-daily',
      workout: { exercises: [' Push-ups ', 'Push-ups', 'Dips'] },
      nudge: { enabled: true, delayMinutes: 45, message: 'Every rep counts.' }
    }, NOW)
    const h = next.habits[0]
    expect(h.workout).toEqual({ exercises: ['Push-ups', 'Dips'] })
    expect(h.nudge).toEqual({ enabled: true, delayMinutes: 45, message: 'Every rep counts.' })
  })

  test('updateHabit clears the pack and the nudge on null', () => {
    const data = baseData({
      habits: [{
        ...workoutHabit,
        nudge: { enabled: true, delayMinutes: 30, message: 'Go.' }
      }]
    })
    const next = updateHabit(data, 'h-wo', { workout: null, nudge: null }, NOW)
    expect(next.habits[0].workout).toBeUndefined()
    expect(next.habits[0].nudge).toBeUndefined()
  })

  test('updateHabit sanitizes a replaced pack', () => {
    const data = baseData({ habits: [workoutHabit] })
    const next = updateHabit(data, 'h-wo', { workout: { exercises: [' Muscle-ups ', '', 'muscle-ups'] } }, NOW)
    expect(next.habits[0].workout).toEqual({ exercises: ['Muscle-ups'] })
  })
})

// ---------------------------------------------------------------------------
// 2. HabitSheet — pack editor + nudge section persist
// ---------------------------------------------------------------------------
describe('HabitSheet (workout + nudge sections)', () => {
  test('saving a workout habit with the toggle on persists the pack; the sheet exposes template + nudge UI', async () => {
    const store = makeStore()
    let tree
    await act(async () => {
      tree = TestRenderer.create(
        <HabitSheet
          theme={theme}
          visible
          data={baseData()}
          store={store}
          habit={null}
          onClose={() => {}}
        />
      )
      await Promise.resolve()
    })

    const labels = labelsOf(tree)
    // create mode shows the template strip, the workout section, the nudge section
    expect(labels.some(l => l.startsWith('Template '))).toBe(true)
    expect(labels).toContain('Track exercises and sets')
    expect(labels).toContain('Nudge me if it\'s still unchecked')

    // the sheet title defaults the name; type a name, flip the workout
    // toggle on, add an exercise, save
    const workoutToggle = findAllByLabel(tree, 'Track exercises and sets')[0]
    await act(async () => {
      workoutToggle.props.onValueChange(true)
      await Promise.resolve()
    })
    const nameInput = findInputByPlaceholder(tree, 'e.g. Brush teeth')
    await act(async () => {
      nameInput.props.onChangeText('Push day')
      await Promise.resolve()
    })
    const addBtn = findAllByLabel(tree, 'Add exercise to pack')[0]
    await act(async () => {
      addBtn.props.onPress()
      await Promise.resolve()
    })
    const packInput = findAllByLabel(tree, 'Pack exercise 1')[0]
    await act(async () => {
      packInput.props.onChangeText('Push-ups')
      await Promise.resolve()
    })
    const save = findAllByTextButton(tree, 'Create habit')[0]
    await act(async () => {
      save.props.onPress()
      await Promise.resolve()
    })

    expect(store.calls).toHaveLength(1)
    const built = store.calls[0](baseData(), NOW)
    const h = built.habits[0]
    expect(h.title).toBe('Push day')
    expect(h.workout).toEqual({ exercises: ['Push-ups'] })
    expect(h.nudge).toBeUndefined() // never enabled → no key
  })
})

// ---------------------------------------------------------------------------
// 3. WorkoutSheet — prefill + save flow
// ---------------------------------------------------------------------------
describe('WorkoutSheet (the set logger)', () => {
  const lastLogData = baseData({
    habits: [workoutHabit],
    completions: [
      {
        id: 'c-prev',
        habitId: 'h-wo',
        date: '2026-11-13',
        note: '',
        createdAt: '2026-11-13T18:00:00.000Z',
        sets: [
          { exercise: 'Pull-ups', reps: 8, weight: 10 },
          { exercise: 'Chin-ups', reps: 6 }
        ]
      }
    ]
  })

  test('prefills from the pack + last session and saves through the store', async () => {
    const store = makeStore()
    const data = lastLogData
    let tree
    await act(async () => {
      tree = TestRenderer.create(
        <WorkoutSheet
          theme={theme}
          visible
          habit={workoutHabit}
          today={TODAY}
          data={data}
          store={store}
          occ={{ kind: 'multi', slotKey: null }}
          onClose={() => {}}
        />
      )
      await Promise.resolve()
    })

    const labels = labelsOf(tree)
    expect(labels).toContain('Pull-ups set 1 reps')
    expect(labels).toContain('Chin-ups set 1 reps')
    expect(labels).toContain('Pull-ups set 1 weight in kg')

    // one more set on Pull-ups, then save
    const addSet = findAllByLabel(tree, 'Add set to Pull-ups')[0]
    await act(async () => {
      addSet.props.onPress()
      await Promise.resolve()
    })
    const save = findAllByTextButton(tree, 'Done')[0]
    await act(async () => {
      save.props.onPress()
      await Promise.resolve()
    })

    expect(store.calls).toHaveLength(1)
    const built = store.calls[0](data, NOW)
    expect(built.completions.find(c => c.date === TODAY).sets).toEqual([
      { exercise: 'Pull-ups', reps: 8, weight: 10 },
      { exercise: 'Pull-ups', reps: 8, weight: 10 }, // the added set copies the last one
      { exercise: 'Chin-ups', reps: 6 }
    ])
    expect(workoutSavedTick).toHaveBeenCalled()
  })

  test('edits today’s existing log instead of stacking a check-in', async () => {
    const store = makeStore()
    const data = baseData({
      habits: [workoutHabit],
      completions: [{
        id: 'c-today',
        habitId: 'h-wo',
        date: TODAY,
        note: '',
        createdAt: NOW,
        sets: [{ exercise: 'Pull-ups', reps: 5 }]
      }]
    })
    let tree
    await act(async () => {
      tree = TestRenderer.create(
        <WorkoutSheet
          theme={theme}
          visible
          habit={workoutHabit}
          today={TODAY}
          data={data}
          store={store}
          occ={{ kind: 'multi', slotKey: null }}
          onClose={() => {}}
        />
      )
      await Promise.resolve()
    })
    // seeded from today's log
    expect(labelsOf(tree)).toContain('Pull-ups set 1 reps')
    const save = findAllByTextButton(tree, 'Done')[0]
    await act(async () => {
      save.props.onPress()
      await Promise.resolve()
    })
    const built = store.calls[0](data, NOW)
    expect(built.completions).toHaveLength(1)
    expect(built.completions[0].id).toBe('c-today')
  })

  test('refuses to save an empty session with a visible error', async () => {
    const store = makeStore()
    const data = baseData({ habits: [plainHabit] }) // no pack, no history → blanks
    let tree
    await act(async () => {
      tree = TestRenderer.create(
        <WorkoutSheet
          theme={theme}
          visible
          habit={workoutHabit}
          today={TODAY}
          data={data}
          store={store}
          occ={{ kind: 'multi', slotKey: null }}
          onClose={() => {}}
        />
      )
      await Promise.resolve()
    })
    const save = findAllByTextButton(tree, 'Done')[0]
    await act(async () => {
      save.props.onPress()
      await Promise.resolve()
    })
    expect(store.calls).toHaveLength(0)
    expect(textOf(tree).join(' ')).toContain('Add at least one set')
  })
})

// ---------------------------------------------------------------------------
// 4. TodayScreen — the Log workout button + haptics
// ---------------------------------------------------------------------------
describe('TodayScreen (workout row)', () => {
  function mount(data) {
    const store = makeStore()
    let tree
    TestRenderer.act(() => {
      tree = TestRenderer.create(
        <TodayScreen
          theme={theme}
          state={{ status: 'ready', data, conflicts: [] }}
          store={store}
          refreshing={false}
          onRefresh={() => {}}
          onAddHabit={() => {}}
          onEditHabit={() => {}}
        />
      )
    })
    return { tree, store }
  }

  test('a workout habit shows the Log workout button; a plain habit does not', () => {
    const { tree } = mount(baseData({ habits: [workoutHabit, plainHabit], board: [] }))
    const labels = labelsOf(tree)
    expect(labels).toContain('Log workout for Pull workout')
    expect(labels).not.toContain('Log workout for Read 20 minutes')
  })

  test('opening the logger from the row mounts the WorkoutSheet', async () => {
    const { tree } = mount(baseData({ habits: [workoutHabit], board: [] }))
    const btn = findAllByLabel(tree, 'Log workout for Pull workout')[0]
    await act(async () => {
      btn.props.onPress()
      await Promise.resolve()
    })
    expect(labelsOf(tree)).toContain('Pull-ups set 1 reps')
  })

  test('a plain check-in fires the haptic tick', async () => {
    const { tree, store } = mount(baseData({ habits: [plainHabit], board: [] }))
    const check = findAllByLabel(tree, 'Check Read 20 minutes')[0]
    await act(async () => {
      check.props.onPress()
      await Promise.resolve()
    })
    expect(checkInTick).toHaveBeenCalled()
    expect(store.calls).toHaveLength(1)
  })
})

// ---------------------------------------------------------------------------
// test helpers — root.findAll (test instances keep function props; toJSON
// strips them — same discipline as today-features.test.js)
// ---------------------------------------------------------------------------
function findAllByLabel(tree, label) {
  return tree.root.findAll(n => n.props && n.props.accessibilityLabel === label)
}

function collectText(inst) {
  if (typeof inst === 'string') return inst
  if (!inst || typeof inst !== 'object' || !Array.isArray(inst.children)) return ''
  return inst.children.map(collectText).join(' ')
}

// TextButton carries no accessibilityLabel — match on its exact text + a
// working onPress.
function findAllByTextButton(tree, label) {
  return tree.root.findAll(n =>
    n.props &&
    typeof n.props.onPress === 'function' &&
    collectText(n).trim() === label
  )
}

function findInputByPlaceholder(tree, placeholder) {
  return tree.root.findAll(n => n.props && n.props.placeholder === placeholder)[0] || null
}
