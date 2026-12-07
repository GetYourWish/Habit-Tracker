import { describe, it, expect, vi, afterEach } from 'vitest'
import React from 'react'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import TodayView from '../components/TodayView'
import HabitEditor from '../components/HabitEditor'
import WorkoutLogDialog from '../components/WorkoutLogDialog'
import { createDefaultData } from '@habit-tracker/core'
import { dueNotifications, DESKTOP_CATCHUP_MS } from '../notifications'

afterEach(cleanup)

// v1.2.0 desktop parity: the strength/calisthenics model (workout pack +
// set logs) and the motivational-nudge planner both work on the desktop.

function todayYmd() {
  const d = new Date()
  const p = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

function makeData() {
  const data = createDefaultData()
  const today = todayYmd()
  return { ...data, completions: data.completions.filter(c => c.date !== today) }
}

const workoutHabitFields = {
  title: 'Pull workout',
  icon: '💪',
  color: '#f472b6',
  workout: { exercises: ['Pull-ups', 'Chin-ups'] },
  nudge: { enabled: true, delayMinutes: 30, message: 'The bar misses you.' }
}

describe('WorkoutLogDialog (desktop)', () => {
  const habit = { id: 'h-wo', frequencyId: 'f1', ...workoutHabitFields }

  it('prefills from the pack + last session and saves a sanitized log', () => {
    const today = todayYmd()
    const data = makeData()
    const onSave = vi.fn()
    render(
      <WorkoutLogDialog
        habit={habit}
        today={today}
        data={{
          ...data,
          completions: [
            ...data.completions,
            { id: 'c-prev', habitId: 'h-wo', date: '2020-01-01', note: '', createdAt: '2020-01-01T10:00:00.000Z', sets: [{ exercise: 'Pull-ups', reps: 8, weight: 10 }, { exercise: 'Chin-ups', reps: 6 }] }
          ]
        }}
        occ={{ kind: 'multi', slotKey: null }}
        onSave={onSave}
        onClose={() => {}}
      />
    )
    // the pack's exercises seeded from the last session
    expect(screen.getByLabelText('Pull-ups set 1 reps')).toHaveValue('8')
    expect(screen.getByLabelText('Pull-ups set 1 weight in kg')).toHaveValue('10')
    expect(screen.getByLabelText('Chin-ups set 1 reps')).toHaveValue('6')

    fireEvent.click(screen.getByText('Save workout'))
    expect(onSave).toHaveBeenCalledTimes(1)
    const payload = onSave.mock.calls[0][0]
    expect(payload.habitId).toBe('h-wo')
    expect(payload.date).toBe(today)
    expect(payload.slot).toBe(null)
    expect(payload.sets).toEqual([
      { exercise: 'Pull-ups', reps: 8, weight: 10 },
      { exercise: 'Chin-ups', reps: 6 }
    ])
  })

  it('refuses an empty session with a visible error', () => {
    const onSave = vi.fn()
    render(
      <WorkoutLogDialog
        habit={{ ...habit, workout: { exercises: ['Plank'] } }}
        today={todayYmd()}
        data={makeData()}
        occ={{ kind: 'multi', slotKey: null }}
        onSave={onSave}
        onClose={() => {}}
      />
    )
    fireEvent.click(screen.getByText('Save workout'))
    expect(onSave).not.toHaveBeenCalled()
    expect(screen.getByText(/Add at least one set/i)).toBeInTheDocument()
  })

  it('shows the unit from settings (lb)', () => {
    render(
      <WorkoutLogDialog
        habit={habit}
        today={todayYmd()}
        data={{ ...makeData(), settings: { ...makeData().settings, units: 'lb' } }}
        occ={{ kind: 'multi', slotKey: null }}
        onSave={() => {}}
        onClose={() => {}}
      />
    )
    expect(screen.getByLabelText('Pull-ups set 1 weight in lb')).toBeInTheDocument()
  })
})

describe('TodayView workout button (desktop)', () => {
  it('a workout habit renders the Log workout button; saving goes through onSave with sets', () => {
    const data = makeData()
    const habit = { id: 'h-wo', frequencyId: data.frequencies[0].id, archived: false, ...workoutHabitFields }
    const withHabit = { ...data, habits: [...data.habits, habit] }
    const onSave = vi.fn()
    render(<TodayView data={withHabit} onSave={onSave} onEditHabit={() => {}} onAddHabit={() => {}} />)

    const btn = screen.getByLabelText('Log workout for Pull workout')
    fireEvent.click(btn)
    // the dialog opens with the pack prefilled
    expect(screen.getByLabelText('Pull-ups set 1 reps')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Pull-ups set 1 reps'), { target: { value: '8' } })
    fireEvent.click(screen.getByText('Save workout'))

    expect(onSave).toHaveBeenCalledTimes(1)
    const saved = onSave.mock.calls[0][0]
    const added = saved.completions.find(c => c.habitId === 'h-wo' && c.date === todayYmd())
    expect(added).toBeTruthy()
    expect(added.sets).toEqual([{ exercise: 'Pull-ups', reps: 8 }])
  })

  it('plain habits show no Log workout button', () => {
    const data = makeData()
    render(<TodayView data={data} onSave={() => {}} onEditHabit={() => {}} onAddHabit={() => {}} />)
    expect(screen.queryByLabelText(/Log workout for/i)).toBeNull()
  })
})

describe('HabitEditor workout + nudge fields (desktop)', () => {
  it('persists the pack, the nudge and the reminder on create', () => {
    const data = makeData()
    const onSave = vi.fn()
    render(<HabitEditor data={data} onSave={onSave} onClose={() => {}} habit={null} />)

    // apply a template first (create mode shows the strip)
    fireEvent.click(screen.getAllByLabelText(/Template Calisthenics — Pull/)[0])
    expect(screen.getByLabelText('Pack exercise 1')).toHaveValue('Pull-ups')

    // enable the nudge with the default delay and a custom message
    fireEvent.click(screen.getByLabelText("Nudge me if it's still unchecked"))
    fireEvent.click(screen.getByLabelText('Nudge after 30 minutes'))
    fireEvent.change(screen.getByLabelText('Custom nudge messages (one per line)'), { target: { value: 'Go get the bar.' } })

    fireEvent.click(screen.getByText('Create habit'))
    expect(onSave).toHaveBeenCalledTimes(1)
    const saved = onSave.mock.calls[0][0]
    const h = saved.habits.find(x => x.title === 'Pull workout')
    expect(h).toBeTruthy()
    expect(h.workout).toEqual({ exercises: ['Pull-ups', 'Chin-ups', 'Australian rows', 'Scapular pulls'] })
    expect(h.nudge).toEqual({ enabled: true, delayMinutes: 30, messages: ['Go get the bar.'] })
    expect(h.reminder).toEqual({ enabled: false, time: '09:00' })
  })

  it('editing preserves an existing pack and clears it when the toggle goes off', () => {
    const data = makeData()
    const habit = { id: 'h-wo', frequencyId: data.frequencies[0].id, archived: false, createdAt: 'x', order: 99, ...workoutHabitFields }
    const withHabit = { ...data, habits: [...data.habits, habit] }
    const onSave = vi.fn()
    render(<HabitEditor data={withHabit} onSave={onSave} onClose={() => {}} habit={habit} />)

    // existing pack prefilled
    expect(screen.getByLabelText('Pack exercise 1')).toHaveValue('Pull-ups')
    // toggle off + save → the pack key is gone
    fireEvent.click(screen.getByLabelText('Track exercises and sets'))
    fireEvent.click(screen.getByText('Save changes'))
    const saved = onSave.mock.calls[0][0]
    const h = saved.habits.find(x => x.id === 'h-wo')
    expect(h.workout).toBeUndefined()
  })
})

describe('dueNotifications (desktop reminder/nudge planner)', () => {
  const TODAY_AT = h => {
    const base = new Date()
    base.setHours(h, 0, 0, 0)
    return base
  }
  const mkData = (habit, settings, completions = []) => ({
    ...makeData(),
    settings: { ...(settings || {}) },
    habits: [habit],
    completions
  })
  const dailyHabit = (extra = {}) => ({
    id: 'h1',
    title: 'Push workout',
    icon: '🤸',
    frequencyId: makeData().frequencies.find(f => f.key === 'daily').id,
    archived: false,
    ...extra
  })

  it('fires a reminder that came due within the catch-up window', () => {
    const now = TODAY_AT(9)
    now.setMinutes(2)
    const data = mkData(dailyHabit({ reminder: { enabled: true, time: '09:00' } }))
    const due = dueNotifications(data, now, new Set())
    expect(due).toHaveLength(1)
    expect(due[0].kind).toBe('reminder')
    expect(due[0].id).toBe(`desktop-reminder-h1-${todayYmd()}`)
  })

  it('fires a nudge at due + delay, with the custom message', () => {
    const now = TODAY_AT(9)
    now.setMinutes(31)
    const data = mkData(dailyHabit({ nudge: { enabled: true, delayMinutes: 30, message: 'Still waiting.' } }))
    const due = dueNotifications(data, now, new Set())
    expect(due).toHaveLength(1)
    expect(due[0].kind).toBe('nudge')
    expect(due[0].body).toBe('Still waiting.')
  })

  it('never replays an old notification outside the catch-up window', () => {
    const now = TODAY_AT(15)
    const data = mkData(dailyHabit({ reminder: { enabled: true, time: '09:00' } }))
    expect(dueNotifications(data, now, new Set())).toEqual([])
  })

  it('skips satisfied habits, fired ids and the global switches', () => {
    const now = TODAY_AT(9)
    now.setMinutes(2)
    // satisfied today
    const done = mkData(
      dailyHabit({ reminder: { enabled: true, time: '09:00' }, nudge: { enabled: true } }),
      {},
      [{ id: 'c1', habitId: 'h1', date: todayYmd(), note: '', createdAt: 'x' }]
    )
    expect(dueNotifications(done, now, new Set())).toEqual([])
    // already fired this session
    const data = mkData(dailyHabit({ reminder: { enabled: true, time: '09:00' } }))
    const fired = new Set([`desktop-reminder-h1-${todayYmd()}`])
    expect(dueNotifications(data, now, fired)).toEqual([])
    // master switch off
    const off = mkData(dailyHabit({ reminder: { enabled: true, time: '09:00' } }), { notifications: { enabled: false } })
    expect(dueNotifications(off, now, new Set())).toEqual([])
    // nudge master off kills only the nudge
    const nudgeOff = mkData(
      dailyHabit({ reminder: { enabled: true, time: '09:00' }, nudge: { enabled: true } }),
      { notifications: { nudgeEnabled: false } }
    )
    const kinds = dueNotifications(nudgeOff, now, new Set()).map(n => n.kind)
    expect(kinds).toEqual(['reminder'])
  })
})
