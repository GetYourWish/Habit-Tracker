// TodayExtras.test.jsx — the 2026-12-08 feature round on the desktop:
// postponement, reading habits (pages slider + book title), habit
// description, weekday pin, day-end time, completion chime, and the
// notification click action. Everything that lands in habit.json is locked
// here so the mobile suite can assert byte-identical structures.

import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import TodayView from '../components/TodayView'
import HabitEditor from '../components/HabitEditor'
import { dueNotifications } from '../notifications'
import { createDefaultData, evaluateHabitStatus } from '@habit-tracker/core'

afterEach(cleanup)

vi.mock('../celebrate', () => ({
  playCompletionChime: vi.fn(() => true)
}))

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

function dailyFrequency(data) {
  return data.frequencies.find(f => f.key === 'daily')
}

describe('TodayView — habit description (request 2026-12-08)', () => {
  it('renders the description under the title', () => {
    const data = makeData()
    const freq = dailyFrequency(data)
    data.habits.push({
      id: 'h-desc',
      title: 'Meditate',
      icon: '🧘',
      description: '10 calm minutes before the day starts',
      frequencyId: freq.id,
      archived: false,
      createdAt: 'x',
      order: 99
    })
    data.board.push({ type: 'habit', habitId: 'h-desc' })
    render(<TodayView data={data} onSave={() => {}} onEditHabit={() => {}} onAddHabit={() => {}} />)
    expect(screen.getByText('10 calm minutes before the day starts')).toBeInTheDocument()
  })
})

describe('TodayView — postponement (request 2026-12-08)', () => {
  it('the postpone button writes habit.postponedOn and the row moves to the Postponed section', () => {
    const data = makeData()
    const freq = dailyFrequency(data)
    const habit = {
      id: 'h-post',
      title: 'Foam rolling',
      icon: '🤸',
      frequencyId: freq.id,
      archived: false,
      createdAt: 'x',
      order: 99
    }
    data.habits.push(habit)
    data.board.push({ type: 'habit', habitId: 'h-post' })

    const onSave = vi.fn()
    render(<TodayView data={data} onSave={onSave} onEditHabit={() => {}} onAddHabit={() => {}} />)

    // today is a due day (daily habit) → the postpone button is visible
    const btn = screen.getAllByTestId('postpone-btn')
      .find(b => b.getAttribute('aria-label') === 'Postpone Foam rolling to the next day')
    fireEvent.click(btn)
    expect(onSave).toHaveBeenCalledTimes(1)
    const saved = onSave.mock.calls[0][0]
    expect(saved.habits.find(h => h.id === 'h-post').postponedOn).toEqual([todayYmd()])

    // with the postponement saved, the row renders in the postponed bucket
    const data2 = saved
    cleanup()
    render(<TodayView data={data2} onSave={() => {}} onEditHabit={() => {}} onAddHabit={() => {}} />)
    expect(screen.getByTestId('postponed-section')).toBeInTheDocument()
    const undoBtn = screen.getAllByTestId('undo-postpone-btn')
      .find(b => b.getAttribute('aria-label') === 'Undo postponing Foam rolling')
    expect(undoBtn).toBeInTheDocument()
    // and the plain postpone button is gone for that habit
    expect(screen.queryByLabelText('Postpone Foam rolling to the next day')).toBeNull()
  })

  it('undo removes the day from postponedOn', () => {
    const data = makeData()
    const freq = dailyFrequency(data)
    data.habits.push({
      id: 'h-post',
      title: 'Foam rolling',
      icon: '🤸',
      frequencyId: freq.id,
      archived: false,
      postponedOn: [todayYmd()],
      createdAt: 'x',
      order: 99
    })
    const onSave = vi.fn()
    render(<TodayView data={data} onSave={onSave} onEditHabit={() => {}} onAddHabit={() => {}} />)
    fireEvent.click(screen.getByTestId('undo-postpone-btn'))
    const saved = onSave.mock.calls[0][0]
    expect('postponedOn' in saved.habits.find(h => h.id === 'h-post')).toBe(false)
  })
})

describe('TodayView — reading habits (pages slider + book, request 2026-12-08)', () => {
  function readingData() {
    const data = makeData()
    const freq = dailyFrequency(data)
    data.habits.push({
      id: 'h-read',
      title: 'Read',
      icon: '📖',
      frequencyId: freq.id,
      archived: false,
      reading: { bookTitle: 'Deep Work', dailyPages: 25 },
      createdAt: 'x',
      order: 99
    })
    data.board.push({ type: 'habit', habitId: 'h-read' })
    return data
  }

  it('the row shows the book title chip and the 📖 log button', () => {
    render(<TodayView data={readingData()} onSave={() => {}} onEditHabit={() => {}} onAddHabit={() => {}} />)
    expect(screen.getByText(/Deep Work/)).toBeInTheDocument()
    expect(screen.getByTestId('log-reading-btn')).toBeInTheDocument()
  })

  it('saving the slider writes a completion carrying reading = { pages, book }', () => {
    const onSave = vi.fn()
    render(<TodayView data={readingData()} onSave={onSave} onEditHabit={() => {}} onAddHabit={() => {}} />)
    fireEvent.click(screen.getByTestId('log-reading-btn'))
    // the dialog renders a range input; set 24 pages and save
    const slider = screen.getByLabelText('Pages read')
    fireEvent.change(slider, { target: { value: '24' } })
    fireEvent.click(screen.getByText('Save & check off'))
    expect(onSave).toHaveBeenCalledTimes(1)
    const saved = onSave.mock.calls[0][0]
    const added = saved.completions.find(c => c.habitId === 'h-read' && c.date === todayYmd())
    expect(added).toBeTruthy()
    expect(added.reading).toEqual({ pages: 24, book: 'Deep Work' })
  })
})

describe('TodayView — completion chime (request 2026-12-08)', () => {
  it('plays the chime (module-level mock) when a check-in is added', async () => {
    const { playCompletionChime } = await import('../celebrate')
    const data = makeData()
    const onSave = vi.fn()
    render(<TodayView data={data} onSave={onSave} onEditHabit={() => {}} onAddHabit={() => {}} />)
    const brush = screen.getAllByLabelText(/^(Undo |Check )?brush teeth( \(morning\))?$/i)[0]
    fireEvent.click(brush)
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(playCompletionChime).toHaveBeenCalled()
  })
})

describe('HabitEditor — the 2026-12-08 fields', () => {
  it('saves description + weekday pin + reading config + reminder message + nudge pool + click action', () => {
    const data = makeData()
    const onSave = vi.fn()
    render(<HabitEditor data={data} onSave={onSave} onClose={() => {}} habit={null} />)

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Read before bed' } })
    fireEvent.change(screen.getByTestId('habit-description-input'), {
      target: { value: '20 focused minutes — no phone' }
    })

    // weekday pin: Mon + Wed + Fri
    fireEvent.click(screen.getByRole('button', { name: 'Add Mon' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add Wed' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add Fri' }))

    // reading: toggle on + book title + daily pages
    fireEvent.click(screen.getByLabelText('Track reading with a pages slider'))
    fireEvent.change(screen.getByLabelText('Book title'), { target: { value: 'Deep Work' } })
    fireEvent.change(screen.getByLabelText('Daily pages goal'), { target: { value: '25' } })

    // reminder on + custom message + click action file
    fireEvent.click(screen.getByLabelText('Remind me on due days'))
    fireEvent.change(screen.getByLabelText('Reminder time'), { target: { value: '21:30' } })
    fireEvent.change(screen.getByTestId('reminder-message-input'), { target: { value: 'Chapter time!' } })
    fireEvent.change(screen.getByTestId('open-file-input'), {
      target: { value: 'C:\\Books\\deep-work.pdf' }
    })

    // nudge on with a POOL (one per line)
    fireEvent.click(screen.getByLabelText("Nudge me if it's still unchecked"))
    fireEvent.change(screen.getByTestId('nudge-messages-input'), {
      target: { value: 'One page counts.\nFuture you is watching.' }
    })

    fireEvent.click(screen.getByText('Create habit'))
    expect(onSave).toHaveBeenCalledTimes(1)
    const saved = onSave.mock.calls[0][0]
    const h = saved.habits.find(x => x.title === 'Read before bed')
    expect(h.description).toBe('20 focused minutes — no phone')
    expect(h.weekdays).toEqual([1, 3, 5])
    expect(h.reading).toEqual({ bookTitle: 'Deep Work', dailyPages: 25 })
    expect(h.reminder).toEqual({ enabled: true, time: '21:30', message: 'Chapter time!' })
    expect(h.notificationAction).toEqual({ openFile: 'C:\\Books\\deep-work.pdf' })
    expect(h.nudge).toEqual({
      enabled: true,
      delayMinutes: 30,
      messages: ['One page counts.', 'Future you is watching.']
    })
  })

  it('editing a habit clears the weekday pin and the reading config on save', () => {
    const data = makeData()
    const freq = dailyFrequency(data)
    const habit = {
      id: 'h-edit',
      title: 'Read',
      frequencyId: freq.id,
      archived: false,
      description: 'old',
      weekdays: [2, 4],
      reading: { bookTitle: 'Old book' },
      createdAt: 'x',
      order: 99
    }
    data.habits.push(habit)
    const onSave = vi.fn()
    render(<HabitEditor data={data} onSave={onSave} onClose={() => {}} habit={habit} />)

    // unpin all picked days (Tue + Thu)
    fireEvent.click(screen.getByRole('button', { name: 'Remove Tue' }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove Thu' }))
    // reading off
    fireEvent.click(screen.getByLabelText('Track reading with a pages slider'))
    // description cleared
    fireEvent.change(screen.getByTestId('habit-description-input'), { target: { value: '' } })

    fireEvent.click(screen.getByText('Save changes'))
    const saved = onSave.mock.calls[0][0]
    const h = saved.habits.find(x => x.id === 'h-edit')
    expect('weekdays' in h).toBe(false)
    expect('reading' in h).toBe(false)
    expect('description' in h).toBe(false)
  })

  it('the weekday picker is hidden for weekday-incompatible cadences', () => {
    const data = makeData()
    const monthly = data.frequencies.find(f => f.key === 'monthly')
    const habit = { id: 'h-m', title: 'Rent', frequencyId: monthly.id, archived: false, createdAt: 'x', order: 99 }
    render(<HabitEditor data={data} onSave={() => {}} onClose={() => {}} habit={habit} />)
    expect(screen.queryByTestId('weekday-picker')).toBeNull()
  })
})

describe('dueNotifications — the 2026-12-08 rules', () => {
  function dataWith(habit, settings = {}) {
    const data = makeData()
    const freq = dailyFrequency(data)
    return {
      ...data,
      settings: { ...data.settings, ...settings },
      habits: [{ ...habit, frequencyId: freq.id }],
      completions: []
    }
  }

  it('carries the per-habit openFile click action and the custom reminder body', () => {
    const data = dataWith({
      id: 'h1',
      title: 'Read',
      reminder: { enabled: true, time: '09:00', message: 'Chapter time!' },
      notificationAction: { openFile: 'C:\\Books\\deep-work.pdf' }
    })
    const now = new Date()
    now.setHours(9, 0, 0, 0)
    const due = dueNotifications(data, now, new Set(), 5 * 60 * 1000)
    expect(due).toHaveLength(1)
    expect(due[0].body).toBe('Chapter time!')
    expect(due[0].openFile).toBe('C:\\Books\\deep-work.pdf')
    expect(due[0].habitId).toBe('h1')
  })

  it('the global default reminder message applies when the habit has none', () => {
    const data = dataWith(
      { id: 'h1', title: 'Read', reminder: { enabled: true, time: '09:00' } },
      { notifications: { reminderMessage: 'Global text' } }
    )
    const now = new Date()
    now.setHours(9, 0, 0, 0)
    const due = dueNotifications(data, now, new Set(), 5 * 60 * 1000)
    expect(due[0].body).toBe('Global text')
  })

  it('a satisfied habit gets NOTHING (neither reminder nor nudge) — the locked rule', () => {
    const data = dataWith({
      id: 'h1',
      title: 'Read',
      reminder: { enabled: true, time: '09:00' },
      nudge: { enabled: true, delayMinutes: 30 }
    })
    data.completions.push({ id: 'c1', habitId: 'h1', date: todayYmd(), note: '', createdAt: 'x' })
    const now = new Date()
    now.setHours(9, 5, 0, 0)
    const due = dueNotifications(data, now, new Set(), 10 * 60 * 1000)
    expect(due).toHaveLength(0)
  })

  it('a postponed day plans nothing', () => {
    const data = dataWith({
      id: 'h1',
      title: 'Read',
      postponedOn: [todayYmd()],
      reminder: { enabled: true, time: '09:00' },
      nudge: { enabled: true }
    })
    const now = new Date()
    now.setHours(9, 5, 0, 0)
    const due = dueNotifications(data, now, new Set(), 10 * 60 * 1000)
    expect(due).toHaveLength(0)
  })

  it('a weekday-pinned habit gets no reminder on a non-pinned day', () => {
    const data = dataWith({ id: 'h1', title: 'Gym', weekdays: [1, 3, 5], reminder: { enabled: true, time: '09:00' } })
    const now = new Date()
    const st = evaluateHabitStatus(
      data.habits[0],
      data.frequencies.find(f => f.key === 'daily'),
      {},
      todayYmd()
    )
    if (!st.scheduled) {
      // today is not a pinned day → nothing fires
      const due = dueNotifications(data, now, new Set(), 10 * 60 * 1000)
      expect(due).toHaveLength(0)
    } else {
      // pinned day → the reminder fires as usual
      now.setHours(9, 0, 0, 0)
      const due = dueNotifications(data, now, new Set(), 5 * 60 * 1000)
      expect(due).toHaveLength(1)
    }
  })
})
