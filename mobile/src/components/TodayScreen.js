// TodayScreen — the mobile port of desktop TodayView, the app's main page:
// everything due TODAY grouped by the part of the day it belongs to.
// A habit set to "twice a day, morning + evening" (brushing teeth) shows one
// row per occurrence in its time section, each with its own check circle.
// Habits without a preferred time live in "Anytime".
//
// Every write goes through store.mutate → rebase → verified SAF write, and
// every number comes from @habit-tracker/core over the same habit.json the
// desktop renders — byte-identical parity.

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { View, Text, ScrollView, Pressable, RefreshControl, StyleSheet, Animated } from 'react-native'
import { MaterialCommunityIcons as Icon } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import {
  indexCompletions,
  evaluateHabitStatus,
  calculateStreak,
  describeFrequency,
  resolveTimesOfDay,
  slotForHour,
  systemFrequencies,
  isWorkoutHabit,
  hasWorkoutLog,
  isReadingHabit,
  readingConfigOf,
  isPostponedOn,
  resolveDayEndTime,
  isDayEndExtension,
  TIME_OF_DAY_SLOTS
} from '@habit-tracker/core'
import { toggleHabitCompletion, postponeHabit as postponeAction, unpostponeHabit as unpostponeAction, frequencyFor } from '../actions.js'
import { useToday } from '../hooks/useToday.js'
import { checkInTick } from '../haptics.js'
import { playCompletionChime, POP_SPRING } from '../celebrate.js'
import { SPACING, TYPE } from '../theme.js'
import { GlassCard, FilledButton, Snackbar } from './ui.js'
import { WorkoutSheet } from './WorkoutSheet.js'
import { ReadingSheet } from './ReadingSheet.js'

// Fallback cadence for habits with a broken frequency reference (desktop
// TodayView parity — legacy files get working rows, never dead check rows).
const FALLBACK_FREQUENCY = systemFrequencies().find(f => f.key === 'daily')

// Time-of-day sections with Material icon names (audit: every name exists in
// the material-community glyphmap).
const SLOT_ICONS = {
  morning: 'weather-sunset-up',
  afternoon: 'white-balance-sunny',
  evening: 'weather-sunset',
  night: 'weather-night'
}

function greetingFor(hour) {
  if (hour < 5) return 'Still up? 🌙'
  if (hour < 12) return 'Good morning ☀️'
  if (hour < 17) return 'Good afternoon 🌤️'
  if (hour < 22) return 'Good evening 🌆'
  return 'Good night 🌙'
}

function last7Days(today) {
  const out = []
  const [y, m, d] = today.split('-').map(Number)
  for (let back = 6; back >= 0; back--) {
    const dt = new Date(Date.UTC(y, m - 1, d - back))
    const p = n => String(n).padStart(2, '0')
    out.push(`${dt.getUTCFullYear()}-${p(dt.getUTCMonth() + 1)}-${p(dt.getUTCDate())}`)
  }
  return out
}

// Circular progress ring built from rotated segment Views — no svg library
// needed. 36 segments of 10° each; active segments carry the accent color.
export function ProgressRing({ size = 84, stroke = 9, progress = 0, color, track, label, sub }) {
  const SEG = 36
  const segs = []
  for (let i = 0; i < SEG; i++) {
    const active = i / SEG < progress
    segs.push(
      <View
        key={i}
        style={{ position: 'absolute', width: size, height: size, transform: [{ rotate: `${i * (360 / SEG)}deg` }] }}
      >
        <View
          style={{
            position: 'absolute',
            top: 0,
            left: size / 2 - stroke / 2,
            width: stroke,
            height: stroke,
            borderRadius: stroke / 2,
            backgroundColor: active ? color : track
          }}
        />
      </View>
    )
  }
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {segs}
      <View style={{ alignItems: 'center' }}>
        <Text style={{ color, fontSize: size * 0.24, fontWeight: '800', letterSpacing: -0.5 }}>
          {label}
        </Text>
        {sub ? (
          <Text style={{ fontSize: size * 0.1, fontWeight: '600', color: track, marginTop: 1, letterSpacing: 0.4 }}>
            {sub}
          </Text>
        ) : null}
      </View>
    </View>
  )
}

// The 7-day dot strip under each habit (desktop .dot-grid parity).
function WeekDots({ counts, color }) {
  return (
    <View style={{ flexDirection: 'row', gap: 3 }}>
      {counts.map((n, i) => (
        <View
          key={i}
          style={{
            width: 12,
            height: 12,
            borderRadius: 4,
            backgroundColor: n > 1 ? color : n === 1 ? withAlpha(color, 0.6) : 'rgba(128,128,128,0.18)'
          }}
        />
      ))}
    </View>
  )
}

function withAlpha(hex, alpha) {
  if (typeof hex !== 'string' || hex[0] !== '#' || hex.length !== 7) return hex
  const r = parseInt(hex.slice(1, 3), 16)
  const g = parseInt(hex.slice(3, 5), 16)
  const b = parseInt(hex.slice(5, 7), 16)
  return `rgba(${r},${g},${b},${alpha})`
}

// One checkable occurrence of a habit today (desktop OccurrenceRow parity).
// Workout habits (v1.2.0) additionally carry a "Log workout" dumbbell and
// reading habits (v1.4.0) a 📖 book button — both open their logger instead
// of a bare check-in. A ⏭ button postpones the habit for the next day
// (request 2026-12-08). The check circle POPS via Animated.spring the
// moment it turns done (completion feedback — desktop .just-done parity).
function OccurrenceRow({ theme, occ, onToggle, onEdit, onLogWorkout, onLogReading, onPostpone }) {
  const { habit, kind, slotKey, done, count, doneCount, dayDone, status } = occ
  const color = habit.color || '#34d399'
  const cadence = describeFrequency(occ.frequency, habit)
  const streak = occ.streak || 0
  const slotMeta = slotKey ? TIME_OF_DAY_SLOTS.find(s => s.key === slotKey) : null
  const label = slotMeta ? slotMeta.label : 'check'
  const workout = kind !== 'resting' && kind !== 'postponed' && isWorkoutHabit(habit)
  const logged = workout && occ.loggedToday
  const reading = kind !== 'resting' && kind !== 'postponed' && isReadingHabit(habit)
  const description = habit.description && String(habit.description).trim()
    ? String(habit.description).trim()
    : null
  const book = reading ? readingConfigOf(habit) : null

  // The satisfying pop: scale-bounce the circle when done flips true.
  const pop = useRef(new Animated.Value(1)).current
  const prevDone = useRef(done)
  useEffect(() => {
    if (done && !prevDone.current) {
      Animated.sequence([
        Animated.spring(pop, { toValue: 1.3, ...POP_SPRING, useNativeDriver: true }),
        Animated.spring(pop, { toValue: 1, ...POP_SPRING, useNativeDriver: true })
      ]).start()
    }
    prevDone.current = done
  }, [done, pop])

  let progressChip = null
  if (kind === 'resting') progressChip = '· resting today'
  else if (kind === 'postponed') progressChip = '· postponed to the next day'
  else if (kind === 'multi' && count > 1) progressChip = `· ${doneCount}/${count} anytime`
  else if (kind === 'slot' && status && status.perDay > 1) progressChip = `· ${dayDone}/${status.perDay} today`
  else if (status && status.goal > 1) progressChip = `· ${status.done}/${status.goal} this period`

  return (
    <GlassCard theme={theme} style={{ padding: SPACING.md, marginBottom: SPACING.sm, opacity: done ? 0.62 : 1 }}>
      <Pressable style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.md }} onPress={onEdit} android_ripple={{ color: theme.ripple }}>
        <View
          style={{
            width: 44,
            height: 44,
            borderRadius: 14,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: withAlpha(color, 0.22)
          }}
        >
          <Text style={{ fontSize: 24 }}>{habit.icon || '⭐'}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <Text
              numberOfLines={1}
              style={{
                color: theme.textPrimary,
                fontSize: 15.5,
                fontWeight: '700',
                textDecorationLine: done ? 'line-through' : 'none'
              }}
            >
              {habit.title}
            </Text>
            {streak > 0 ? (
              <View style={{ backgroundColor: theme.rowFill, borderRadius: 999, paddingHorizontal: 7, paddingVertical: 1 }}>
                <Text style={{ fontSize: 11, fontWeight: '700', color: streak >= 7 ? '#f97316' : theme.textSecondary }}>
                  🔥 {streak}
                </Text>
              </View>
            ) : null}
          </View>
          {description ? (
            <Text style={{ color: theme.textMuted, fontSize: 11.5, marginTop: 1 }} numberOfLines={1}>
              {description}
            </Text>
          ) : null}
          <Text style={{ color: theme.textSecondary, fontSize: 12.5, marginTop: 2 }} numberOfLines={1}>
            {cadence}{book && book.bookTitle ? ` · 📖 ${book.bookTitle}` : ''}{progressChip ? ` ${progressChip}` : ''}
          </Text>
        </View>
        {occ.weekCounts && occ.weekCounts.length === 7 && kind !== 'resting' ? (
          <WeekDots counts={occ.weekCounts} color={color} />
        ) : null}
        {workout && onLogWorkout ? (
          <Pressable
            onPress={onLogWorkout}
            android_ripple={{ color: theme.ripple, borderless: true, radius: 22 }}
            hitSlop={6}
            accessibilityLabel={`Log workout for ${habit.title}`}
            accessibilityRole="button"
            style={{
              width: 38,
              height: 38,
              borderRadius: 12,
              borderWidth: 1.5,
              borderColor: logged ? color : theme.border,
              backgroundColor: logged ? withAlpha(color, 0.18) : theme.bgSecondary,
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            <Icon
              name="dumbbell"
              size={18}
              color={logged ? color : theme.textSecondary}
            />
          </Pressable>
        ) : null}
        {reading && onLogReading ? (
          <Pressable
            onPress={onLogReading}
            android_ripple={{ color: theme.ripple, borderless: true, radius: 22 }}
            hitSlop={6}
            accessibilityLabel={`Log reading for ${habit.title}`}
            accessibilityRole="button"
            style={{
              width: 38,
              height: 38,
              borderRadius: 12,
              borderWidth: 1.5,
              borderColor: occ.readingLogged ? color : theme.border,
              backgroundColor: occ.readingLogged ? withAlpha(color, 0.18) : theme.bgSecondary,
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            <Text style={{ fontSize: 16 }}>📖</Text>
          </Pressable>
        ) : null}
        {onPostpone && kind !== 'resting' && kind !== 'postponed' && !done ? (
          <Pressable
            onPress={onPostpone}
            android_ripple={{ color: theme.ripple, borderless: true, radius: 22 }}
            hitSlop={6}
            accessibilityLabel={`Postpone ${habit.title} to the next day`}
            accessibilityRole="button"
            style={{
              width: 38,
              height: 38,
              borderRadius: 12,
              borderWidth: 1.5,
              borderColor: theme.border,
              backgroundColor: theme.bgSecondary,
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            <Icon name="skip-next" size={17} color={theme.textSecondary} />
          </Pressable>
        ) : null}
        {kind === 'postponed' && onPostpone ? (
          <Pressable
            onPress={onPostpone}
            android_ripple={{ color: theme.ripple, borderless: true, radius: 22 }}
            hitSlop={6}
            accessibilityLabel={`Undo postponing ${habit.title}`}
            accessibilityRole="button"
            style={{
              borderRadius: 12,
              borderWidth: 1.5,
              borderColor: theme.border,
              backgroundColor: theme.bgSecondary,
              paddingHorizontal: 10,
              height: 38,
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            <Text style={{ color: theme.textSecondary, fontWeight: '700', fontSize: 12 }}>↩︎ undo</Text>
          </Pressable>
        ) : null}
        <Pressable
          onPress={onToggle}
          android_ripple={{ color, borderless: true, radius: 26 }}
          hitSlop={6}
          accessibilityLabel={`${done ? 'Undo' : 'Check'} ${habit.title}${slotKey ? ` (${label})` : ''}`}
          accessibilityRole="button"
          accessibilityState={{ checked: !!done }}
          style={{ alignItems: 'center', gap: 2 }}
        >
          <Animated.View
            style={{
              width: 38,
              height: 38,
              borderRadius: 19,
              borderWidth: 2.5,
              borderColor: done ? color : theme.border,
              backgroundColor: done ? color : theme.bgSecondary,
              alignItems: 'center',
              justifyContent: 'center',
              transform: [{ scale: pop }]
            }}
          >
            <Icon
              name={done ? 'check' : (slotKey ? (SLOT_ICONS[slotKey] || 'check') : 'check')}
              size={done ? 21 : 18}
              color={done ? '#ffffff' : theme.textSecondary}
            />
          </Animated.View>
          <Text style={{ fontSize: 10, fontWeight: '700', color: done ? color : theme.textMuted, letterSpacing: 0.2 }}>
            {slotKey ? label.toLowerCase() : 'check'}
          </Text>
        </Pressable>
      </Pressable>
    </GlassCard>
  )
}

export function TodayScreen({ theme, state, store, refreshing, onRefresh, onAddHabit, onEditHabit }) {
  const data = state.data
  // Top safe-area inset: with edge-to-edge the app paints under the status
  // bar (clock / battery / signal icons). Every other screen clears it via
  // its TopAppBar; Today has no bar, so its content must clear it here —
  // the user-reported fix (2026-10-22): the hero stats card sat underneath
  // the system status symbols. The inset is exactly the status-bar height,
  // plus the regular screen padding below it.
  const insets = useSafeAreaInsets()
  // LOCAL calendar date — completions are stored under this convention
  // (SCHEMA.md). useToday re-checks on a slow interval (and on app foreground
  // — Android suspends timers while backgrounded) so the screen rolls to the
  // new day instead of rendering yesterday forever. Since 2026-12-08 the
  // date honors the DAY-END TIME (settings.dayEndTime, default 02:00): a
  // 00:45 check-in still counts for the evening that just ended.
  const today = useToday(data && data.settings)
  const nowHour = new Date().getHours()
  const currentSlot = slotForHour(nowHour)
  const [showResting, setShowResting] = useState(false)
  // The workout logger (v1.2.0): the occurrence whose session is being
  // logged. null = closed.
  const [workoutOcc, setWorkoutOcc] = useState(null)
  // The reading logger (v1.4.0): same pattern for reading habits.
  const [readingOcc, setReadingOcc] = useState(null)
  // A failed check-in write must never be silent: the tap visibly did
  // nothing before, with no hint that the data was never saved.
  const [snack, setSnack] = useState('')
  // Completion feedback (request 2026-12-08): the chime plays when a
  // check-in ADDS a completion (gated by the sound setting).
  const soundOn = (data && data.settings && data.settings.completionSound) !== false

  const completionsByHabit = useMemo(
    () => indexCompletions(data.completions || []),
    [data.completions]
  )
  const weekStartsOn = (data.settings && data.settings.weekStartsOn) ?? 1

  // Per-habit derived data for today (desktop habitsToday parity).
  const habitsToday = useMemo(() => {
    const week = last7Days(today)
    const list = (data.habits || []).filter(h => !h.archived)
    return list.map(habit => {
      const frequency = frequencyFor(data, habit) || FALLBACK_FREQUENCY
      const status = evaluateHabitStatus(habit, frequency, completionsByHabit, today, weekStartsOn)
      const slots = resolveTimesOfDay(habit, frequency)
      const streak = calculateStreak(habit, frequency, completionsByHabit, today, weekStartsOn)
      const byDate = {}
      for (const c of completionsByHabit[habit.id] || []) {
        byDate[c.date] = (byDate[c.date] || 0) + 1
      }
      return { habit, frequency, status, slots, streak, weekCounts: week.map(d => byDate[d] || 0) }
    })
  }, [data, completionsByHabit, today, weekStartsOn])

  // Bucket habits into today sections (desktop sections parity). Postponed
  // habits get their own bucket with an undo (request 2026-12-08).
  const sections = useMemo(() => {
    const byKey = {}
    for (const s of TIME_OF_DAY_SLOTS) byKey[s.key] = []
    const anytime = []
    const resting = []
    const postponed = []
    for (const item of habitsToday) {
      const { habit, frequency, status, slots, streak, weekCounts } = item
      if (!status.scheduled) {
        if (status.postponed) {
          postponed.push({ ...item, kind: 'postponed', slotKey: null, done: false, doneCount: 0, count: 1 })
          continue
        }
        if (status.goal <= 1 || status.remaining <= 0) {
          resting.push(item)
          continue
        }
      }
      const dayComps = (completionsByHabit[habit.id] || []).filter(c => c.date === today)
      const slotlessDone = dayComps.filter(c => !c.slot).length
      const dayDone = dayComps.length
      const loggedToday = dayComps.some(c => hasWorkoutLog(c))
      const readingLogged = dayComps.some(c => c.reading)
      const slotKeys = slots.filter(k => k)
      const anytimeCount = status.perDay - slotKeys.length
      for (const key of slotKeys) {
        const s = status.slots.find(x => x.key === key) || { key, done: 0, satisfied: false }
        byKey[key].push({
          ...item,
          kind: 'slot',
          slotKey: key,
          count: 1,
          dayDone,
          done: s.satisfied,
          doneCount: s.done,
          loggedToday,
          readingLogged
        })
      }
      if (anytimeCount > 0) {
        anytime.push({
          ...item,
          kind: 'multi',
          slotKey: null,
          count: anytimeCount,
          done: slotlessDone >= anytimeCount,
          doneCount: slotlessDone,
          dayDone,
          loggedToday,
          readingLogged
        })
      }
    }
    return { byKey, anytime, resting, postponed }
  }, [habitsToday, completionsByHabit, today])

  const progress = useMemo(() => {
    let total = 0
    let done = 0
    for (const key of Object.keys(sections.byKey)) {
      for (const occ of sections.byKey[key]) {
        total++
        if (occ.done) done++
      }
    }
    for (const occ of sections.anytime) {
      total++
      if (occ.done) done++
    }
    return { total, done }
  }, [sections])

  const toggle = (occ) => {
    // v1.2.0 haptic tick — instant confirmation the tap registered (the
    // verified SAF write lands underneath ~1–2 s later). v1.4.0: the
    // completion chime joins it when a check-in is ADDED (never on undo).
    const adding = !occ.done
    checkInTick()
    if (adding && soundOn) playCompletionChime()
    store.mutate((d, now) =>
      toggleHabitCompletion(
        d,
        occ.kind === 'slot'
          ? { habitId: occ.habit.id, date: today, slot: occ.slotKey }
          : occ.kind === 'resting' || occ.kind === 'postponed'
            ? { habitId: occ.habit.id, date: today, slot: null, count: 999999 }
            : { habitId: occ.habit.id, date: today, slot: null, count: occ.count },
        now
      )
    ).catch(() => setSnack('Check-in could not be saved — try again.'))
  }

  // v1.4.0 — postpone for the next day (request 2026-12-08): the day
  // becomes not-due (no streak hit, no reminders) and the row moves to
  // the postponed bucket with an undo. Both write through the shared
  // actions so desktop and Android persist identical data.
  const togglePostpone = (habit) => {
    const action = isPostponedOn(habit, today) ? unpostponeAction : postponeAction
    store
      .mutate((d, now) => action(d, habit.id, today, now))
      .catch(() => setSnack('Could not save — try again.'))
  }

  const pct = progress.total ? Math.round((progress.done / progress.total) * 100) : 0
  // The hero shows the EFFECTIVE day (which may be yesterday's calendar
  // date while the clock sits inside the day-end extension window).
  const dayName = new Date(`${today}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
  const dayEnd = resolveDayEndTime(data && data.settings)
  const inDayEndTail = isDayEndExtension(new Date(), dayEnd)
  const accent = theme.flowState

  if ((data.habits || []).filter(h => !h.archived).length === 0) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: SPACING.xl }}>
        <Text style={{ fontSize: 52, marginBottom: SPACING.md }}>🌱</Text>
        <Text style={{ color: theme.textPrimary, fontSize: 19, fontWeight: '800' }}>Nothing tracked yet</Text>
        <Text style={{ color: theme.textSecondary, ...TYPE.secondary, marginTop: 4, textAlign: 'center' }}>
          Create your first habit and start building your routine.
        </Text>
        {/* A centered call-to-action button — NOT the floating FAB: the FAB
            is position:absolute bottom:24, which sat ON TOP of the bottom
            navigation bar in this state. */}
        <View style={{ marginTop: SPACING.lg }}>
          <FilledButton theme={theme} label="New habit" icon="plus" onPress={onAddHabit} />
        </View>
      </View>
    )
  }

  const sectionList = [
    ...TIME_OF_DAY_SLOTS.map(s => ({ ...s, occs: sections.byKey[s.key] })),
    { key: 'anytime', label: 'Anytime', icon: '⏰', hint: 'whenever it fits', occs: sections.anytime }
  ]

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        contentContainerStyle={{
          padding: SPACING.md,
          paddingTop: insets.top + SPACING.md,
          paddingBottom: 110
        }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.textSecondary} />
        }
      >
        {/* hero — the date / done-count / percentage card. Sits BELOW the
            status bar thanks to the paddingTop above (2026-10-22 fix: it used
            to render underneath the phone's clock/battery/signal icons). */}
        <GlassCard theme={theme} style={{ padding: SPACING.lg, marginBottom: SPACING.md, flexDirection: 'row', alignItems: 'center', gap: SPACING.lg }}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: theme.textPrimary, fontSize: 22, fontWeight: '800', letterSpacing: -0.3 }}>
              {greetingFor(nowHour)}
            </Text>
            <Text style={{ color: theme.textSecondary, ...TYPE.secondary, marginTop: 2 }}>{dayName}</Text>
            {inDayEndTail ? (
              <Text style={{ color: theme.textMuted, ...TYPE.caption, marginTop: 1 }}>
                🌙 still counting for this day — the new one starts at {dayEnd}
              </Text>
            ) : null}
            <Text style={{ color: theme.textPrimary, fontSize: 13.5, fontWeight: '700', marginTop: SPACING.sm }}>
              <Text style={{ color: accent }}>{progress.done}</Text> of {progress.total} done today
            </Text>
          </View>
          <ProgressRing
            size={84}
            progress={progress.total ? progress.done / progress.total : 0}
            color={accent}
            track={theme.rowFillSelected}
            label={`${pct}%`}
            sub="today"
          />
        </GlassCard>

        {sectionList.map(section => {
          if (!section.occs.length) return null
          const isNow = section.key !== 'anytime' && section.key === currentSlot
          const doneCount = section.occs.filter(o => o.done).length
          return (
            <View key={section.key} style={{ marginBottom: SPACING.md }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, paddingVertical: SPACING.sm, paddingHorizontal: SPACING.xs }}>
                <Text style={{ fontSize: 18 }}>{section.icon}</Text>
                <Text style={{ color: theme.textPrimary, fontSize: 15, fontWeight: '800', letterSpacing: -0.2 }}>
                  {section.label}
                </Text>
                {isNow ? (
                  <Text style={{ color: accent, fontSize: 12, fontWeight: '700' }}>· now</Text>
                ) : null}
                <View style={{ marginLeft: 'auto', backgroundColor: theme.rowFill, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 2 }}>
                  <Text style={{ color: theme.textSecondary, fontSize: 11.5, fontWeight: '700' }}>
                    {doneCount}/{section.occs.length}
                  </Text>
                </View>
              </View>
              {section.occs.map((occ, i) => (
                <OccurrenceRow
                  key={`${occ.habit.id}-${occ.slotKey || 'any'}-${i}`}
                  theme={theme}
                  occ={occ}
                  onToggle={() => toggle(occ)}
                  onEdit={() => onEditHabit(occ.habit)}
                  onLogWorkout={() => setWorkoutOcc(occ)}
                  onLogReading={() => setReadingOcc(occ)}
                  onPostpone={() => togglePostpone(occ.habit)}
                />
              ))}
            </View>
          )
        })}

        {/* v1.4.0 — habits postponed for today (request 2026-12-08) */}
        {sections.postponed.length > 0 ? (
          <View style={{ marginBottom: SPACING.md }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, paddingVertical: SPACING.sm, paddingHorizontal: SPACING.xs }}>
              <Text style={{ fontSize: 18 }}>⏭️</Text>
              <Text style={{ color: theme.textPrimary, fontSize: 15, fontWeight: '800', letterSpacing: -0.2 }}>
                Postponed to the next day
              </Text>
              <View style={{ marginLeft: 'auto', backgroundColor: theme.rowFill, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 2 }}>
                <Text style={{ color: theme.textSecondary, fontSize: 11.5, fontWeight: '700' }}>
                  {sections.postponed.length}
                </Text>
              </View>
            </View>
            {sections.postponed.map(occ => (
              <OccurrenceRow
                key={`post-${occ.habit.id}`}
                theme={theme}
                occ={occ}
                onToggle={() => toggle(occ)}
                onEdit={() => onEditHabit(occ.habit)}
                onLogWorkout={null}
                onLogReading={null}
                onPostpone={() => togglePostpone(occ.habit)}
              />
            ))}
          </View>
        ) : null}

        {sections.resting.length > 0 && (
          <Pressable
            onPress={() => setShowResting(v => !v)}
            style={{ alignItems: 'center', padding: SPACING.md, marginTop: SPACING.xs }}
            accessibilityRole="button"
            accessibilityLabel="Toggle resting habits"
          >
            <Text style={{ color: theme.textSecondary, fontSize: 13, fontWeight: '700' }}>
              {showResting ? '▾' : '▸'} {sections.resting.length} habit{sections.resting.length > 1 ? 's' : ''} resting today
            </Text>
          </Pressable>
        )}
        {showResting && sections.resting.map(item => (
          <OccurrenceRow
            key={`rest-${item.habit.id}`}
            theme={theme}
            occ={{ ...item, kind: 'resting', slotKey: null, done: false, doneCount: 0, count: 1 }}
            onToggle={() => toggle({ ...item, kind: 'resting' })}
            onEdit={() => onEditHabit(item.habit)}
          />
        ))}
      </ScrollView>

      {/* The floating "New habit" FAB was REMOVED here (user request
          2026-10-22: it clogged the view over the habit list). Creating a
          habit lives on the Habits tab (its header button) and in the
          empty-state below. The Snackbar is not floating UI — it only
          appears for a few seconds after a failed check-in write. */}
      <Snackbar theme={theme} message={snack} onDone={() => setSnack('')} />

      {/* v1.2.0 — the workout set logger (opens from the dumbbell button) */}
      {workoutOcc ? (
        <WorkoutSheet
          theme={theme}
          visible
          habit={workoutOcc.habit}
          today={today}
          data={data}
          store={store}
          occ={workoutOcc}
          onClose={() => setWorkoutOcc(null)}
        />
      ) : null}
    </View>
  )
}
