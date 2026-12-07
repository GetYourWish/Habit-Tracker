// reading.js — the reading-habit model for habit.json (user request
// 2026-12-08: "add the name of book you are reading into the app" +
// "for reading you get to use a slider that determines how much pages you
// read"). A habit may be a READING habit: it carries the book title, and
// checking it in attaches a PAGES log to the completion:
//   habit.reading       = { bookTitle?: string, dailyPages?: number }
//   completion.reading  = { pages: number, book?: string }
// `book` on the completion snapshots the title AT CHECK-IN TIME, so
// history stays truthful when the user swaps books — and future report
// generation can group by book without guessing date ranges.
//
// Purity contract: same discipline as the rest of @habit-tracker/core —
// pure JS, no clock, no platform imports, deterministic sanitizing so
// desktop and Android write byte-identical structures.

const MAX_BOOK_TITLE_LEN = 120
const MIN_PAGES = 1
const MAX_PAGES = 1000 // a slider above this stops being a slider

// The presence of a usable habit.reading object makes a habit a reading
// habit (an empty {} clears it — the editors write null instead).
function readingConfigOf(habit) {
  const r = habit && habit.reading
  if (!r || typeof r !== 'object') return null
  const bookTitle = typeof r.bookTitle === 'string' ? r.bookTitle.trim().slice(0, MAX_BOOK_TITLE_LEN) : ''
  const dailyPages = Number(r.dailyPages)
  return {
    bookTitle,
    dailyPages: Number.isFinite(dailyPages) && dailyPages >= MIN_PAGES
      ? Math.min(200, Math.floor(dailyPages))
      : null
  }
}

function isReadingHabit(habit) {
  const cfg = readingConfigOf(habit)
  return Boolean(cfg && (cfg.bookTitle || cfg.dailyPages))
}

// Sanitize one reading log for a completion: { pages, book } or null.
// pages is clamped into [MIN_PAGES, MAX_PAGES]; book is trimmed and
// capped; a missing/invalid pages count makes the whole log null (a
// session without a page count is a plain check-in, not a reading log).
function sanitizeReadingLog(entry) {
  if (!entry || typeof entry !== 'object') return null
  const pages = Number(entry.pages)
  if (!Number.isFinite(pages) || pages < MIN_PAGES) return null
  const out = { pages: Math.min(MAX_PAGES, Math.floor(pages)) }
  const book = typeof entry.book === 'string' ? entry.book.trim().slice(0, MAX_BOOK_TITLE_LEN) : ''
  if (book) out.book = book
  return out
}

function hasReadingLog(completion) {
  return Boolean(completion && sanitizeReadingLog(completion.reading))
}

// The most recent reading log for a habit (pre-fill for the slider).
function lastReadingLog(completions, habitId) {
  const list = Array.isArray(completions) ? completions : []
  for (let i = list.length - 1; i >= 0; i--) {
    const c = list[i]
    if (c && c.habitId === habitId) {
      const log = sanitizeReadingLog(c.reading)
      if (log) return log
    }
  }
  return null
}

// Reading history summary for reports / review screens:
//   { sessions, totalPages, avgPages, lastPages, books: [{ title, sessions, pages }] }
function summarizeReading(completions, habitId) {
  const list = Array.isArray(completions) ? completions : []
  const logs = []
  const byBook = {}
  for (const c of list) {
    if (!c || c.habitId !== habitId) continue
    const log = sanitizeReadingLog(c.reading)
    if (!log) continue
    logs.push(log)
    const key = log.book || ''
    if (!byBook[key]) byBook[key] = { title: key, sessions: 0, pages: 0 }
    byBook[key].sessions++
    byBook[key].pages += log.pages
  }
  const totalPages = logs.reduce((n, l) => n + l.pages, 0)
  return {
    sessions: logs.length,
    totalPages,
    avgPages: logs.length ? Math.round((totalPages / logs.length) * 10) / 10 : 0,
    lastPages: logs.length ? logs[logs.length - 1].pages : null,
    books: Object.values(byBook)
      .sort((a, b) => (b.sessions - a.sessions) || (a.title < b.title ? -1 : 1))
      .map(b => (b.title ? b : { ...b, title: '(no book title)' }))
  }
}

module.exports = {
  MAX_BOOK_TITLE_LEN,
  MIN_PAGES,
  MAX_PAGES,
  readingConfigOf,
  isReadingHabit,
  sanitizeReadingLog,
  hasReadingLog,
  lastReadingLog,
  summarizeReading
}
