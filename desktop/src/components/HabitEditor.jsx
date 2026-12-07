import { useEffect, useMemo, useState } from 'react'
import {
  TIME_OF_DAY_SLOTS,
  systemFrequencies,
  describeFrequency,
  generateId,
  resolveTimesOfDay,
  habitWeekdays,
  weekdaysPinnable,
  readingConfigOf,
  WORKOUT_TEMPLATES,
  workoutPackOf,
  MAX_EXERCISES,
  MAX_BOOK_TITLE_LEN,
  resolveNudgeDelay,
  NUDGE_DELAY_OPTIONS,
  NUDGE_MAX_MESSAGE_LEN,
  NUDGE_MAX_MESSAGES,
  REMINDER_MAX_MESSAGE_LEN
} from '@habit-tracker/core'
import { EMOJI_CATEGORIES, ALL_EMOJIS, searchEmojis } from './emojiCatalog'

// HabitEditor — create/edit modal. THE headline feature: a habit due more
// than once a day gets ONE "best time of day" CHOICE PER OCCURRENCE —
// brushing teeth twice a day = pick Morning for the first, Evening for the
// second. Any occurrence can also stay "Anytime".
//
// 2026-09-27 fixes:
//  - FREQUENCY CHIPS: the fallback catalogue (systemFrequencies) carries no
//    ids, so on files without a frequencies array every chip compared
//    undefined === undefined — ALL picked, none changeable. The list now
//    always gets stable ids, and a habit created from a synthesized
//    catalogue also SAVES that catalogue into the file, so the habit's
//    frequencyId resolves on the next load (healing repairs old files).
//  - EMOJI PICKER: 350+ icons in categories with keyword search and a
//    paste-your-own custom slot (user request: "widen the emoji choice").

const COLORS = [
  '#34d399', '#22d3ee', '#38bdf8', '#a78bfa', '#f472b6', '#fb7185',
  '#fbbf24', '#f97316', '#84cc16', '#10b981', '#818cf8', '#f43f5e'
]

// Sensible spread for N occurrences a day (2×: morning + evening).
function suggestSlots(n) {
  const spread = ['morning', 'evening', 'afternoon', 'night']
  const out = []
  if (n === 3) out.push('morning', 'afternoon', 'evening')
  else if (n === 4) out.push('morning', 'afternoon', 'evening', 'night')
  else if (n === 2) out.push('morning', 'evening')
  else if (n === 1) out.push(null)
  while (out.length < n) out.push(spread.find(k => !out.includes(k)) || null)
  return out.slice(0, n)
}

const SLOT_OPTIONS = [
  ...TIME_OF_DAY_SLOTS.map(s => ({ key: s.key, label: s.label, icon: s.icon, color: s.color })),
  { key: null, label: 'Anytime', icon: '⏰', color: '#94a3b8' }
]

// Weekday picker (request 2026-12-08: "ability to pick specific weekdays of
// the week"). 0 = Sunday … 6 = Saturday, matching core habit.weekdays.
const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MAX_DESCRIPTION_LEN = 280

// The catalogue the editor works with: the file's own list when it exists,
// otherwise the system set — and ALWAYS id-bearing (stable synthetic ids for
// id-less entries) so exactly one chip can ever be "picked".
function buildFrequencyList(data) {
  const list = Array.isArray(data.frequencies) && data.frequencies.length
    ? data.frequencies
    : systemFrequencies().map(f => ({ ...f, createdAt: '1970-01-01T00:00:00.000Z' }))
  const seen = new Set()
  return list
    .filter(f => f && typeof f === 'object')
    .map((f, i) => {
      if (typeof f.id === 'string' && f.id) {
        if (seen.has(f.id)) return null // duplicate ids would double-pick
        seen.add(f.id)
        return f
      }
      const id = `freq-${f.key || `custom-${i}`}`
      if (seen.has(id)) return null
      seen.add(id)
      return { ...f, id }
    })
    .filter(Boolean)
}

export default function HabitEditor({ data, onSave, onClose, habit = null, onArchive = null, onDelete = null }) {
  const isEdit = Boolean(habit && habit.id)

  // Escape closes the editor — the desktop counterpart of the Android
  // back button (the modal's onRequestClose).
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const frequencies = useMemo(
    () => buildFrequencyList(data),
    [data]
  )
  // When the file shipped no catalogue, persist the synthesized one with the
  // habit so frequencyId resolves forever after.
  const mustSaveCatalogue = !(Array.isArray(data.frequencies) && data.frequencies.length)

  const freqById = useMemo(() => {
    const map = {}
    for (const f of frequencies) map[f.id] = f
    return map
  }, [frequencies])

  const initial = habit || {}
  // "Twice a day" as a CATALOG cadence is redundant with the stepper
  // (daily + 2×/day), so edit such habits as "Every day" + timesPerDay 2.
  const rawInitialFreq = freqById[initial.frequencyId] || frequencies[0] || null
  const initialFreq = rawInitialFreq && rawInitialFreq.key === 'twice-daily'
    ? (frequencies.find(f => f.key === 'daily') || rawInitialFreq)
    : rawInitialFreq
  const initialPerDay = Math.max(1, Number(initial.timesPerDay)
    || (Array.isArray(initial.timesOfDay) && initial.timesOfDay.length)
    || Number(initialFreq && initialFreq.timesPerDay)
    || 1)
  const initialSlots = resolveTimesOfDay(initial, initialFreq)

  const [title, setTitle] = useState(initial.title || '')
  const [icon, setIcon] = useState(initial.icon || '⭐')
  const [color, setColor] = useState(initial.color || COLORS[Math.floor(Math.random() * COLORS.length)])
  const [categoryId, setCategoryId] = useState(initial.categoryId || '')
  const [frequencyId, setFrequencyId] = useState(initialFreq ? initialFreq.id : '')
  const [perDay, setPerDay] = useState(initialPerDay)
  // v1.4.0 (2026-12-08): free-form habit description shown on the Today rows.
  const [description, setDescription] = useState(
    typeof initial.description === 'string' ? initial.description : ''
  )
  // v1.4.0: the per-habit weekday pin (null = follow the cadence as-is).
  const [weekdays, setWeekdays] = useState(() => habitWeekdays(initial))
  const [slots, setSlots] = useState(() => {
    if (initialSlots.length) {
      const out = initialSlots.slice(0, initialPerDay)
      while (out.length < initialPerDay) out.push(null)
      return out
    }
    return initialPerDay > 1 ? suggestSlots(initialPerDay) : [null]
  })
  const [emojiOpen, setEmojiOpen] = useState(false)

  // --- v1.4.0: reading habit (book title + pages slider) state ---
  const initialReading = readingConfigOf(initial)
  const [readingOn, setReadingOn] = useState(Boolean(initialReading))
  const [bookTitle, setBookTitle] = useState(initialReading ? initialReading.bookTitle : '')
  const [dailyPages, setDailyPages] = useState(
    initialReading && initialReading.dailyPages ? String(initialReading.dailyPages) : '20'
  )

  // --- v1.4.0: notification click action (open a specific file) state ---
  const [openFile, setOpenFile] = useState(() => {
    const a = initial.notificationAction
    return a && typeof a.openFile === 'string' ? a.openFile : ''
  })

  // --- v1.2.0: workout pack + reminder + motivational nudge state ---
  const initialPack = workoutPackOf(initial)
  const [workoutOn, setWorkoutOn] = useState(Boolean(initialPack))
  const [packExercises, setPackExercises] = useState(() => (initialPack ? initialPack.exercises.slice() : []))
  // Reminder (the Android field rides in habit.json; the desktop can now
  // edit it — full parity — and preserves it untouched when off).
  const [reminderOn, setReminderOn] = useState(Boolean(initial.reminder && initial.reminder.enabled))
  const [reminderTime, setReminderTime] = useState(() => {
    const t = initial.reminder && initial.reminder.time
    return typeof t === 'string' && /^\d{1,2}:\d{2}$/.test(t) ? t : '09:00'
  })
  // v1.4.0: the habit's own reminder body (overrides the global default).
  const [reminderMessage, setReminderMessage] = useState(
    initial.reminder && typeof initial.reminder.message === 'string' ? initial.reminder.message : ''
  )
  // The AFTER-the-due-time motivational message.
  const [nudgeOn, setNudgeOn] = useState(Boolean(initial.nudge && initial.nudge.enabled))
  const [nudgeDelay, setNudgeDelay] = useState(() => {
    const own = Number(initial.nudge && initial.nudge.delayMinutes)
    if (Number.isFinite(own) && own >= 1) return Math.min(240, Math.max(5, Math.round(own)))
    return resolveNudgeDelay({}, data)
  })
  // v1.4.0: the message POOL — one per line, picked per day (request: "a
  // different nudge notification of choice rather than the same thing").
  const [nudgeText, setNudgeText] = useState(() => {
    const n = initial.nudge
    if (!n || typeof n !== 'object') return ''
    if (Array.isArray(n.messages) && n.messages.length) {
      return n.messages.filter(m => typeof m === 'string' && m.trim()).join('\n')
    }
    return typeof n.message === 'string' ? n.message : ''
  })

  const frequency = freqById[frequencyId] || null
  const categories = (data.categories || []).filter(c => !c.archived)

  const changePerDay = (n) => {
    const next = Math.max(1, Math.min(12, n))
    if (next === perDay) return
    setPerDay(next)
    setSlots(prev => {
      if (next <= prev.length) return prev.slice(0, next)
      // Growing an unset list (e.g. the [null] default at 1×): replace it
      // with the suggested spread for the new count.
      if (prev.every(s => !s)) {
        const sug = suggestSlots(next)
        while (sug.length < next) sug.push(null)
        return sug
      }
      // Growing a customized list: keep every pick, fill new positions
      // with unused suggestions (duplicates become the first free slot).
      const out = prev.slice()
      const sug = suggestSlots(next)
      for (let i = out.length; i < next; i++) {
        let pick = sug[i] || null
        if (pick && out.includes(pick)) {
          pick = ['morning', 'afternoon', 'evening', 'night'].find(k => !out.includes(k)) || null
        }
        out.push(pick)
      }
      return out
    })
  }

  const setSlotAt = (i, key) => {
    setSlots(prev => prev.map((s, idx) => (idx === i ? key : s)))
  }

  // Weekday pin toggling; a full week = no pin (identical to the cadence).
  const toggleWeekday = (d) => {
    setWeekdays(prev => {
      const cur = prev || []
      const next = cur.includes(d) ? cur.filter(x => x !== d) : [...cur, d].sort((a, b) => a - b)
      return next.length >= 7 || next.length === 0 ? null : next
    })
  }

  const browseOpenFile = async () => {
    if (typeof window.api?.chooseNotificationFile !== 'function') return
    try {
      const result = await window.api.chooseNotificationFile()
      if (result && result.ok && result.path) setOpenFile(result.path)
    } catch (e) { /* dialog cancelled / unavailable — keep the current value */ }
  }

  // --- v1.2.0 handlers: template apply + pack editing ---
  const applyTemplate = t => {
    setTitle(t.title)
    setIcon(t.icon)
    setWorkoutOn(true)
    setPackExercises(t.exercises.slice())
    const freq = frequencies.find(f => f.key === t.frequencyKey)
    if (freq) {
      setFrequencyId(freq.id)
      const fPerDay = Math.max(1, Number(freq.timesPerDay) || 1)
      setPerDay(fPerDay)
      setSlots([t.slot || null])
    }
    setEmojiOpen(false)
  }

  const setPackExercise = (i, value) => {
    setPackExercises(prev => prev.map((e, ei) => (ei === i ? value.slice(0, 60) : e)))
  }
  const addPackExercise = () => {
    setPackExercises(prev => (prev.length >= MAX_EXERCISES ? prev : [...prev, '']))
  }
  const removePackExercise = i => {
    setPackExercises(prev => prev.filter((_, ei) => ei !== i))
  }
  const cleanPackExercises = () => {
    const seen = new Set()
    const out = []
    for (const name of packExercises) {
      const clean = String(name || '').trim()
      if (!clean) continue
      const key = clean.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      out.push(clean)
    }
    return out
  }

  const canSave = title.trim().length > 0 && Boolean(frequency)

  const handleSave = () => {
    if (!canSave) return
    const nowIso = new Date().toISOString()
    // Slot storage: drop an all-anytime list (a slotless habit).
    // 2026-10-22 fix: a SINGLE-occurrence habit may also carry a preferred
    // time ("every day, in the morning") — the old `perDay > 1` gate forced
    // every 1×/day habit into Anytime even though the user picked a time.
    // resolveTimesOfDay caps at the effective per-day count, so a
    // timesOfDay of ['morning'] on a once-a-day habit is valid core data.
    let timesOfDay = null
    if (slots.some(s => s)) {
      timesOfDay = slots.slice(0, perDay)
    }
    const freqDefaultPerDay = Math.max(1, Number(frequency && frequency.timesPerDay) || 1)
    const needsPerDay = perDay !== freqDefaultPerDay

    const habitFields = {
      title: title.trim(),
      icon,
      color,
      categoryId: categoryId || null,
      frequencyId: frequency.id,
      // v1.4.0: description (empty string clears it — the edit path below
      // deletes the key so both apps write the same shape).
      description: description.trim().slice(0, MAX_DESCRIPTION_LEN) || null,
      // v1.4.0: the weekday pin — null = follow the cadence as-is.
      weekdays: weekdays && weekdays.length ? weekdays.slice() : null,
      // Preserve the archived state on edit: saving an edit to an ARCHIVED
      // habit used to silently resurrect it onto the Today page. Restoring
      // is the explicit Archive/Restore button's job, not a side effect of
      // fixing a typo.
      archived: isEdit ? Boolean(habit.archived) : false
    }
    if (needsPerDay) habitFields.timesPerDay = perDay
    else delete habitFields.timesPerDay
    if (timesOfDay) habitFields.timesOfDay = timesOfDay
    // v1.2.0 — the reminder preference (same shape the Android editor
    // writes; kept even when off so re-enabling retains the time). v1.4.0
    // adds the habit's own reminder body (empty = the global default).
    habitFields.reminder = { enabled: reminderOn, time: reminderTime }
    const rMsg = reminderMessage.trim().slice(0, REMINDER_MAX_MESSAGE_LEN)
    if (rMsg) habitFields.reminder.message = rMsg
    // v1.2.0 — the workout pack; null clears it (the edit path deletes the
    // key below, exactly like timesPerDay/timesOfDay).
    const packList = cleanPackExercises()
    habitFields.workout = workoutOn && packList.length ? { exercises: packList } : null
    // v1.2.0 — the motivational nudge: written when enabled OR when the
    // habit already carried one (off keeps delay + message for later).
    // v1.4.0 — the message may be a POOL (one per line), picked per day.
    if (nudgeOn || (initial.nudge && typeof initial.nudge === 'object')) {
      const nudge = { enabled: nudgeOn, delayMinutes: nudgeDelay }
      const pool = nudgeText
        .split('\n')
        .map(s => s.trim().slice(0, NUDGE_MAX_MESSAGE_LEN))
        .filter(Boolean)
        .slice(0, NUDGE_MAX_MESSAGES)
      if (pool.length) nudge.messages = pool
      habitFields.nudge = nudge
    } else {
      habitFields.nudge = null
    }
    // v1.4.0 — reading habit config (book title + daily pages goal).
    const book = bookTitle.trim().slice(0, MAX_BOOK_TITLE_LEN)
    const rawPages = Math.floor(Number(dailyPages))
    const pagesGoal = Number.isFinite(rawPages) && rawPages >= 1 ? Math.min(200, rawPages) : null
    if (readingOn && (book || pagesGoal)) {
      const reading = {}
      if (book) reading.bookTitle = book
      if (pagesGoal) reading.dailyPages = pagesGoal
      habitFields.reading = reading
    } else {
      habitFields.reading = null
    }
    // v1.4.0 — the notification click action: open this file when the
    // habit's reminder toast is clicked.
    const cleanOpenFile = openFile.trim()
    habitFields.notificationAction = cleanOpenFile ? { openFile: cleanOpenFile } : null

    let habits
    let board
    if (isEdit) {
      // PARITY FIX (cross-platform drift): the mobile editor always sends
      // timesPerDay/timesOfDay (null = cleared) and its updateHabit deletes
      // the keys on null. Desktop used to merge over the old habit without
      // them, so REDUCING "3× a day" back to the cadence default or clearing
      // the picked slots silently kept the OLD values — the edit looked
      // saved but the schedule never changed, and the two apps wrote
      // different data for the same user action. Explicitly drop the stale
      // overrides here, exactly like mobile's actions.updateHabit.
      habits = (data.habits || []).map(h => {
        if (h.id !== habit.id) return h
        const next = { ...h, ...habitFields }
        if (!needsPerDay) delete next.timesPerDay
        if (!timesOfDay) delete next.timesOfDay
        // v1.2.0: null clears the pack / the nudge (desktop mirror of the
        // mobile updateHabit null semantics — both apps must write the same
        // data for the same user action).
        const pack = workoutPackOf({ workout: habitFields.workout })
        if (pack) next.workout = pack
        else delete next.workout
        if (habitFields.nudge && typeof habitFields.nudge === 'object') next.nudge = { ...habitFields.nudge }
        else delete next.nudge
        // v1.4.0: same null-clears semantics for the new fields.
        if (habitFields.description) next.description = habitFields.description
        else delete next.description
        if (habitFields.weekdays) next.weekdays = habitFields.weekdays.slice()
        else delete next.weekdays
        if (habitFields.reading && typeof habitFields.reading === 'object') next.reading = { ...habitFields.reading }
        else delete next.reading
        if (habitFields.notificationAction) next.notificationAction = { ...habitFields.notificationAction }
        else delete next.notificationAction
        return next
      })
      board = data.board || []
    } else {
      const newHabit = {
        id: generateId(),
        ...habitFields,
        order: (data.habits || []).length,
        createdAt: nowIso
      }
      // v1.2.0 create path: drop null pack/nudge (createHabit semantics —
      // a habit without exercises is not a workout habit).
      const pack = workoutPackOf({ workout: newHabit.workout })
      if (pack) newHabit.workout = pack
      else delete newHabit.workout
      if (newHabit.nudge && typeof newHabit.nudge === 'object') {
        newHabit.nudge = { ...newHabit.nudge }
      } else {
        delete newHabit.nudge
      }
      // v1.4.0 create path: same null-drops for the new fields (mobile
      // createHabit parity — empty values never land in habit.json).
      if (!newHabit.description) delete newHabit.description
      if (!newHabit.weekdays) delete newHabit.weekdays
      if (newHabit.reading && typeof newHabit.reading === 'object') {
        newHabit.reading = { ...newHabit.reading }
      } else {
        delete newHabit.reading
      }
      if (newHabit.notificationAction) newHabit.notificationAction = { ...newHabit.notificationAction }
      else delete newHabit.notificationAction
      habits = [...(data.habits || []), newHabit]
      board = [...(data.board || []), { type: 'habit', habitId: newHabit.id }]
    }
    const payload = {
      ...data,
      habits,
      board,
      meta: { ...(data.meta || {}), updatedAt: nowIso }
    }
    if (mustSaveCatalogue) payload.frequencies = frequencies
    onSave(payload)
    onClose()
  }

  const previewCadence = describeFrequency(
    frequency,
    { timesPerDay: perDay, timesOfDay: slots.some(s => s) ? slots : undefined }
  )
  const previewSlots = slots.some(s => s)
    ? slots.map(s => (s ? TIME_OF_DAY_SLOTS.find(x => x.key === s).icon : '⏰')).join(' ')
    : '⏰ anytime'

  return (
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal-card" role="dialog" aria-label={isEdit ? 'Edit habit' : 'New habit'}>
        <div className="modal-head">
          <button
            type="button"
            className="emoji-button"
            onClick={() => setEmojiOpen(v => !v)}
            title="Pick an icon"
            aria-label="Pick an icon"
            aria-expanded={emojiOpen}
          >{icon}</button>
          <div className="modal-title">{isEdit ? 'Edit habit' : 'New habit'}</div>
          <button className="icon-btn" onClick={onClose} title="Close" aria-label="Close">✕</button>
        </div>

        {emojiOpen && (
          <EmojiPicker
            value={icon}
            onPick={e => { setIcon(e); setEmojiOpen(false) }}
            onChange={setIcon}
          />
        )}

        {/* --- v1.2.0 workout templates (create mode only) --- */}
        {!isEdit && (
          <div className="editor-field">
            <label className="editor-label">Start from a template</label>
            <div className="chip-row">
              {WORKOUT_TEMPLATES.map(t => (
                <button
                  key={t.key}
                  type="button"
                  className="cadence-chip"
                  onClick={() => applyTemplate(t)}
                  title={`${t.exercises.join(', ')}`}
                  aria-label={`Template ${t.label}`}
                >
                  <span>{t.icon}</span> {t.label} <small>({t.exercises.length})</small>
                </button>
              ))}
            </div>
            <p className="editor-hint">
              Templates pre-fill a workout habit with its exercise pack — everything stays editable below.
            </p>
          </div>
        )}

        <div className="editor-field">
          <label className="editor-label" htmlFor="habit-title">Name</label>
          <input
            id="habit-title"
            className="editor-input"
            value={title}
            onChange={e => setTitle(e.target.value)}
            placeholder="e.g. Brush teeth"
            autoFocus
            onKeyDown={e => { if (e.key === 'Enter') handleSave() }}
          />
        </div>

        {/* v1.4.0 — habit description (request 2026-12-08) */}
        <div className="editor-field">
          <label className="editor-label" htmlFor="habit-description">Description <small>(optional)</small></label>
          <input
            id="habit-description"
            className="editor-input"
            value={description}
            onChange={e => setDescription(e.target.value)}
            placeholder="e.g. 20 focused minutes before bed — no phone"
            maxLength={MAX_DESCRIPTION_LEN}
            data-testid="habit-description-input"
          />
        </div>

        <div className="editor-field">
          <label className="editor-label">Color</label>
          <div className="color-row">
            {COLORS.map(c => (
              <button
                key={c}
                type="button"
                className={`color-dot ${c === color ? 'picked' : ''}`}
                style={{ background: c }}
                onClick={() => setColor(c)}
                aria-label={`Color ${c}`}
                aria-pressed={c === color}
              />
            ))}
          </div>
        </div>

        <div className="editor-field">
          <label className="editor-label" htmlFor="habit-group">Group</label>
          <select
            id="habit-group"
            className="editor-input"
            value={categoryId}
            onChange={e => setCategoryId(e.target.value)}
          >
            <option value="">No group</option>
            {categories.map(c => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>

        <div className="editor-field">
          <label className="editor-label">How often?</label>
          <div className="chip-row" data-testid="frequency-chips">
            {frequencies.filter(f => f.key !== 'twice-daily').map(f => (
              <button
                key={f.id}
                type="button"
                className={`cadence-chip ${f.id === frequencyId ? 'picked' : ''}`}
                onClick={() => {
                  setFrequencyId(f.id)
                  // A cadence with its own per-day count adopts it (only
                  // sensible default); the stepper remains the real control.
                  const fPerDay = Math.max(1, Number(f.timesPerDay) || 1)
                  if (fPerDay > 1) changePerDay(fPerDay)
                }}
                title={describeFrequency(f)}
                aria-pressed={f.id === frequencyId}
              >
                <span>{f.icon}</span> {f.label}
              </button>
            ))}
          </div>
          <p className="editor-hint">
            Times-per-day is set separately below — that way any cadence can be
            once, twice or six times a day.
          </p>
        </div>

        {/* v1.4.0 — the weekday picker (request 2026-12-08): pin this habit
            to specific days of the week, on top of the cadence above. A
            daily habit pinned to Mon/Wed/Fri is simply a Mon/Wed/Fri habit. */}
        {weekdaysPinnable(frequency) && (
          <div className="editor-field" data-testid="weekday-picker">
            <label className="editor-label">Only on specific weekdays? <small>(optional)</small></label>
            <div className="weekday-row">
              {WEEKDAY_NAMES.map((name, d) => {
                const picked = Boolean(weekdays && weekdays.includes(d))
                return (
                  <button
                    key={d}
                    type="button"
                    className={`weekday-chip ${picked ? 'picked' : ''}`}
                    onClick={() => toggleWeekday(d)}
                    aria-pressed={picked}
                    aria-label={`${picked ? 'Remove' : 'Add'} ${name}`}
                  >
                    {name}
                  </button>
                )
              })}
            </div>
            <p className="editor-hint">
              {weekdays
                ? `Due only on ${weekdays.map(d => WEEKDAY_NAMES[d]).join(' · ')} — pick all seven (or none) to follow the cadence above.`
                : 'Leave untouched and the cadence decides. Pick days to restrict this habit to them — great for “Mon · Wed · Fri” routines.'}
            </p>
          </div>
        )}

        <div className="editor-field">
          <label className="editor-label" id="perday-label">Times per day</label>
          <div className="stepper" role="group" aria-labelledby="perday-label">
            <button type="button" onClick={() => changePerDay(perDay - 1)} disabled={perDay <= 1} aria-label="Fewer times per day">−</button>
            <div className="stepper-value">
              {perDay}×<small>a day</small>
            </div>
            <button type="button" onClick={() => changePerDay(perDay + 1)} disabled={perDay >= 12} aria-label="More times per day">＋</button>
          </div>
        </div>

        {/* 2026-10-22 fix: the picker renders for EVERY per-day count,
            including 1× — "every day, in the morning" is a first-class
            choice, not an Anytime-only default. At 1× the picker is a
            single "when does this usually happen?" row. */}
        <div className="editor-field" data-testid="slot-pickers">
          <label className="editor-label">Best time of day — one choice per time</label>
          <div className="slot-pickers">
            {slots.slice(0, perDay).map((slot, i) => (
              <div className="slot-picker" key={i}>
                <span className="slot-picker-label">
                  {perDay > 1 ? `${i + 1}. ` : ''}{slot ? TIME_OF_DAY_SLOTS.find(s => s.key === slot).label : 'Anytime'}
                </span>
                <div className="slot-picker-options">
                  {SLOT_OPTIONS.map(opt => (
                    <button
                      key={String(opt.key)}
                      type="button"
                      className={`slot-option ${slot === opt.key ? 'picked' : ''}`}
                      style={{ '--slot-color': opt.color }}
                      onClick={() => setSlotAt(i, opt.key)}
                      aria-pressed={slot === opt.key}
                      aria-label={`Time ${i + 1} of ${perDay}: ${opt.label}`}
                      title={`${opt.label}${opt.key ? ` (${(TIME_OF_DAY_SLOTS.find(s => s.key === opt.key) || {}).hint || ''})` : ' whenever'}`}
                    >
                      <span>{opt.icon}</span> {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <p className="editor-hint">
            {perDay > 1
              ? 'Each pick gets its own check-in on the Today page. “Anytime” occurrences sit in the Anytime section with a ×' + perDay + ' progress.'
              : 'Pick the part of the day this habit belongs to — or leave it as Anytime and check it off whenever it fits.'}
          </p>
        </div>

        {/* --- v1.2.0 workout pack (the "pack habit") --- */}
        <div className="editor-field">
          <label className="editor-label">Workout</label>
          <label className="setting-item" style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
            <input
              type="checkbox"
              checked={workoutOn}
              onChange={e => setWorkoutOn(e.target.checked)}
              aria-label="Track exercises and sets"
            />
            <span>Track exercises &amp; sets — a “Log workout” button with your last session pre-filled</span>
          </label>
          {workoutOn && (
            <div>
              {packExercises.map((name, i) => (
                <div key={`pack-${i}`} style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
                  <input
                    className="editor-input"
                    style={{ flex: 1 }}
                    value={name}
                    onChange={e => setPackExercise(i, e.target.value)}
                    placeholder={`Exercise ${i + 1} (e.g. Pull-ups)`}
                    aria-label={`Pack exercise ${i + 1}`}
                  />
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => removePackExercise(i)}
                    aria-label={`Remove exercise ${name || i + 1}`}
                    title="Remove exercise"
                  >✕</button>
                </div>
              ))}
              <button type="button" className="btn-soft" onClick={addPackExercise} aria-label="Add exercise to pack">
                ＋ Add exercise
              </button>
              <p className="editor-hint" style={{ marginTop: 6 }}>
                Weight is optional per set — calisthenics stays bodyweight; add load only when you use it (dip belt, vest, barbell).
              </p>
            </div>
          )}
        </div>

        {/* --- v1.4.0 reading habit (book title + pages slider) --- */}
        <div className="editor-field">
          <label className="editor-label">Reading</label>
          <label className="setting-item" style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
            <input
              type="checkbox"
              checked={readingOn}
              onChange={e => setReadingOn(e.target.checked)}
              aria-label="Track reading with a pages slider"
            />
            <span>Track reading — a 📖 button with a pages slider &amp; the book title</span>
          </label>
          {readingOn && (
            <div>
              <input
                className="editor-input"
                style={{ marginBottom: 6 }}
                value={bookTitle}
                onChange={e => setBookTitle(e.target.value)}
                placeholder="Book title (e.g. Deep Work — stored with every session, ready for reports)"
                maxLength={MAX_BOOK_TITLE_LEN}
                aria-label="Book title"
                data-testid="book-title-input"
              />
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <label htmlFor="daily-pages" style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Daily page goal</label>
                <input
                  id="daily-pages"
                  className="editor-input"
                  style={{ width: 90 }}
                  type="number"
                  min={1}
                  max={200}
                  value={dailyPages}
                  onChange={e => setDailyPages(e.target.value)}
                  aria-label="Daily pages goal"
                />
              </div>
              <p className="editor-hint" style={{ marginTop: 6 }}>
                Checking in opens a slider pre-filled from your last session; the book title rides
                into every log so future reports can group your reading by book.
              </p>
            </div>
          )}
        </div>

        {/* --- v1.2.0 reminder + motivational nudge (Android parity) --- */}
        <div className="editor-field">
          <label className="editor-label">Reminder &amp; nudge</label>
          <div className="setting-item" style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
            <input
              type="checkbox"
              checked={reminderOn}
              onChange={e => setReminderOn(e.target.checked)}
              aria-label="Remind me on due days"
            />
            <span>Remind me on due days</span>
          </div>
          {reminderOn && (
            <div style={{ marginTop: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                <span style={{ fontSize: '0.9rem' }}>at</span>
                <input
                  type="time"
                  value={reminderTime}
                  onChange={e => setReminderTime(e.target.value || '09:00')}
                  aria-label="Reminder time"
                />
              </div>
              <input
                className="editor-input"
                style={{ marginBottom: 6 }}
                value={reminderMessage}
                onChange={e => setReminderMessage(e.target.value)}
                placeholder="Custom reminder message (leave empty for the default from Settings)"
                maxLength={REMINDER_MAX_MESSAGE_LEN}
                aria-label="Custom reminder message"
                data-testid="reminder-message-input"
              />
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                <input
                  className="editor-input"
                  style={{ flex: 1 }}
                  value={openFile}
                  onChange={e => setOpenFile(e.target.value)}
                  placeholder="When the notification is clicked, open this file (optional)"
                  aria-label="File to open when the notification is clicked"
                  data-testid="open-file-input"
                />
                <button type="button" className="btn-soft" onClick={browseOpenFile} aria-label="Browse for a file to open on notification click">
                  Browse…
                </button>
              </div>
              <p className="editor-hint" style={{ marginTop: 0 }}>
                With a file picked, clicking this habit’s notification opens THAT FILE instead of
                just opening the app — e.g. the book chapter, the workout sheet, the journal page.
              </p>
            </div>
          )}
          <p className="editor-hint" style={{ marginTop: 0, marginBottom: 8 }}>
            Reminders fire on the Android app (and as desktop notifications while this app is open) — plain local notifications, never the internet.
          </p>
          <label className="setting-item" style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
            <input
              type="checkbox"
              checked={nudgeOn}
              onChange={e => setNudgeOn(e.target.checked)}
              aria-label="Nudge me if it's still unchecked"
            />
            <span>Nudge me if it’s still unchecked</span>
          </label>
          {nudgeOn && (
            <div>
              <div className="chip-row" style={{ marginBottom: 8 }}>
                {NUDGE_DELAY_OPTIONS.map(d => (
                  <button
                    key={d}
                    type="button"
                    className={`cadence-chip ${nudgeDelay === d ? 'picked' : ''}`}
                    onClick={() => setNudgeDelay(d)}
                    aria-pressed={nudgeDelay === d}
                    aria-label={`Nudge after ${d} minutes`}
                  >
                    +{d < 60 ? ` ${d} min` : ` ${d / 60} h`}
                  </button>
                ))}
              </div>
              <textarea
                className="editor-input"
                rows={3}
                value={nudgeText}
                onChange={e => setNudgeText(e.target.value)}
                placeholder={'Your nudge messages — one per line, a different one shows each time\n(e.g. “One page counts.”\n“Future you is watching.”)'}
                maxLength={NUDGE_MAX_MESSAGE_LEN * NUDGE_MAX_MESSAGES + NUDGE_MAX_MESSAGES}
                aria-label="Custom nudge messages (one per line)"
                data-testid="nudge-messages-input"
              />
              <p className="editor-hint" style={{ marginTop: 6 }}>
                Fires {nudgeDelay} minutes after the habit’s due time, only on due days and only while it is still
                unchecked — checking it off cancels today’s nudge. Multiple lines become a message pool: a
                different one of yours is picked each day (leave empty for built-in motivation).
              </p>
            </div>
          )}
        </div>

        <div className="editor-field">
          <div className="editor-preview">
            <span style={{ fontSize: '1.2rem' }}>{icon}</span>
            <span>{title.trim() || 'Your habit'}</span>
            <span style={{ color: 'var(--text-secondary)' }}>·</span>
            <span>{previewCadence}</span>
            <span style={{ color: 'var(--text-secondary)' }}>·</span>
            <span>{previewSlots}</span>
          </div>
          {!canSave && (
            <p className="editor-hint" style={{ marginTop: -8, marginBottom: 4 }}>
              Give the habit a name to save it.
            </p>
          )}
        </div>

        <div className="modal-actions">
          <button className="btn-happy" onClick={handleSave} disabled={!canSave}>
            {isEdit ? 'Save changes' : 'Create habit'}
          </button>
          {isEdit && onArchive && (
            <button className="btn-soft" onClick={() => { onArchive(habit); onClose() }}>
              {habit.archived ? 'Restore' : 'Archive'}
            </button>
          )}
          <div className="spacer" />
          {isEdit && onDelete && (
            <button className="btn-danger" onClick={() => { onDelete(habit); onClose() }}>
              Delete
            </button>
          )}
          <button className="btn-ghost" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  )
}

// EmojiPicker — the widened icon chooser (user request). Category tabs,
// keyword search and a paste-your-own custom field; picking closes it.
function EmojiPicker({ value, onPick, onChange }) {
  const [tab, setTab] = useState('all')
  const [query, setQuery] = useState('')

  const activeCat = EMOJI_CATEGORIES.find(c => c.key === tab) || null
  const results = query.trim()
    ? searchEmojis(query)
    : activeCat ? activeCat.emojis : ALL_EMOJIS

  const shown = results.slice(0, 240) // keep the panel snappy on huge queries

  return (
    <div className="emoji-panel" data-testid="emoji-grid">
      <div className="emoji-panel-tools">
        <input
          className="emoji-search"
          type="search"
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="Search icons (brush, run, sleep…)"
          aria-label="Search icons"
        />
        <input
          className="emoji-custom"
          type="text"
          value={value}
          onChange={e => {
            // free-form: paste any emoji (or short text) as the icon
            const next = Array.from(e.target.value).slice(0, 3).join('')
            onChange(next)
          }}
          placeholder="Paste any emoji"
          aria-label="Custom icon"
          title="Paste any emoji here to use it"
        />
      </div>
      <div className="emoji-tabs" role="tablist" aria-label="Icon categories">
        <button
          type="button"
          className={`emoji-tab ${!query && tab === 'all' ? 'picked' : ''}`}
          onClick={() => { setTab('all'); setQuery('') }}
          aria-selected={!query && tab === 'all'}
          role="tab"
        >✳️ All</button>
        {EMOJI_CATEGORIES.map(c => (
          <button
            key={c.key}
            type="button"
            className={`emoji-tab ${!query && tab === c.key ? 'picked' : ''}`}
            onClick={() => { setTab(c.key); setQuery('') }}
            aria-selected={!query && tab === c.key}
            role="tab"
            title={c.label}
          >{c.icon}</button>
        ))}
      </div>
      <div className="emoji-grid">
        {shown.map((e, i) => (
          <button
            key={`${e}-${i}`}
            type="button"
            className={`emoji-cell ${e === value ? 'picked' : ''}`}
            onClick={() => onPick(e)}
            aria-label={`Icon ${e}`}
          >{e}</button>
        ))}
        {shown.length === 0 && (
          <div className="emoji-empty">
            No match{query ? ` for “${query}”` : ''} — paste any emoji in the field above.
          </div>
        )}
      </div>
    </div>
  )
}
