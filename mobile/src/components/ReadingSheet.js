// ReadingSheet — the mobile reading logger (v1.4.0, request 2026-12-08:
// "for reading you get to use a slider where it determines how much pages
// you read"). The desktop twin is desktop/src/components/ReadingLogDialog.
// Opens from the Today screen's 📖 button on a reading habit (a habit
// carrying habit.reading = { bookTitle, dailyPages }):
//  - a big PAGES SLIDER — the check-in is dragging a number, not typing it;
//  - quick +5/+10/+25 chips and a "same as last time" chip;
//  - the book title rides into the completion (reading = { pages, book })
//    so future reports can group sessions by book;
//  - pre-filled from the LAST session; when today's occurrence already
//    carries a log, the slider seeds from THAT (edit mode — saving never
//    stacks a duplicate check-in);
//  - saving goes through actions.logReadingCompletion (add-or-edit
//    semantics identical to the desktop saveReadingLog).
//
// Pure reading math lives in @habit-tracker/core (reading.js); this file
// is presentation + store wiring only.

import React, { useMemo, useState } from 'react'
import { View, Text, Modal, ScrollView, Pressable, PanResponder } from 'react-native'
import {
  readingConfigOf,
  lastReadingLog,
  hasReadingLog,
  sanitizeReadingLog,
  READING_MAX_PAGES
} from '@habit-tracker/core'
import { logReadingCompletion } from '../actions.js'
import { workoutSavedTick } from '../haptics.js'
import { playCompletionChime } from '../celebrate.js'
import { RADIUS, SPACING, TYPE } from '../theme.js'
import { TextButton, FilledButton } from './ui.js'

const QUICK_STEPS = [5, 10, 25]

function withAlpha(hex, alpha) {
  if (typeof hex !== 'string' || hex[0] !== '#' || hex.length !== 7) return hex
  const r = parseInt(hex.slice(1, 3), 16)
  const g = parseInt(hex.slice(3, 5), 16)
  const b = parseInt(hex.slice(5, 7), 16)
  return `rgba(${r},${g},${b},${alpha})`
}

export function ReadingSheet({ theme, visible, habit, today, data, store, occ, onClose }) {
  const config = readingConfigOf(habit || {})
  const bookTitle = config ? config.bookTitle : ''
  const dailyGoal = config ? config.dailyPages : null
  const completions = (data && data.completions) || []

  // Today's existing log (edit mode), else the last session (prefill).
  const seed = useMemo(() => {
    const dayComps = completions.filter(c => c && c.habitId === habit.id && c.date === today)
    const todays = (occ && occ.slotKey
      ? dayComps.filter(c => c.slot === occ.slotKey)
      : dayComps.filter(c => !c.slot)
    ).filter(c => hasReadingLog(c))
    const fromToday = todays[todays.length - 1]
    if (fromToday) return { pages: sanitizeReadingLog(fromToday.reading).pages, isEdit: true }
    const last = lastReadingLog(completions, habit.id)
    return { pages: last ? last.pages : 20, isEdit: false }
  }, [completions, habit.id, today, occ])

  const [pages, setPages] = useState(seed.pages)
  const [saveError, setSaveError] = useState(null)
  // Reset local state whenever a different habit/occurrence opens.
  const [openKey, setOpenKey] = useState(`${habit.id}|${occ && occ.slotKey}`)
  const currentKey = `${habit.id}|${occ && occ.slotKey}`
  if (openKey !== currentKey) {
    setOpenKey(currentKey)
    setPages(seed.pages)
    setSaveError(null)
  }

  const sliderMax = useMemo(() => {
    const rough = Math.max(50, Math.ceil(seed.pages * 2 / 10) * 10, dailyGoal || 0)
    return Math.min(READING_MAX_PAGES, rough)
  }, [seed.pages, dailyGoal])

  const color = (habit && habit.color) || '#34d399'

  const handleSave = () => {
    store
      .mutate((d, now) =>
        logReadingCompletion(
          d,
          {
            habitId: habit.id,
            date: today,
            slot: occ && occ.slotKey ? occ.slotKey : null,
            reading: { pages, book: bookTitle }
          },
          now
        )
      )
      .then(() => {
        workoutSavedTick()
        // The completion chime — silent no-op when sound is off/unavailable.
        if ((data && data.settings && data.settings.completionSound) !== false) {
          playCompletionChime()
        }
        onClose()
      })
      .catch(e => {
        setSaveError((e && e.message) || 'Could not save — the write failed. Try again.')
      })
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: theme.scrim }}>
        <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel="Close reading log" />
        <View
          style={{
            maxHeight: '80%',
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
              <View
                style={{
                  width: 46,
                  height: 46,
                  borderRadius: 14,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: withAlpha(color, 0.22)
                }}
              >
                <Text style={{ fontSize: 24 }}>📖</Text>
              </View>
              <Text style={{ color: theme.textPrimary, fontSize: 18, fontWeight: '800', flex: 1 }}>
                {seed.isEdit ? 'Edit today’s reading' : 'Log reading'}
              </Text>
              <TextButton theme={theme} label="✕" onPress={onClose} />
            </View>

            {bookTitle ? (
              <Text style={{ color: theme.textSecondary, ...TYPE.secondary, marginBottom: SPACING.sm }}>
                📕 {bookTitle}
              </Text>
            ) : null}

            {/* the big number */}
            <View style={{ alignItems: 'center', paddingVertical: SPACING.md }} accessibilityLabel={`${pages} pages`}>
              <Text style={{ color, fontSize: 52, fontWeight: '800', letterSpacing: -1 }}>
                {pages}
              </Text>
              <Text style={{ color: theme.textSecondary, ...TYPE.caption }}>
                page{pages === 1 ? '' : 's'}{dailyGoal ? ` of your ${dailyGoal}-page goal` : ''}
              </Text>
            </View>

            {/* the slider — Android SeekBar under the hood; step 1 */}
            <View
              accessibilityRole="adjustable"
              accessibilityLabel="Pages read"
              style={{ marginHorizontal: SPACING.xs }}
            >
              <Slider
                minimumValue={1}
                maximumValue={sliderMax}
                step={1}
                value={pages}
                onValueChange={setPages}
                minimumTrackTintColor={color}
                maximumTrackTintColor={theme.rowFillSelected}
                thumbTintColor={color}
              />
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 }}>
                <Text style={{ color: theme.textMuted, ...TYPE.caption }}>1</Text>
                <Text style={{ color: theme.textMuted, ...TYPE.caption }}>{sliderMax}</Text>
              </View>
            </View>

            {/* quick chips */}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm, marginTop: SPACING.md }}>
              {QUICK_STEPS.map(step => (
                <Pressable
                  key={step}
                  onPress={() => setPages(p => Math.min(sliderMax, p + step))}
                  style={{
                    borderWidth: 1.5,
                    borderColor: theme.border,
                    backgroundColor: theme.bgSecondary,
                    borderRadius: 999,
                    paddingHorizontal: 14,
                    paddingVertical: 8
                  }}
                  accessibilityLabel={`Add ${step} pages`}
                  accessibilityRole="button"
                >
                  <Text style={{ color: theme.textPrimary, fontWeight: '700', fontSize: 13 }}>+{step}</Text>
                </Pressable>
              ))}
              {lastReadingLog(completions, habit.id) ? (
                <Pressable
                  onPress={() => setPages(lastReadingLog(completions, habit.id).pages)}
                  style={{
                    borderWidth: 1.5,
                    borderColor: theme.border,
                    backgroundColor: theme.bgSecondary,
                    borderRadius: 999,
                    paddingHorizontal: 14,
                    paddingVertical: 8
                  }}
                  accessibilityLabel={`Same as last time, ${lastReadingLog(completions, habit.id).pages} pages`}
                  accessibilityRole="button"
                >
                  <Text style={{ color: theme.textPrimary, fontWeight: '700', fontSize: 13 }}>
                    ↻ {lastReadingLog(completions, habit.id).pages} like last time
                  </Text>
                </Pressable>
              ) : null}
            </View>

            <Text style={{ color: theme.textMuted, ...TYPE.caption, marginTop: SPACING.md }}>
              Saving also checks the habit off for today. The book title travels with the log, so
              future reports can group your reading by book.
            </Text>

            {saveError ? (
              <Text style={{ color: theme.danger, ...TYPE.caption, marginTop: SPACING.md }}>
                {saveError}
              </Text>
            ) : null}

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm, marginTop: SPACING.lg }}>
              <FilledButton
                theme={theme}
                label="Save & check off"
                icon="check"
                onPress={handleSave}
              />
              <TextButton theme={theme} label="Cancel" onPress={onClose} />
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  )
}

// Slider — a minimal dependency-free slider (RN's community slider is
// not a dependency of this app and adding one for a single control is not
// worth it). Tap or drag anywhere on the track; exposes the classic Slider
// props used above.
function Slider({ minimumValue, maximumValue, step, value, onValueChange, minimumTrackTintColor, maximumTrackTintColor, thumbTintColor }) {
  const widthRef = React.useRef(0)
  const clamp = v => Math.max(minimumValue, Math.min(maximumValue, Math.round(v / step) * step))
  const pan = React.useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => {
        const ratio = e.nativeEvent.locationX / Math.max(1, widthRef.current)
        onValueChange(clamp(minimumValue + ratio * (maximumValue - minimumValue)))
      },
      onPanResponderMove: (e) => {
        const ratio = Math.max(0, Math.min(1, e.nativeEvent.locationX / Math.max(1, widthRef.current)))
        onValueChange(clamp(minimumValue + ratio * (maximumValue - minimumValue)))
      }
    })
  ).current

  const ratio = (value - minimumValue) / Math.max(1, maximumValue - minimumValue)
  return (
    <View
      {...pan.panHandlers}
      onLayout={e => { widthRef.current = e.nativeEvent.layout.width }}
      style={{ height: 36, justifyContent: 'center' }}
      accessibilityRole="adjustable"
    >
      <View
        style={{
          height: 8,
          borderRadius: 4,
          backgroundColor: maximumTrackTintColor,
          overflow: 'hidden'
        }}
      >
        <View
          style={{
            width: `${ratio * 100}%`,
            height: '100%',
            backgroundColor: minimumTrackTintColor
          }}
        />
      </View>
      <View
        style={{
          position: 'absolute',
          left: `${ratio * 100}%`,
          marginLeft: -12,
          width: 24,
          height: 24,
          borderRadius: 12,
          backgroundColor: thumbTintColor
        }}
      />
    </View>
  )
}
