// HabitSheet — the mobile habit editor (desktop HabitEditor parity):
// name, icon (the WIDENED emoji catalogue — categories, search, custom
// paste), color, group, frequency chips (single-select!), times-per-day
// stepper and ONE best-time-of-day choice PER occurrence.
//
// 2026-09-27 parity notes:
//  - the frequency list is ALWAYS id-bearing (the desktop bug: fallback
//    catalogue without ids made every chip compare undefined === undefined,
//    all picked, unchangeable — fixed there in core healing, defended here)
//  - a habit created from a synthesized catalogue persists that catalogue
//    into the file, so frequencyId resolves on every later load.

import React, { useMemo, useState } from 'react'
import { View, Text, TextInput, Modal, ScrollView, Pressable, Switch } from 'react-native'
import { MaterialCommunityIcons as Icon } from '@expo/vector-icons'
import {
  TIME_OF_DAY_SLOTS,
  systemFrequencies,
  describeFrequency,
  resolveTimesOfDay,
  generateId,
  habitWeekdays,
  weekdaysPinnable,
  readingConfigOf,
  WORKOUT_TEMPLATES,
  workoutPackOf,
  MAX_EXERCISES,
  MAX_BOOK_TITLE_LEN
} from '@habit-tracker/core'
import { createHabit, updateHabit } from '../actions.js'
import { requestReminderPermission } from '../notifications/reminders.js'
import {
  resolveReminderTime,
  parseTime,
  formatTime,
  resolveNudgeDelay,
  NUDGE_DELAY_OPTIONS,
  NUDGE_MAX_MESSAGE_LEN,
  NUDGE_MAX_MESSAGES,
  REMINDER_MAX_MESSAGE_LEN
} from '../notifications/plan.js'
import { EMOJI_CATEGORIES, ALL_EMOJIS, searchEmojis } from './emojiCatalog.js'
import { RADIUS, SPACING, TYPE } from '../theme.js'
import { TextButton, FilledButton, TimeField } from './ui.js'

const COLORS = [
  '#34d399', '#22d3ee', '#38bdf8', '#a78bfa', '#f472b6', '#fb7185',
  '#fbbf24', '#f97316', '#84cc16', '#10b981', '#818cf8', '#f43f5e'
]

const SLOT_OPTIONS = [
  ...TIME_OF_DAY_SLOTS.map(s => ({ key: s.key, label: s.label, emoji: s.icon, color: s.color })),
  { key: null, label: 'Anytime', emoji: '⏰', color: '#94a3b8' }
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

// ALWAYS id-bearing catalogue (see file header).
function buildFrequencyList(data) {
  const list = Array.isArray(data.frequencies) && data.frequencies.length
    ? data.frequencies
    : systemFrequencies().map(f => ({ ...f, createdAt: '1970-01-01T00:00:00.000Z' }))
  const seen = new Set()
  return list
    .filter(f => f && typeof f === 'object')
    .map((f, i) => {
      if (typeof f.id === 'string' && f.id) {
        if (seen.has(f.id)) return null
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

function Label({ theme, children }) {
  return (
    <Text style={{
      color: theme.textSecondary,
      fontSize: 11.5,
      fontWeight: '800',
      letterSpacing: 1,
      textTransform: 'uppercase',
      marginTop: SPACING.lg,
      marginBottom: SPACING.sm
    }}>
      {children}
    </Text>
  )
}

// --- the widened emoji picker (user request) --------------------------------

function EmojiPicker({ theme, value, onPick, onChange }) {
  const [tab, setTab] = useState('all')
  const [query, setQuery] = useState('')

  const activeCat = EMOJI_CATEGORIES.find(c => c.key === tab) || null
  const results = query.trim()
    ? searchEmojis(query)
    : activeCat ? activeCat.emojis : ALL_EMOJIS
  const shown = results.slice(0, 240)

  return (
    <View
      style={{
        backgroundColor: theme.bgSecondary,
        borderRadius: RADIUS.lg,
        borderWidth: 1,
        borderColor: theme.border,
        padding: SPACING.md,
        marginBottom: SPACING.md
      }}
    >
      <View style={{ flexDirection: 'row', gap: SPACING.sm }}>
        <TextInput
          style={{
            flex: 2,
            borderWidth: 1,
            borderColor: theme.border,
            borderRadius: 10,
            paddingHorizontal: SPACING.md,
            paddingVertical: 7,
            color: theme.textPrimary,
            fontSize: 13.5,
            backgroundColor: theme.bgPrimary
          }}
          value={query}
          onChangeText={setQuery}
          placeholder="Search icons (brush, run, sleep…)"
          placeholderTextColor={theme.textMuted}
        />
        <TextInput
          style={{
            flex: 1,
            borderWidth: 1,
            borderColor: theme.border,
            borderRadius: 10,
            paddingHorizontal: SPACING.md,
            paddingVertical: 7,
            color: theme.textPrimary,
            fontSize: 15,
            textAlign: 'center',
            backgroundColor: theme.bgPrimary
          }}
          value={value}
          onChangeText={t => onChange(Array.from(t || '').slice(0, 3).join(''))}
          placeholder="Paste any"
          placeholderTextColor={theme.textMuted}
          accessibilityLabel="Custom icon"
        />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: SPACING.sm }} contentContainerStyle={{ gap: 4 }}>
        <Pressable
          onPress={() => { setTab('all'); setQuery('') }}
          style={{
            paddingVertical: 5,
            paddingHorizontal: 10,
            borderRadius: 9,
            borderWidth: 1.5,
            borderColor: !query && tab === 'all' ? theme.flowState : 'transparent',
            backgroundColor: !query && tab === 'all' ? theme.rowFillSelected : 'transparent'
          }}
          accessibilityRole="tab"
          accessibilityLabel="All icons"
        >
          <Text style={{ fontSize: 15 }}>✳️</Text>
        </Pressable>
        {EMOJI_CATEGORIES.map(c => (
          <Pressable
            key={c.key}
            onPress={() => { setTab(c.key); setQuery('') }}
            style={{
              paddingVertical: 5,
              paddingHorizontal: 10,
              borderRadius: 9,
              borderWidth: 1.5,
              borderColor: !query && tab === c.key ? theme.flowState : 'transparent',
              backgroundColor: !query && tab === c.key ? theme.rowFillSelected : 'transparent'
            }}
            accessibilityRole="tab"
            accessibilityLabel={`${c.label} icons`}
          >
            <Text style={{ fontSize: 15 }}>{c.icon}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 2 }}>
        {shown.map((e, i) => (
          <Pressable
            key={`${e}-${i}`}
            onPress={() => onPick(e)}
            android_ripple={{ color: theme.ripple, borderless: true, radius: 22 }}
            style={{
              width: 42,
              height: 42,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 10,
              backgroundColor: e === value ? theme.flowState : 'transparent'
            }}
            accessibilityLabel={`Icon ${e}`}
            accessibilityRole="button"
          >
            <Text style={{ fontSize: 21 }}>{e}</Text>
          </Pressable>
        ))}
        {shown.length === 0 ? (
          <Text style={{ color: theme.textSecondary, ...TYPE.caption, padding: SPACING.md, textAlign: 'left' }}>
            No match{query ? ` for "${query}"` : ''} — paste any emoji above.
          </Text>
        ) : null}
      </View>
    </View>
  )
}

// --- the sheet ---------------------------------------------------------------

export function HabitSheet({ theme, visible, data, store, habit, onClose, onArchive, onDelete }) {
  const isEdit = Boolean(habit && habit.id)

  const frequencies = useMemo(() => buildFrequencyList(data), [data])
  const mustSaveCatalogue = !(Array.isArray(data.frequencies) && data.frequencies.length)

  const freqById = useMemo(() => {
    const map = {}
    for (const f of frequencies) map[f.id] = f
    return map
  }, [frequencies])

  const initial = habit || {}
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
  // v1.4.0 (2026-12-08): description + the per-habit weekday pin.
  const [description, setDescription] = useState(
    typeof initial.description === 'string' ? initial.description : ''
  )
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
  // A failed save keeps the sheet OPEN (the .then(onClose) only runs on
  // success) — but until now it failed silently, looking like a dead button.
  const [saveError, setSaveError] = useState(null)

  // --- per-habit reminder preference (2026-10-22 notification system) ---
  // reminderOn/reminderTime seed from the habit's stored preference; the
  // TIME pre-seeds from the habit's own time-of-day slot (morning → 08:00)
  // or the global default so the first toggle-on already shows a sensible
  // time instead of a blank.
  const [reminderOn, setReminderOn] = useState(Boolean(initial.reminder && initial.reminder.enabled))
  const [reminderTime, setReminderTime] = useState(() => {
    const t = parseTime(initial.reminder && initial.reminder.time)
      || resolveReminderTime(
        { ...initial, reminder: { enabled: true } },
        initialFreq,
        data
      )
      || { h: 9, m: 0 }
    return formatTime(t.h, t.m)
  })
  // Set when Android refused/denied notification permission while the
  // user was enabling reminders — surfaced as an inline hint.
  const [reminderBlocked, setReminderBlocked] = useState(false)

  // --- v1.2.0 workout pack (the "pack habit": the exercise list a workout
  // habit is supposed to include) + motivational nudge state ---
  const initialPack = workoutPackOf(initial)
  const [workoutOn, setWorkoutOn] = useState(Boolean(initialPack))
  const [packExercises, setPackExercises] = useState(
    () => (initialPack ? initialPack.exercises.slice() : [])
  )
  const [nudgeOn, setNudgeOn] = useState(Boolean(initial.nudge && initial.nudge.enabled))
  const [nudgeDelay, setNudgeDelay] = useState(() => {
    const own = Number(initial.nudge && initial.nudge.delayMinutes)
    if (Number.isFinite(own) && own >= 1) return Math.min(240, Math.max(5, Math.round(own)))
    return resolveNudgeDelay({}, data) // the global default (30 unless changed in Settings)
  })
  // v1.4.0: the message POOL — one per line, a different one picked each day
  // (request 2026-12-08). Seeds from habit.nudge.messages, falling back to
  // the legacy single habit.nudge.message.
  const [nudgeText, setNudgeText] = useState(() => {
    const n = initial.nudge
    if (!n || typeof n !== 'object') return ''
    if (Array.isArray(n.messages) && n.messages.length) {
      return n.messages.filter(m => typeof m === 'string' && m.trim()).join('\n')
    }
    return typeof n.message === 'string' ? n.message : ''
  })

  // v1.4.0: the habit's own reminder body (overrides the global default
  // from Settings — request 2026-12-08).
  const [reminderMessage, setReminderMessage] = useState(
    initial.reminder && typeof initial.reminder.message === 'string' ? initial.reminder.message : ''
  )

  // --- v1.4.0: reading habit (book title + pages slider) state ---
  const initialReading = readingConfigOf(initial)
  const [readingOn, setReadingOn] = useState(Boolean(initialReading))
  const [bookTitle, setBookTitle] = useState(initialReading ? initialReading.bookTitle : '')
  const [dailyPages, setDailyPages] = useState(
    initialReading && initialReading.dailyPages ? String(initialReading.dailyPages) : '20'
  )

  // reset local state whenever a different habit opens
  const [openId, setOpenId] = useState(isEdit ? initial.id : '__new__')
  const currentId = isEdit ? (habit && habit.id) : '__new__'
  if (openId !== currentId) {
    setOpenId(currentId)
    setTitle(initial.title || '')
    setIcon(initial.icon || '⭐')
    setColor(initial.color || '#34d399')
    setCategoryId(initial.categoryId || '')
    setFrequencyId(initialFreq ? initialFreq.id : '')
    setPerDay(initialPerDay)
    setDescription(typeof initial.description === 'string' ? initial.description : '')
    setWeekdays(habitWeekdays(initial))
    setSlots(initialSlots.length
      ? (() => {
          const out = initialSlots.slice(0, initialPerDay)
          while (out.length < initialPerDay) out.push(null)
          return out
        })()
      : (initialPerDay > 1 ? suggestSlots(initialPerDay) : [null]))
    setEmojiOpen(false)
    setSaveError(null)
    setReminderOn(Boolean(initial.reminder && initial.reminder.enabled))
    setReminderTime(() => {
      const t = parseTime(initial.reminder && initial.reminder.time)
        || resolveReminderTime({ ...initial, reminder: { enabled: true } }, initialFreq, data)
        || { h: 9, m: 0 }
      return formatTime(t.h, t.m)
    })
    setReminderBlocked(false)
    setWorkoutOn(Boolean(workoutPackOf(initial)))
    setPackExercises(() => {
      const p = workoutPackOf(initial)
      return p ? p.exercises.slice() : []
    })
    setNudgeOn(Boolean(initial.nudge && initial.nudge.enabled))
    setNudgeDelay(() => {
      const own = Number(initial.nudge && initial.nudge.delayMinutes)
      if (Number.isFinite(own) && own >= 1) return Math.min(240, Math.max(5, Math.round(own)))
      return resolveNudgeDelay({}, data)
    })
    setNudgeText(() => {
      const n = initial.nudge
      if (!n || typeof n !== 'object') return ''
      if (Array.isArray(n.messages) && n.messages.length) {
        return n.messages.filter(m => typeof m === 'string' && m.trim()).join('\n')
      }
      return typeof n.message === 'string' ? n.message : ''
    })
    setReadingOn(Boolean(readingConfigOf(initial)))
    setBookTitle(() => {
      const cfg = readingConfigOf(initial)
      return cfg ? cfg.bookTitle : ''
    })
    setDailyPages(() => {
      const cfg = readingConfigOf(initial)
      return cfg && cfg.dailyPages ? String(cfg.dailyPages) : '20'
    })
  }

  const frequency = freqById[frequencyId] || null
  const categories = (data.categories || []).filter(c => !c.archived)
  const canSave = title.trim().length > 0 && Boolean(frequency)

  const changePerDay = (n) => {
    const next = Math.max(1, Math.min(12, n))
    if (next === perDay) return
    setPerDay(next)
    setSlots(prev => {
      if (next <= prev.length) return prev.slice(0, next)
      if (prev.every(s => !s)) {
        const sug = suggestSlots(next)
        while (sug.length < next) sug.push(null)
        return sug
      }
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

  // v1.4.0: weekday pin toggling; a full week = no pin (the cadence as-is).
  const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const toggleWeekday = d => {
    setWeekdays(prev => {
      const cur = prev || []
      const next = cur.includes(d) ? cur.filter(x => x !== d) : [...cur, d].sort((a, b) => a - b)
      return next.length >= 7 || next.length === 0 ? null : next
    })
  }

  // --- v1.2.0 template / pack handlers ------------------------------------
  // Apply a workout template (create mode): pre-fill everything. Templates
  // are plain data — nothing about the created habit is special-cased.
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
  const removePackExercise = i => {
    setPackExercises(prev => prev.filter((_, ei) => ei !== i))
  }
  const addPackExercise = () => {
    setPackExercises(prev => (prev.length >= MAX_EXERCISES ? prev : [...prev, '']))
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

  const handleSave = () => {
    if (!canSave) return
    let timesOfDay = null
    // 2026-10-22 fix: a SINGLE-occurrence habit may also carry a preferred
    // time ("every day, in the morning") — the old `perDay > 1` gate forced
    // every 1×/day habit into Anytime even though the user picked a time.
    // resolveTimesOfDay caps at the effective per-day count, so
    // timesOfDay ['morning'] on a once-a-day habit is valid core data.
    if (slots.some(s => s)) timesOfDay = slots.slice(0, perDay)
    const freqDefaultPerDay = Math.max(1, Number(frequency && frequency.timesPerDay) || 1)
    const fields = {
      title: title.trim(),
      icon,
      color,
      categoryId: categoryId || null,
      frequencyId: frequency.id,
      // v1.4.0: description (null clears it — updateHabit deletes the key)
      // and the per-habit weekday pin (null = follow the cadence as-is).
      description: description.trim().slice(0, 280) || null,
      weekdays: weekdays && weekdays.length ? weekdays.slice() : null,
      // Preserve the archived state on edit: saving an edit to an ARCHIVED
      // habit used to silently resurrect it onto the Today screen (the
      // editor writes archived:false unconditionally). Restoring is the
      // explicit Archive/Restore button's job, not a side effect of fixing
      // a typo. Desktop HabitEditor parity.
      archived: isEdit ? Boolean(habit.archived) : false
    }
    fields.timesPerDay = perDay !== freqDefaultPerDay ? perDay : null
    fields.timesOfDay = timesOfDay
    // Per-habit reminder preference (kept even when OFF so toggling back
    // on later retains the chosen time).
    fields.reminder = { enabled: reminderOn, time: reminderTime }
    // v1.4.0: the habit's own reminder body (empty = the global default).
    const rMsg = reminderMessage.trim().slice(0, REMINDER_MAX_MESSAGE_LEN)
    if (rMsg) fields.reminder.message = rMsg
    // v1.2.0 workout pack: null CLEARS it (updateHabit deletes the key;
    // createHabit omits it) — a habit without exercises is not a workout
    // habit.
    const packList = cleanPackExercises()
    fields.workout = workoutOn && packList.length ? { exercises: packList } : null
    // v1.2.0 motivational nudge. Written when enabled OR when the habit
    // already carried one (disabling keeps the chosen delay + message for
    // a later re-enable, mirroring the reminder semantics).
    if (nudgeOn || (initial.nudge && typeof initial.nudge === 'object')) {
      const nudge = { enabled: nudgeOn, delayMinutes: nudgeDelay }
      // v1.4.0: the message POOL — one per line, picked per day.
      const pool = nudgeText
        .split('\n')
        .map(s => s.trim().slice(0, NUDGE_MAX_MESSAGE_LEN))
        .filter(Boolean)
        .slice(0, NUDGE_MAX_MESSAGES)
      if (pool.length) nudge.messages = pool
      fields.nudge = nudge
    } else {
      fields.nudge = null
    }
    // v1.4.0: reading habit config (book title + daily pages goal). null
    // clears it (updateHabit deletes the key; createHabit omits it).
    const book = bookTitle.trim().slice(0, MAX_BOOK_TITLE_LEN)
    const rawPages = Math.floor(Number(dailyPages))
    const pagesGoal = Number.isFinite(rawPages) && rawPages >= 1 ? Math.min(200, rawPages) : null
    if (readingOn && (book || pagesGoal)) {
      const reading = {}
      if (book) reading.bookTitle = book
      if (pagesGoal) reading.dailyPages = pagesGoal
      fields.reading = reading
    } else {
      fields.reading = null
    }

    store.mutate((d, now) => {
      let next = isEdit
        ? updateHabit(d, habit.id, fields, now)
        : createHabit(d, fields, now)
      if (mustSaveCatalogue && !(Array.isArray(d.frequencies) && d.frequencies.length)) {
        next = { ...next, frequencies: frequencies }
      }
      return next
    }).then(onClose).catch(e => {
      // Sheet stays open; tell the user the save did not land.
      setSaveError((e && e.message) || 'Could not save — the write failed. Try again.')
    })
  }

  const previewCadence = describeFrequency(
    frequency,
    { timesPerDay: perDay, timesOfDay: slots.some(s => s) ? slots : undefined }
  )
  const previewSlots = slots.some(s => s)
    ? slots.map(s => (s ? TIME_OF_DAY_SLOTS.find(x => x.key === s).icon : '⏰')).join(' ')
    : '⏰ anytime'

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: theme.scrim }}>
        <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel="Close editor" />
        <View
          style={{
            maxHeight: '88%',
            backgroundColor: theme.bgPrimary,
            borderTopLeftRadius: RADIUS.sheet,
            borderTopRightRadius: RADIUS.sheet,
            paddingHorizontal: SPACING.lg,
            paddingVertical: SPACING.md
          }}
        >
          <ScrollView contentContainerStyle={{ paddingBottom: SPACING.xl }} keyboardShouldPersistTaps="handled">
            {/* head */}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.md, marginBottom: SPACING.sm }}>
              <Pressable
                onPress={() => setEmojiOpen(v => !v)}
                style={{
                  width: 54,
                  height: 54,
                  borderRadius: 16,
                  borderWidth: 2,
                  borderColor: theme.border,
                  backgroundColor: theme.bgSecondary,
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
                accessibilityLabel="Pick an icon"
                accessibilityRole="button"
              >
                <Text style={{ fontSize: 27 }}>{icon}</Text>
              </Pressable>
              <Text style={{ color: theme.textPrimary, fontSize: 19, fontWeight: '800', flex: 1 }}>
                {isEdit ? 'Edit habit' : 'New habit'}
              </Text>
              <TextButton theme={theme} label="✕" onPress={onClose} />
            </View>

            {emojiOpen ? (
              <EmojiPicker
                theme={theme}
                value={icon}
                onPick={e => { setIcon(e); setEmojiOpen(false) }}
                onChange={setIcon}
              />
            ) : null}

            {/* --- v1.2.0 workout templates (create mode only) --- */}
            {!isEdit ? (
              <View>
                <Label theme={theme}>Start from a template</Label>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={{ marginBottom: SPACING.sm }}
                  contentContainerStyle={{ gap: SPACING.sm, paddingRight: SPACING.lg }}
                >
                  {WORKOUT_TEMPLATES.map(t => (
                    <Pressable
                      key={t.key}
                      onPress={() => applyTemplate(t)}
                      android_ripple={{ color: theme.ripple }}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 8,
                        borderWidth: 1.5,
                        borderColor: theme.border,
                        backgroundColor: theme.bgSecondary,
                        borderRadius: 14,
                        paddingHorizontal: 12,
                        paddingVertical: 9
                      }}
                      accessibilityLabel={`Template ${t.label}`}
                      accessibilityRole="button"
                    >
                      <Text style={{ fontSize: 16 }}>{t.icon}</Text>
                      <View>
                        <Text style={{ color: theme.textPrimary, fontWeight: '700', fontSize: 12.5 }}>
                          {t.label}
                        </Text>
                        <Text style={{ color: theme.textMuted, ...TYPE.caption }}>
                          {t.exercises.length} exercises
                        </Text>
                      </View>
                    </Pressable>
                  ))}
                </ScrollView>
                <Text style={{ color: theme.textMuted, ...TYPE.caption }}>
                  Templates pre-fill a workout habit with its exercise pack — everything stays editable below.
                </Text>
              </View>
            ) : null}

            <Label theme={theme}>Name</Label>
            <TextInput
              style={{
                borderWidth: 1.5,
                borderColor: theme.border,
                borderRadius: 12,
                backgroundColor: theme.bgSecondary,
                color: theme.textPrimary,
                paddingHorizontal: SPACING.md,
                paddingVertical: 11,
                fontSize: 15.5,
                fontWeight: '600'
              }}
              value={title}
              onChangeText={setTitle}
              placeholder="e.g. Brush teeth"
              placeholderTextColor={theme.textMuted}
              autoFocus={!isEdit}
            />

            {/* v1.4.0 — description (request 2026-12-08) */}
            <Label theme={theme}>Description (optional)</Label>
            <TextInput
              style={{
                borderWidth: 1.5,
                borderColor: theme.border,
                borderRadius: 12,
                backgroundColor: theme.bgSecondary,
                color: theme.textPrimary,
                paddingHorizontal: SPACING.md,
                paddingVertical: 9,
                fontSize: 14
              }}
              value={description}
              onChangeText={setDescription}
              placeholder="e.g. 20 focused minutes before bed — no phone"
              placeholderTextColor={theme.textMuted}
              maxLength={280}
              accessibilityLabel="Habit description"
            />

            <Label theme={theme}>Color</Label>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm }}>
              {COLORS.map(c => (
                <Pressable
                  key={c}
                  onPress={() => setColor(c)}
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 16,
                    backgroundColor: c,
                    borderWidth: 3,
                    borderColor: c === color ? theme.textPrimary : 'transparent'
                  }}
                  accessibilityLabel={`Color ${c}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected: c === color }}
                />
              ))}
            </View>

            <Label theme={theme}>Group</Label>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm }}>
              <Pressable
                onPress={() => setCategoryId('')}
                style={chipStyle(theme, !categoryId)}
                accessibilityRole="radio"
                accessibilityState={{ selected: !categoryId }}
              >
                <Text style={{ color: !categoryId ? '#ffffff' : theme.textPrimary, fontWeight: '700', fontSize: 13 }}>
                  No group
                </Text>
              </Pressable>
              {categories.map(c => (
                <Pressable
                  key={c.id}
                  onPress={() => setCategoryId(c.id)}
                  style={chipStyle(theme, c.id === categoryId)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: c.id === categoryId }}
                >
                  <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: c.color }} />
                  <Text style={{ color: c.id === categoryId ? '#ffffff' : theme.textPrimary, fontWeight: '700', fontSize: 13 }}>
                    {c.name}
                  </Text>
                </Pressable>
              ))}
            </View>

            <Label theme={theme}>How often?</Label>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm }}>
              {frequencies.filter(f => f.key !== 'twice-daily').map(f => {
                const selected = f.id === frequencyId
                return (
                  <Pressable
                    key={f.id}
                    onPress={() => {
                      setFrequencyId(f.id)
                      const fPerDay = Math.max(1, Number(f.timesPerDay) || 1)
                      if (fPerDay > 1) changePerDay(fPerDay)
                    }}
                    style={chipStyle(theme, selected)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                    accessibilityLabel={f.label}
                  >
                    <Text style={{ fontSize: 13 }}>{f.icon}</Text>
                    <Text style={{ color: selected ? '#ffffff' : theme.textPrimary, fontWeight: '700', fontSize: 13 }}>
                      {f.label}
                    </Text>
                  </Pressable>
                )
              })}
            </View>
            <Text style={{ color: theme.textMuted, ...TYPE.caption, marginTop: 6 }}>
              Times-per-day is set below — any cadence can be once, twice or six times a day.
            </Text>

            {/* v1.4.0 — the weekday picker (request 2026-12-08) */}
            {weekdaysPinnable(frequency) ? (
              <View>
                <Label theme={theme}>Only on specific weekdays? (optional)</Label>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {WEEKDAY_NAMES.map((name, d) => {
                    const picked = Boolean(weekdays && weekdays.includes(d))
                    return (
                      <Pressable
                        key={d}
                        onPress={() => toggleWeekday(d)}
                        style={{
                          borderWidth: 1.5,
                          borderColor: picked ? theme.flowState : theme.border,
                          backgroundColor: picked ? theme.rowFillSelected : theme.bgSecondary,
                          borderRadius: 10,
                          paddingHorizontal: 12,
                          paddingVertical: 7
                        }}
                        accessibilityRole="button"
                        accessibilityState={{ selected: picked }}
                        accessibilityLabel={`${picked ? 'Remove' : 'Add'} ${name}`}
                      >
                        <Text style={{ color: theme.textPrimary, fontWeight: '700', fontSize: 12.5 }}>
                          {name}
                        </Text>
                      </Pressable>
                    )
                  })}
                </View>
                <Text style={{ color: theme.textMuted, ...TYPE.caption, marginTop: 6 }}>
                  {weekdays
                    ? `Due only on ${weekdays.map(d => WEEKDAY_NAMES[d]).join(' · ')} — pick all seven (or none) to follow the cadence.`
                    : 'Pick days to restrict this habit to them — great for “Mon · Wed · Fri” routines.'}
                </Text>
              </View>
            ) : null}

            <Label theme={theme}>Times per day</Label>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: SPACING.md,
                alignSelf: 'flex-start',
                borderWidth: 1.5,
                borderColor: theme.border,
                borderRadius: 14,
                padding: 4,
                backgroundColor: theme.bgSecondary
              }}
            >
              <Pressable
                onPress={() => changePerDay(perDay - 1)}
                disabled={perDay <= 1}
                style={{ width: 38, height: 38, borderRadius: 10, backgroundColor: theme.bgTertiary, alignItems: 'center', justifyContent: 'center', opacity: perDay <= 1 ? 0.35 : 1 }}
                accessibilityLabel="Fewer times per day"
                accessibilityRole="button"
              >
                <Text style={{ color: theme.textPrimary, fontSize: 20, fontWeight: '800' }}>−</Text>
              </Pressable>
              <View style={{ minWidth: 78, alignItems: 'center' }}>
                <Text style={{ color: theme.textPrimary, fontSize: 16, fontWeight: '800' }}>{perDay}× a day</Text>
              </View>
              <Pressable
                onPress={() => changePerDay(perDay + 1)}
                disabled={perDay >= 12}
                style={{ width: 38, height: 38, borderRadius: 10, backgroundColor: theme.bgTertiary, alignItems: 'center', justifyContent: 'center', opacity: perDay >= 12 ? 0.35 : 1 }}
                accessibilityLabel="More times per day"
                accessibilityRole="button"
              >
                <Text style={{ color: theme.textPrimary, fontSize: 20, fontWeight: '800' }}>＋</Text>
              </Pressable>
            </View>

            {/* 2026-10-22 fix: the picker renders for EVERY per-day count,
                including 1× — "every day, in the morning" is a first-class
                choice, not an Anytime-only default. At 1× the picker is a
                single "when does this usually happen?" row. */}
            <View>
              <Label theme={theme}>Best time of day{perDay > 1 ? ' — one choice per time' : ''}</Label>
              {slots.slice(0, perDay).map((slot, i) => (
                <View key={i} style={{ marginBottom: SPACING.md }}>
                  <Text style={{ color: theme.textSecondary, fontSize: 12.5, fontWeight: '800', marginBottom: 5 }}>
                    {perDay > 1 ? `${i + 1}. ` : ''}{slot ? TIME_OF_DAY_SLOTS.find(s => s.key === slot).label : 'Anytime'}
                  </Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
                    {SLOT_OPTIONS.map(opt => {
                      const selected = slot === opt.key
                      return (
                        <Pressable
                          key={String(opt.key)}
                          onPress={() => setSlotAt(i, opt.key)}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 5,
                            borderWidth: 1.5,
                            borderColor: selected ? opt.color : theme.border,
                            backgroundColor: selected ? opt.color + '38' : theme.bgSecondary,
                            borderRadius: 11,
                            paddingHorizontal: 11,
                            paddingVertical: 7
                          }}
                          accessibilityLabel={`Time ${i + 1} of ${perDay}: ${opt.label}`}
                          accessibilityRole="radio"
                          accessibilityState={{ selected }}
                        >
                          <Text style={{ fontSize: 13 }}>{opt.emoji}</Text>
                          <Text style={{ color: theme.textPrimary, fontWeight: '700', fontSize: 13 }}>
                            {opt.label}
                          </Text>
                        </Pressable>
                      )
                    })}
                  </View>
                </View>
              ))}
              <Text style={{ color: theme.textMuted, ...TYPE.caption }}>
                {perDay > 1
                  ? `Each pick gets its own check-in on the Today screen. Anytime occurrences sit in the Anytime section with a ×${perDay} progress.`
                  : 'Pick the part of the day this habit belongs to — or leave it as Anytime and check it off whenever it fits.'}
              </Text>
            </View>

            {/* --- v1.4.0 reading habit (book title + pages slider) --- */}
            <Label theme={theme}>Reading</Label>
            <View
              style={{
                borderWidth: 1.5,
                borderColor: theme.border,
                borderRadius: 14,
                padding: SPACING.md,
                backgroundColor: theme.bgSecondary
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.md }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: theme.textPrimary, fontSize: 14.5, fontWeight: '700' }}>
                    Track reading — pages slider &amp; book title
                  </Text>
                  <Text style={{ color: theme.textMuted, ...TYPE.caption, marginTop: 2 }}>
                    A 📖 button appears on Today — drag the pages slider to check in.
                  </Text>
                </View>
                <Switch
                  value={readingOn}
                  onValueChange={setReadingOn}
                  trackColor={{ true: theme.flowState, false: theme.rowFillSelected }}
                  thumbColor="#ffffff"
                  accessibilityLabel="Track reading with a pages slider"
                />
              </View>
              {readingOn ? (
                <View style={{ marginTop: SPACING.md }}>
                  <TextInput
                    style={{
                      borderWidth: 1,
                      borderColor: theme.border,
                      borderRadius: 10,
                      paddingHorizontal: SPACING.md,
                      paddingVertical: 8,
                      color: theme.textPrimary,
                      fontSize: 14,
                      fontWeight: '600',
                      backgroundColor: theme.bgPrimary
                    }}
                    value={bookTitle}
                    onChangeText={setBookTitle}
                    placeholder="Book title (e.g. Deep Work — stored with every session, ready for reports)"
                    placeholderTextColor={theme.textMuted}
                    maxLength={MAX_BOOK_TITLE_LEN}
                    accessibilityLabel="Book title"
                  />
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, marginTop: SPACING.sm }}>
                    <Text style={{ color: theme.textSecondary, fontSize: 12.5, fontWeight: '800' }}>
                      Daily page goal
                    </Text>
                    <TextInput
                      style={{
                        borderWidth: 1,
                        borderColor: theme.border,
                        borderRadius: 10,
                        width: 76,
                        paddingHorizontal: SPACING.sm,
                        paddingVertical: 6,
                        color: theme.textPrimary,
                        fontSize: 14,
                        fontWeight: '700',
                        backgroundColor: theme.bgPrimary
                      }}
                      value={dailyPages}
                      onChangeText={t => setDailyPages(t.replace(/[^0-9]/g, '').slice(0, 3))}
                      keyboardType="number-pad"
                      accessibilityLabel="Daily pages goal"
                    />
                  </View>
                </View>
              ) : null}
            </View>

            {/* --- v1.2.0 workout pack (the "pack habit") --- */}
            <Label theme={theme}>Workout</Label>
            <View
              style={{
                borderWidth: 1.5,
                borderColor: theme.border,
                borderRadius: 14,
                padding: SPACING.md,
                backgroundColor: theme.bgSecondary
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.md }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: theme.textPrimary, fontSize: 14.5, fontWeight: '700' }}>
                    Track exercises &amp; sets
                  </Text>
                  <Text style={{ color: theme.textMuted, ...TYPE.caption, marginTop: 2 }}>
                    A "Log workout" button appears on Today — with your last session pre-filled.
                  </Text>
                </View>
                <Switch
                  value={workoutOn}
                  onValueChange={setWorkoutOn}
                  trackColor={{ true: theme.flowState, false: theme.rowFillSelected }}
                  thumbColor="#ffffff"
                  accessibilityLabel="Track exercises and sets"
                />
              </View>
              {workoutOn ? (
                <View style={{ marginTop: SPACING.md }}>
                  <Text style={{ color: theme.textSecondary, fontSize: 12.5, fontWeight: '800', marginBottom: 6 }}>
                    Exercises in this pack
                  </Text>
                  {packExercises.map((name, i) => (
                    <View key={`pack-${i}`} style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, marginBottom: 6 }}>
                      <TextInput
                        style={{
                          flex: 1,
                          borderWidth: 1,
                          borderColor: theme.border,
                          borderRadius: 10,
                          paddingHorizontal: SPACING.md,
                          paddingVertical: 7,
                          color: theme.textPrimary,
                          fontSize: 14,
                          fontWeight: '600',
                          backgroundColor: theme.bgPrimary
                        }}
                        value={name}
                        onChangeText={t => setPackExercise(i, t)}
                        placeholder={`Exercise ${i + 1} (e.g. Pull-ups)`}
                        placeholderTextColor={theme.textMuted}
                        accessibilityLabel={`Pack exercise ${i + 1}`}
                      />
                      <Pressable
                        onPress={() => removePackExercise(i)}
                        hitSlop={8}
                        accessibilityLabel={`Remove exercise ${name || i + 1}`}
                        accessibilityRole="button"
                      >
                        <Icon name="close-circle-outline" size={21} color={theme.danger} />
                      </Pressable>
                    </View>
                  ))}
                  <Pressable
                    onPress={addPackExercise}
                    accessibilityLabel="Add exercise to pack"
                    accessibilityRole="button"
                    style={{
                      alignSelf: 'flex-start',
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 4,
                      paddingVertical: 5,
                      paddingHorizontal: 9,
                      borderRadius: 9,
                      backgroundColor: theme.rowFillSelected
                    }}
                  >
                    <Icon name="plus" size={16} color={theme.flowState} />
                    <Text style={{ color: theme.flowState, fontSize: 12.5, fontWeight: '700' }}>Add exercise</Text>
                  </Pressable>
                  <Text style={{ color: theme.textMuted, ...TYPE.caption, marginTop: 8 }}>
                    Weight is optional per set — calisthenics sets stay bodyweight; add load only when you use it (dip belt, vest, barbell).
                  </Text>
                </View>
              ) : null}
            </View>

            {/* --- per-habit reminder (2026-10-22 notification system) --- */}
            <Label theme={theme}>Reminder</Label>
            <View
              style={{
                borderWidth: 1.5,
                borderColor: theme.border,
                borderRadius: 14,
                padding: SPACING.md,
                backgroundColor: theme.bgSecondary
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.md }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: theme.textPrimary, fontSize: 14.5, fontWeight: '700' }}>
                    Remind me on due days
                  </Text>
                  <Text style={{ color: theme.textMuted, ...TYPE.caption, marginTop: 2 }}>
                    A local notification — works offline, never uses the internet.
                  </Text>
                </View>
                <Switch
                  value={reminderOn}
                  onValueChange={async value => {
                    setReminderOn(value)
                    if (value) {
                      const granted = await requestReminderPermission()
                      setReminderBlocked(!granted)
                    } else {
                      setReminderBlocked(false)
                    }
                  }}
                  trackColor={{ true: theme.flowState, false: theme.rowFillSelected }}
                  thumbColor="#ffffff"
                  accessibilityLabel="Remind me on due days"
                />
              </View>
              {reminderOn ? (
                <View style={{ marginTop: SPACING.md }}>
                  <Text style={{ color: theme.textSecondary, fontSize: 12.5, fontWeight: '800', marginBottom: 6 }}>
                    Remind at
                  </Text>
                  <TimeField
                    theme={theme}
                    value={reminderTime}
                    onChange={setReminderTime}
                    accessibilityLabel="Reminder time"
                  />
                  <Text style={{ color: theme.textSecondary, fontSize: 12.5, fontWeight: '800', marginTop: SPACING.sm, marginBottom: 6 }}>
                    Reminder message
                  </Text>
                  <TextInput
                    style={{
                      borderWidth: 1,
                      borderColor: theme.border,
                      borderRadius: 10,
                      paddingHorizontal: SPACING.md,
                      paddingVertical: 9,
                      color: theme.textPrimary,
                      fontSize: 14,
                      backgroundColor: theme.bgPrimary
                    }}
                    value={reminderMessage}
                    onChangeText={setReminderMessage}
                    placeholder="Leave empty for the default from Settings"
                    placeholderTextColor={theme.textMuted}
                    maxLength={140}
                    accessibilityLabel="Custom reminder message"
                  />
                  <Text style={{ color: theme.textMuted, ...TYPE.caption, marginTop: 6 }}>
                    Fires only on days this habit is due. Already checked off today? Today's reminder is skipped.
                  </Text>
                </View>
              ) : null}
              {reminderBlocked ? (
                <Text style={{ color: theme.danger, ...TYPE.caption, marginTop: SPACING.sm }}>
                  Android is blocking notifications for Habit Tracker — allow them in the phone's notification settings to get reminders.
                </Text>
              ) : null}
            </View>

            {/* --- v1.2.0 motivational nudge (the AFTER-the-due-time message) --- */}
            <Label theme={theme}>Motivational nudge</Label>
            <View
              style={{
                borderWidth: 1.5,
                borderColor: theme.border,
                borderRadius: 14,
                padding: SPACING.md,
                backgroundColor: theme.bgSecondary
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.md }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: theme.textPrimary, fontSize: 14.5, fontWeight: '700' }}>
                    Nudge me if it's still unchecked
                  </Text>
                  <Text style={{ color: theme.textMuted, ...TYPE.caption, marginTop: 2 }}>
                    A motivational message a while after the habit's due time — cancelled the moment you check it off.
                  </Text>
                </View>
                <Switch
                  value={nudgeOn}
                  onValueChange={async value => {
                    setNudgeOn(value)
                    if (value) {
                      const granted = await requestReminderPermission()
                      setReminderBlocked(!granted)
                    } else {
                      setReminderBlocked(false)
                    }
                  }}
                  trackColor={{ true: theme.flowState, false: theme.rowFillSelected }}
                  thumbColor="#ffffff"
                  accessibilityLabel="Nudge me if it's still unchecked"
                />
              </View>
              {nudgeOn ? (
                <View style={{ marginTop: SPACING.md }}>
                  <Text style={{ color: theme.textSecondary, fontSize: 12.5, fontWeight: '800', marginBottom: 6 }}>
                    How long after the due time?
                  </Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {NUDGE_DELAY_OPTIONS.map(d => {
                      const selected = nudgeDelay === d
                      return (
                        <Pressable
                          key={d}
                          onPress={() => setNudgeDelay(d)}
                          style={chipStyle(theme, selected)}
                          accessibilityRole="radio"
                          accessibilityState={{ selected }}
                          accessibilityLabel={`Nudge after ${d} minutes`}
                        >
                          <Text style={{ color: selected ? '#ffffff' : theme.textPrimary, fontWeight: '700', fontSize: 13 }}>
                            +{d < 60 ? ` ${d} min` : ` ${d / 60} h`}
                          </Text>
                        </Pressable>
                      )
                    })}
                  </View>
                  <Text style={{ color: theme.textSecondary, fontSize: 12.5, fontWeight: '800', marginTop: SPACING.md, marginBottom: 6 }}>
                    Your messages — one per line, a different one shows each time
                  </Text>
                  <TextInput
                    style={{
                      borderWidth: 1,
                      borderColor: theme.border,
                      borderRadius: 10,
                      paddingHorizontal: SPACING.md,
                      paddingVertical: 9,
                      color: theme.textPrimary,
                      fontSize: 14,
                      backgroundColor: theme.bgPrimary,
                      height: 88,
                      textAlignVertical: 'top'
                    }}
                    value={nudgeText}
                    onChangeText={setNudgeText}
                    placeholder={'e.g. “One page counts.”\n“Future you is watching.”'}
                    placeholderTextColor={theme.textMuted}
                    maxLength={NUDGE_MAX_MESSAGE_LEN * NUDGE_MAX_MESSAGES + NUDGE_MAX_MESSAGES}
                    multiline
                    accessibilityLabel="Custom nudge messages (one per line)"
                  />
                  <Text style={{ color: theme.textMuted, ...TYPE.caption, marginTop: 8 }}>
                    Each line becomes a message in the pool — one of yours is picked each day. Fires only on due days, only while unchecked, and never uses the internet.
                  </Text>
                </View>
              ) : null}
            </View>

            {/* preview */}
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: SPACING.sm,
                flexWrap: 'wrap',
                borderWidth: 1,
                borderStyle: 'dashed',
                borderColor: theme.border,
                borderRadius: 12,
                padding: SPACING.md,
                marginTop: SPACING.lg
              }}
            >
              <Text style={{ fontSize: 18 }}>{icon}</Text>
              <Text style={{ color: theme.textPrimary, fontWeight: '700', fontSize: 14 }}>
                {title.trim() || 'Your habit'}
              </Text>
              <Text style={{ color: theme.textMuted }}>·</Text>
              <Text style={{ color: theme.textSecondary, ...TYPE.caption }}>{previewCadence}</Text>
              <Text style={{ color: theme.textMuted }}>·</Text>
              <Text style={{ fontSize: 14 }}>{previewSlots}</Text>
            </View>

            {/* actions */}
            {saveError ? (
              <Text style={{ color: theme.danger, ...TYPE.caption, marginTop: SPACING.md }}>
                {saveError}
              </Text>
            ) : null}
            {!canSave ? (
              <Text style={{ color: theme.textMuted, ...TYPE.caption, marginTop: SPACING.md }}>
                Give the habit a name to save it.
              </Text>
            ) : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm, marginTop: SPACING.lg }}>
              <FilledButton theme={theme} label={isEdit ? 'Save changes' : 'Create habit'} onPress={handleSave} disabled={!canSave} />
              {isEdit && onArchive ? (
                <TextButton theme={theme} label={habit.archived ? 'Restore' : 'Archive'} onPress={() => { onArchive(habit); onClose() }} />
              ) : null}
              {isEdit && onDelete ? (
                <TextButton theme={theme} label="Delete" destructive onPress={() => { onDelete(habit); onClose() }} />
              ) : null}
              <TextButton theme={theme} label="Cancel" onPress={onClose} />
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  )
}

function chipStyle(theme, selected) {
  return {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1.5,
    borderColor: selected ? theme.flowState : theme.border,
    backgroundColor: selected ? theme.flowState : theme.bgSecondary,
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 7
  }
}
