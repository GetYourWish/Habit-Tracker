// v1.4.0-features.test.js — the 2026-12-08 feature round (both platforms):
//   1. POSTPONEMENT: a habit postponed for today is not due (no streak
//      hit, no reminders), shows in the "Postponed" bucket, and can be
//      undone — writes go through the shared actions so desktop and
//      Android persist identical data (habit.postponedOn).
//   2. READING HABITS: habit.reading = { bookTitle, dailyPages } makes the
//      📖 button appear; saving the ReadingSheet writes a completion
//      carrying reading = { pages, book } (logReadingCompletion — desktop
//      saveReadingLog parity).
//   3. WEEKDAY PIN: habit.weekdays restricts a daily habit to the picked
//      days (evaluateHabitStatus honors it on both apps by construction —
//      it lives in core).
//   4. DAY-END TIME: core.effectiveToday keeps 00:45 check-ins on
//      yesterday's day when the day ends at 02:00 (default).
//   5. COMPLETION FEEDBACK: the chime module is failure-tolerant (no
//      expo-audio in the test env) and the Today toggle still writes.
//   6. DESCRIPTION: habit.description renders on the Today rows.
//   7. NOTIFICATION TAP: reminders carry habitId in their payload (locked
//      in notifications-reminders.test.js) — here the actions write the
//      identical postponedOn structure desktop writes.

import React from 'react'
import TestRenderer, { act } from 'react-test-renderer'
import { TodayScreen } from '../src/components/TodayScreen.js'
import { buildTheme } from '../src/theme.js'
import {
  postponeHabit,
  unpostponeHabit,
  logReadingCompletion,
  createHabit,
  updateHabit
} from '../src/actions.js'
import {
  evaluateHabitStatus,
  indexCompletions,
  isPostponedOn,
  effectiveToday,
  resolveDayEndTime,
  describeFrequency,
  isReadingHabit,
  lastReadingLog,
  summarizeReading
} from '@habit-tracker/core'
import { playCompletionChime, POP_SPRING } from '../src/celebrate.js'

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 24, bottom: 24, left: 0, right: 0 })
}))

// FIXED calendar date (a Sunday) so weekday-dependent rows are deterministic.
const FIXED_TODAY = '2026-11-15'
jest.mock('../src/hooks/useToday.js', () => ({
  useToday: () => '2026-11-15'
}))

const theme = buildTheme('dark', 'dark')
const FREQ_DAILY = 'f-daily'
const FREQ_THRICE = 'f-thrice'

function makeData(overrides = {}) {
  return {
    schemaVersion: 1,
    meta: { createdAt: '2026-09-01T10:00:00.000Z', updatedAt: '2026-09-01T10:00:00.000Z' },
    settings: { theme: 'system', weekStartsOn: 1 },
    frequencies: [
      { id: FREQ_DAILY, key: 'daily', label: 'Every day', kind: 'daily', timesPerPeriod: 1, color: '#34d399', icon: '☀️' },
      { id: FREQ_THRICE, key: 'thrice-weekly', label: 'Three times a week', kind: 'weekly', timesPerPeriod: 3, color: '#fb7185', icon: '🎯' }
    ],
    categories: [],
    habits: [],
    completions: [],
    board: [],
    logs: [],
    ...overrides
  }
}

function makeStore(apply) {
  const calls = []
  return {
    calls,
    mutate: async buildNext => {
      calls.push(buildNext)
      if (apply) apply(buildNext)
    }
  }
}

function textOf(tree) {
  const out = []
  const visit = n => {
    if (Array.isArray(n)) { n.forEach(visit); return }
    if (n && typeof n === 'object') {
      if (n.type === 'Text' && Array.isArray(n.children)) {
        n.children.forEach(c => { if (typeof c === 'string') out.push(c) })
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
    if (Array.isArray(n)) { n.forEach(visit); return }
    if (n && typeof n === 'object') {
      const label = n.props && n.props.accessibilityLabel
      if (typeof label === 'string') out.push(label)
      if (n.children) visit(n.children)
    }
  }
  visit(tree.toJSON())
  return out
}

function renderToday(data, store) {
  let tree
  TestRenderer.act(() => {
    tree = TestRenderer.create(
      <TodayScreen
        theme={theme}
        state={{ data }}
        store={store || makeStore()}
        refreshing={false}
        onRefresh={() => {}}
        onAddHabit={() => {}}
        onEditHabit={() => {}}
      />
    )
  })
  return tree
}

describe('v1.4.0 — postponement (request 2026-12-08)', () => {
  const habit = { id: 'h1', title: 'Stretch', frequencyId: FREQ_DAILY, archived: false }

  it('postponeHabit writes the shared habit.postponedOn structure', () => {
    const next = postponeHabit(makeData({ habits: [habit] }), 'h1', FIXED_TODAY, '2026-11-15T10:00:00.000Z')
    const saved = next.habits.find(h => h.id === 'h1')
    expect(saved.postponedOn).toEqual([FIXED_TODAY])
    expect(isPostponedOn(saved, FIXED_TODAY)).toBe(true)
  })

  it('unpostponeHabit removes the day (and drops the key when empty)', () => {
    const postponed = { ...habit, postponedOn: [FIXED_TODAY] }
    const next = unpostponeHabit(makeData({ habits: [postponed] }), 'h1', FIXED_TODAY, '2026-11-15T10:00:00.000Z')
    expect('postponedOn' in next.habits[0]).toBe(false)
  })

  it('a postponed habit is not scheduled today and never breaks the streak', () => {
    const byHabit = indexCompletions([
      { id: 'c1', habitId: 'h1', date: '2026-11-13' },
      { id: 'c2', habitId: 'h1', date: '2026-11-14' }
    ])
    const st = evaluateHabitStatus({ ...habit, postponedOn: [FIXED_TODAY] }, { kind: 'daily', timesPerPeriod: 1 }, byHabit, FIXED_TODAY)
    expect(st.scheduled).toBe(false)
    expect(st.postponed).toBe(true)
  })

  it('the Today screen shows the Postponed bucket with an undo button', () => {
    const data = makeData({ habits: [{ ...habit, postponedOn: [FIXED_TODAY] }] })
    const tree = renderToday(data)
    const texts = textOf(tree)
    expect(texts.some(t => /Postponed to the next day/.test(t))).toBe(true)
    expect(labelsOf(tree).some(l => /Undo postponing Stretch/.test(l))).toBe(true)
  })

  it('the postpone button on a due row writes through postponeHabit', async () => {
    const data = makeData({ habits: [habit] })
    const store = makeStore()
    const tree = renderToday(data, store)
    const btn = labelsOf(tree).find(l => /Postpone Stretch/.test(l))
    expect(btn).toBeTruthy()
    // find the Pressable carrying that label and press it
    const press = findPressableByLabel(tree, 'Postpone Stretch to the next day')
    await act(async () => {
      press.props.onPress()
    })
    expect(store.calls.length).toBe(1)
    const next = store.calls[0](data, '2026-11-15T10:00:00.000Z')
    expect(next.habits[0].postponedOn).toEqual([FIXED_TODAY])
  })
})

function findPressableByLabel(tree, label) {
  let found = null
  const visit = n => {
    if (Array.isArray(n)) { n.forEach(visit); return }
    if (n && typeof n === 'object') {
      if (n.props && n.props.accessibilityLabel === label && typeof n.props.onPress === 'function') {
        found = n
      }
      if (n.children) visit(n.children)
    }
  }
  visit(tree.root)
  return found
}

describe('v1.4.0 — reading habits (book title + pages slider)', () => {
  const habit = {
    id: 'h-read',
    title: 'Read',
    frequencyId: FREQ_DAILY,
    archived: false,
    reading: { bookTitle: 'Deep Work', dailyPages: 25 }
  }

  it('isReadingHabit detects the config; summaries group by book', () => {
    expect(isReadingHabit(habit)).toBe(true)
    expect(isReadingHabit({ id: 'x' })).toBe(false)
    const s = summarizeReading([
      { habitId: 'h-read', reading: { pages: 10, book: 'Deep Work' } },
      { habitId: 'h-read', reading: { pages: 30, book: 'Deep Work' } }
    ], 'h-read')
    expect(s.totalPages).toBe(40)
    expect(s.books[0]).toEqual({ title: 'Deep Work', sessions: 2, pages: 40 })
  })

  it('the Today row shows the book title chip and the 📖 log button', () => {
    const tree = renderToday(makeData({ habits: [habit] }))
    const texts = textOf(tree)
    expect(texts.some(t => /Deep Work/.test(t))).toBe(true)
    expect(labelsOf(tree).some(l => /Log reading for Read/.test(l))).toBe(true)
  })

  it('logReadingCompletion writes the shared completion.reading structure', () => {
    const next = logReadingCompletion(
      makeData({ habits: [habit] }),
      { habitId: 'h-read', date: FIXED_TODAY, slot: null, reading: { pages: 18, book: 'Deep Work' } },
      '2026-11-15T21:00:00.000Z'
    )
    const c = next.completions.find(x => x.habitId === 'h-read')
    expect(c.reading).toEqual({ pages: 18, book: 'Deep Work' })
    expect(lastReadingLog(next.completions, 'h-read')).toEqual({ pages: 18, book: 'Deep Work' })
    // edit semantics: logging again EDITS today's entry, never stacks
    const again = logReadingCompletion(
      next,
      { habitId: 'h-read', date: FIXED_TODAY, slot: null, reading: { pages: 40, book: 'Deep Work' } },
      '2026-11-15T21:05:00.000Z'
    )
    const forHabit = again.completions.filter(x => x.habitId === 'h-read')
    expect(forHabit.length).toBe(1)
    expect(forHabit[0].reading.pages).toBe(40)
  })
})

describe('v1.4.0 — weekday pin (specific days of the week)', () => {
  it('habit.weekdays restricts a daily habit to the picked days', () => {
    const freq = { id: FREQ_DAILY, key: 'daily', kind: 'daily', timesPerPeriod: 1 }
    const habit = { id: 'h', weekdays: [1, 3, 5] } // Mon/Wed/Fri
    // 2026-11-15 is a Sunday, 11-16 Monday, 11-17 Tuesday, 11-18 Wednesday
    expect(evaluateHabitStatus(habit, freq, {}, '2026-11-15').scheduled).toBe(false)
    expect(evaluateHabitStatus(habit, freq, {}, '2026-11-16').scheduled).toBe(true)
    expect(evaluateHabitStatus(habit, freq, {}, '2026-11-17').scheduled).toBe(false)
    expect(evaluateHabitStatus(habit, freq, {}, '2026-11-18').scheduled).toBe(true)
    expect(describeFrequency(freq, habit)).toBe('Every Mon · Wed · Fri')
  })

  it('createHabit/updateHabit persist and clear the pin', () => {
    const base = makeData()
    const created = createHabit(base, {
      title: 'Gym', frequencyId: FREQ_THRICE, weekdays: [1, 3, 5]
    }, '2026-11-15T09:00:00.000Z')
    expect(created.habits[0].weekdays).toEqual([1, 3, 5])
    const updated = updateHabit(created, created.habits[0].id, { weekdays: null }, '2026-11-15T09:01:00.000Z')
    expect('weekdays' in updated.habits[0]).toBe(false)
  })
})

describe('v1.4.0 — day end time (default 02:00)', () => {
  it('00:45 still belongs to the previous day; 00:00 is classic midnight', () => {
    const night = new Date(2026, 10, 16, 0, 45) // Mon Nov 16, 00:45
    expect(resolveDayEndTime({})).toBe('02:00')
    expect(effectiveToday(night, '02:00')).toBe('2026-11-15')
    expect(effectiveToday(night, '00:00')).toBe('2026-11-16')
  })
})

describe('v1.4.0 — completion feedback', () => {
  it('the chime degrades to a no-op without expo-audio (never throws)', async () => {
    // expo-audio IS installed but unmocked native modules resolve to stubs
    // under jest-expo — either way the call must return false, never throw.
    expect(typeof playCompletionChime()).toBe('boolean')
    expect(POP_SPRING.useNativeDriver).toBe(true)
  })

  it('a plain check-in still writes through the store', async () => {
    const data = makeData({ habits: [{ id: 'h1', title: 'Stretch', frequencyId: FREQ_DAILY, archived: false }] })
    const store = makeStore()
    const tree = renderToday(data, store)
    const press = findPressableByLabel(tree, 'Check Stretch')
    expect(press).toBeTruthy()
    await act(async () => { press.props.onPress() })
    expect(store.calls.length).toBe(1)
    const next = store.calls[0](data, '2026-11-15T10:00:00.000Z')
    expect(next.completions.length).toBe(1)
    expect(next.completions[0].date).toBe(FIXED_TODAY)
  })
})

describe('v1.4.0 — habit description', () => {
  it('renders under the title on the Today row', () => {
    const habit = {
      id: 'h-desc',
      title: 'Meditate',
      description: '10 calm minutes before the day starts',
      frequencyId: FREQ_DAILY,
      archived: false
    }
    const texts = textOf(renderToday(makeData({ habits: [habit] })))
    expect(texts.some(t => /10 calm minutes before the day starts/.test(t))).toBe(true)
  })

  it('createHabit persists it; updateHabit clears it on empty', () => {
    const created = createHabit(makeData(), {
      title: 'Meditate', frequencyId: FREQ_DAILY, description: '  10 calm minutes  '
    }, '2026-11-15T09:00:00.000Z')
    expect(created.habits[0].description).toBe('10 calm minutes')
    const cleared = updateHabit(created, created.habits[0].id, { description: '   ' }, '2026-11-15T09:01:00.000Z')
    expect('description' in cleared.habits[0]).toBe(false)
  })
})
