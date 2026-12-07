// reading.test.js — the reading-habit model (request 2026-12-08): book title
// on the habit, pages slider on the check-in, history summarized for future
// report generation.
import { describe, it, expect } from 'vitest'
import {
  isReadingHabit,
  readingConfigOf,
  sanitizeReadingLog,
  hasReadingLog,
  lastReadingLog,
  summarizeReading,
  MAX_BOOK_TITLE_LEN,
  READING_MAX_PAGES
} from '../index.js'

describe('readingConfigOf / isReadingHabit', () => {
  it('detects a reading habit by book title or daily pages goal', () => {
    expect(isReadingHabit({ reading: { bookTitle: 'Deep Work' } })).toBe(true)
    expect(isReadingHabit({ reading: { dailyPages: 20 } })).toBe(true)
    expect(isReadingHabit({})).toBe(false)
    expect(isReadingHabit({ reading: {} })).toBe(false)
    expect(isReadingHabit(null)).toBe(false)
  })

  it('trims and caps the book title', () => {
    const cfg = readingConfigOf({ reading: { bookTitle: `  ${'x'.repeat(300)}  ` } })
    expect(cfg.bookTitle.length).toBe(MAX_BOOK_TITLE_LEN)
    expect(readingConfigOf({ reading: { bookTitle: '  Deep Work  ' } }).bookTitle).toBe('Deep Work')
  })

  it('keeps a sane daily pages goal', () => {
    expect(readingConfigOf({ reading: { dailyPages: 20 } }).dailyPages).toBe(20)
    expect(readingConfigOf({ reading: { dailyPages: 999 } }).dailyPages).toBe(200)
    expect(readingConfigOf({ reading: { dailyPages: 'lots' } }).dailyPages).toBeNull()
  })
})

describe('sanitizeReadingLog', () => {
  it('clamps pages, trims the book, floors fractions', () => {
    expect(sanitizeReadingLog({ pages: 24.9, book: '  Deep Work ' })).toEqual({ pages: 24, book: 'Deep Work' })
    expect(sanitizeReadingLog({ pages: 99999 })).toEqual({ pages: READING_MAX_PAGES })
    expect(sanitizeReadingLog({ pages: 10 })).toEqual({ pages: 10 })
  })

  it('rejects junk (a log without pages is a plain check-in)', () => {
    expect(sanitizeReadingLog(null)).toBeNull()
    expect(sanitizeReadingLog({})).toBeNull()
    expect(sanitizeReadingLog({ pages: 0 })).toBeNull()
    expect(sanitizeReadingLog({ pages: -3 })).toBeNull()
    expect(sanitizeReadingLog({ pages: 'many' })).toBeNull()
  })
})

describe('hasReadingLog / lastReadingLog', () => {
  const comps = [
    { habitId: 'a', date: '2026-12-06', reading: { pages: 12, book: 'Deep Work' } },
    { habitId: 'a', date: '2026-12-07' },
    { habitId: 'a', date: '2026-12-08', reading: { pages: 30, book: 'Deep Work' } },
    { habitId: 'b', date: '2026-12-08', reading: { pages: 5 } }
  ]

  it('recognizes logs on completions', () => {
    expect(hasReadingLog(comps[0])).toBe(true)
    expect(hasReadingLog(comps[1])).toBe(false)
  })

  it('finds the most recent log for a habit (pre-fill for the slider)', () => {
    expect(lastReadingLog(comps, 'a')).toEqual({ pages: 30, book: 'Deep Work' })
    expect(lastReadingLog(comps, 'b')).toEqual({ pages: 5 })
    expect(lastReadingLog(comps, 'zz')).toBeNull()
  })
})

describe('summarizeReading (report generation)', () => {
  it('aggregates sessions, pages and per-book breakdowns', () => {
    const s = summarizeReading([
      { habitId: 'h', reading: { pages: 10, book: 'Deep Work' } },
      { habitId: 'h', reading: { pages: 20, book: 'Deep Work' } },
      { habitId: 'h', reading: { pages: 7, book: 'Atomic Habits' } },
      { habitId: 'h', date: '2026-12-08' }, // plain check-in, no log
      { habitId: 'other', reading: { pages: 100 } }
    ], 'h')
    expect(s.sessions).toBe(3)
    expect(s.totalPages).toBe(37)
    expect(s.avgPages).toBe(12.3)
    expect(s.lastPages).toBe(7)
    expect(s.books[0]).toEqual({ title: 'Deep Work', sessions: 2, pages: 30 })
    expect(s.books[1]).toEqual({ title: 'Atomic Habits', sessions: 1, pages: 7 })
  })

  it('handles the empty case', () => {
    const s = summarizeReading([], 'h')
    expect(s).toEqual({ sessions: 0, totalPages: 0, avgPages: 0, lastPages: null, books: [] })
  })
})
