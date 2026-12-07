import { useMemo, useState } from 'react'
import {
  readingConfigOf,
  sanitizeReadingLog,
  lastReadingLog,
  hasReadingLog,
  READING_MAX_PAGES
} from '@habit-tracker/core'

// ReadingLogDialog — the desktop twin of the mobile ReadingSheet (request
// 2026-12-08: "for reading you get to use a slider where it determines how
// much pages you read"). Opens from the 📖 button on a reading habit row:
//   - a big PAGES SLIDER (the check-in is picking a number, not typing it);
//   - the book title from the habit is shown and rides into the completion
//     (completion.reading = { pages, book }) so future reports can group
//     by book;
//   - pre-filled from the LAST session; quick +5/+10/+25 chips and a
//     "same as last time" chip;
//   - saving uses add-or-edit semantics identical to the mobile
//     actions.logReadingCompletion — the two apps must produce the same
//     data for the same user action.
//
// The plain check button keeps working for reading habits too — the slider
// is the EASY path, not the only one.

const QUICK_STEPS = [5, 10, 25]

export default function ReadingLogDialog({ habit, today, data, occ, onSave, onClose }) {
  const config = readingConfigOf(habit || {})
  const bookTitle = config ? config.bookTitle : ''
  const dailyGoal = config ? config.dailyPages : null

  const completions = useMemo(() => data?.completions || [], [data])
  const last = useMemo(() => lastReadingLog(completions, habit.id), [completions, habit.id])
  // Today's existing log (edit mode): the matching completion for this
  // occurrence, else the latest slotless one.
  const todays = useMemo(() => {
    const dayComps = completions.filter(c => c && c.habitId === habit.id && c.date === today)
    return (occ && occ.slotKey
      ? dayComps.filter(c => c.slot === occ.slotKey)
      : dayComps.filter(c => !c.slot)
    ).filter(c => hasReadingLog(c))
  }, [completions, habit.id, today, occ])

  const existing = todays[todays.length - 1] || null
  const existingLog = existing ? sanitizeReadingLog(existing.reading) : null

  const [pages, setPages] = useState(() => (
    existingLog ? existingLog.pages : (last ? last.pages : 20)
  ))
  const sliderMax = useMemo(() => {
    const rough = Math.max(50, Math.ceil((last ? last.pages : 20) * 2 / 10) * 10, dailyGoal || 0)
    return Math.min(READING_MAX_PAGES, rough)
  }, [last, dailyGoal])

  const handleSave = () => {
    const log = sanitizeReadingLog({ pages, book: bookTitle })
    if (!log) return
    onSave({ habitId: habit.id, date: today, slot: occ && occ.slotKey, reading: log })
    onClose()
  }

  return (
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal-card reading-dialog" role="dialog" aria-label={`Log reading for ${habit.title}`}>
        <div className="modal-head">
          <button className="emoji-button" type="button" tabIndex={-1} aria-hidden="true">📖</button>
          <div className="modal-title">
            {existingLog ? 'Edit today’s reading' : 'Log reading'}
            {bookTitle && <span className="reading-book"> · {bookTitle}</span>}
          </div>
          <button className="icon-btn" onClick={onClose} title="Close" aria-label="Close">✕</button>
        </div>

        <div className="reading-pages-display" aria-live="polite">
          <span className="reading-pages-value">{pages}</span>
          <span className="reading-pages-unit">
            page{pages === 1 ? '' : 's'}{dailyGoal ? ` of your ${dailyGoal}-page goal` : ''}
          </span>
        </div>

        <div className="editor-field">
          <input
            type="range"
            min={1}
            max={sliderMax}
            step={1}
            value={pages}
            onChange={e => setPages(Number(e.target.value))}
            className="reading-slider"
            aria-label="Pages read"
            style={{ '--habit-color': habit.color || '#34d399' }}
          />
          <div className="reading-slider-scale">
            <span>1</span>
            <span>{Math.round(sliderMax / 2)}</span>
            <span>{sliderMax}</span>
          </div>
        </div>

        <div className="chip-row" data-testid="reading-quick-chips">
          {QUICK_STEPS.map(step => (
            <button
              key={step}
              type="button"
              className="cadence-chip"
              onClick={() => setPages(p => Math.min(sliderMax, p + step))}
              aria-label={`Add ${step} pages`}
            >
              +{step}
            </button>
          ))}
          {last && (
            <button
              type="button"
              className="cadence-chip"
              onClick={() => setPages(last.pages)}
              aria-label={`Same as last time (${last.pages} pages)`}
              title={`Last session: ${last.pages} pages`}
            >
              ↻ {last.pages} like last time
            </button>
          )}
        </div>

        <p className="editor-hint">
          {existingLog
            ? 'Saving edits today\u2019s log — it never stacks a duplicate check-in.'
            : 'Saving also checks the habit off for today. The book title travels with the log, so future reports can group your reading by book.'}
        </p>

        <div className="modal-actions">
          <button className="btn-happy" onClick={handleSave} disabled={pages < 1}>
            {existingLog ? 'Update reading log' : 'Save & check off'}
          </button>
          <div className="spacer" />
          <button className="btn-ghost" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  )
}
