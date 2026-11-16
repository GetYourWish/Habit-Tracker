// WorkoutSheet — the mobile workout logger (v1.2.0 strength/calisthenics
// model). Opens from the Today screen's "Log workout" button on a workout
// habit (a habit carrying a pack: habit.workout.exercises).
//
// The sheet edits ONE SESSION as a draft of core's shape
//   [ { exercise: 'Push-ups', sets: [{ reps, weight? }] }, … ]
//  - pre-filled from the pack, with reps/weight seeded from the LAST logged
//    session (beat-your-last-time by default);
//  - when today's occurrence already carries a log, the draft seeds from
//    THAT instead (the sheet edits today's session, it never stacks a
//    second check-in);
//  - weight is OPTIONAL — calisthenics sets are bodyweight and leave it
//    blank; the unit label comes from Settings (kg / lb);
//  - saving writes a completion carrying `sets` through
//    actions.logWorkoutCompletion (add-or-edit semantics), so checking off
//    and logging are the same check-in.
//
// Pure set-log math lives in @habit-tracker/core (workouts.js); this file
// is presentation + store wiring only.

import React, { useMemo, useState } from 'react'
import { View, Text, TextInput, Modal, ScrollView, Pressable } from 'react-native'
import { MaterialCommunityIcons as Icon } from '@expo/vector-icons'
import {
  draftWorkoutSession,
  draftToSets,
  lastWorkoutLog,
  summarizeWorkout,
  workoutPackOf,
  DEFAULT_UNIT
} from '@habit-tracker/core'
import { logWorkoutCompletion } from '../actions.js'
import { workoutSavedTick } from '../haptics.js'
import { RADIUS, SPACING, TYPE } from '../theme.js'
import { TextButton, FilledButton } from './ui.js'

// Build the editable draft for one session. Priority: today's existing log
// (edit mode) → pack + last session's numbers (prefill) → pack with blanks.
function buildDraft(habit, today, completions, occ) {
  const dayComps = (completions || [])
    .filter(c => c && c.habitId === habit.id && c.date === today)
  const todays = (occ && occ.slotKey
    ? dayComps.filter(c => c.slot === occ.slotKey)
    : dayComps.filter(c => !c.slot)
  ).filter(c => Array.isArray(c.sets) && c.sets.length)

  const fromToday = todays[todays.length - 1]
  if (fromToday) {
    // Edit today's log: exercise order as logged, values as strings.
    const byName = []
    for (const s of fromToday.sets) {
      const name = String(s.exercise || '').trim()
      if (!name) continue
      let block = byName.find(b => b.exercise === name)
      if (!block) {
        block = { exercise: name, sets: [] }
        byName.push(block)
      }
      block.sets.push({
        reps: s.reps == null ? '' : String(s.reps),
        weight: s.weight == null || s.weight === '' ? '' : String(s.weight)
      })
    }
    if (byName.length) return byName
  }

  const last = lastWorkoutLog(completions || [], habit.id)
  const seeded = draftWorkoutSession(habit, last)
  return seeded.map(b => ({
    exercise: b.exercise,
    sets: b.sets.map(s => ({
      reps: s.reps === '' ? '' : String(s.reps),
      weight: typeof s.weight === 'number' ? String(s.weight) : ''
    }))
  }))
}

export function WorkoutSheet({ theme, visible, habit, today, data, store, occ, onClose }) {
  const unit = (data && data.settings && data.settings.units) === 'lb' ? 'lb'
    : (data && data.settings && data.settings.units) === 'kg' ? 'kg'
    : DEFAULT_UNIT
  const pack = workoutPackOf(habit || {})

  const [draft, setDraft] = useState(() => buildDraft(habit, today, data && data.completions, occ))
  const [saveError, setSaveError] = useState(null)
  // Reset local state whenever a different habit/occurrence opens.
  const [openKey, setOpenKey] = useState(habit && habit.id ? `${habit.id}|${occ && occ.slotKey}` : '__new__')
  const currentKey = habit && habit.id ? `${habit.id}|${occ && occ.slotKey}` : '__new__'
  if (openKey !== currentKey) {
    setOpenKey(currentKey)
    setDraft(buildDraft(habit, today, data && data.completions, occ))
    setSaveError(null)
  }

  const summary = useMemo(() => summarizeWorkout(draftToSets(draft) || []), [draft])

  const setExerciseName = (i, name) => {
    setDraft(prev => prev.map((b, bi) => (bi === i ? { ...b, exercise: name } : b)))
  }
  const setSetField = (bi, si, field, value) => {
    // numeric-ish input only: digits, dot and comma (locale decimals)
    const clean = String(value).replace(/[^0-9.,]/g, '').slice(0, 6)
    setDraft(prev => prev.map((b, i) => {
      if (i !== bi) return b
      return { ...b, sets: b.sets.map((s, j) => (j === si ? { ...s, [field]: clean } : s)) }
    }))
  }
  const addSet = bi => {
    setDraft(prev => prev.map((b, i) => {
      if (i !== bi) return b
      const lastSet = b.sets[b.sets.length - 1] || { reps: '', weight: '' }
      return { ...b, sets: [...b.sets, { reps: lastSet.reps, weight: lastSet.weight }] }
    }))
  }
  const removeSet = (bi, si) => {
    setDraft(prev => prev.map((b, i) => {
      if (i !== bi) return b
      const sets = b.sets.filter((_, j) => j !== si)
      return { ...b, sets: sets.length ? sets : [{ reps: '', weight: '' }] }
    }))
  }
  const addExercise = () => {
    setDraft(prev => [...prev, { exercise: '', sets: [{ reps: '', weight: '' }] }])
  }
  const removeExercise = bi => {
    setDraft(prev => prev.filter((_, i) => i !== bi))
  }

  const handleSave = () => {
    const sets = draftToSets(draft)
    if (!sets) {
      setSaveError('Add at least one set (reps) before saving — or use "Just check off".')
      return
    }
    store
      .mutate((d, now) =>
        logWorkoutCompletion(
          d,
          {
            habitId: habit.id,
            date: today,
            slot: occ && occ.slotKey ? occ.slotKey : null,
            sets
          },
          now
        )
      )
      .then(() => {
        workoutSavedTick()
        onClose()
      })
      .catch(e => {
        setSaveError((e && e.message) || 'Could not save — the write failed. Try again.')
      })
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: theme.scrim }}>
        <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel="Close workout log" />
        <View
          style={{
            maxHeight: '90%',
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
                  width: 44,
                  height: 44,
                  borderRadius: 14,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: 'rgba(52,211,153,0.18)'
                }}
              >
                <Text style={{ fontSize: 22 }}>{(habit && habit.icon) || '🏋️'}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ color: theme.textPrimary, fontSize: 18, fontWeight: '800' }} numberOfLines={1}>
                  {habit ? habit.title : 'Workout'}
                </Text>
                <Text style={{ color: theme.textSecondary, ...TYPE.caption }}>
                  {summary
                    ? `${summary.exercises} exercise${summary.exercises > 1 ? 's' : ''} · ${summary.sets} sets · ${summary.reps} reps`
                    : 'Log your sets — reps required, weight optional'}
                </Text>
              </View>
              <TextButton theme={theme} label="Done" onPress={handleSave} />
            </View>

            {/* exercise blocks */}
            {draft.map((block, bi) => (
              <View
                key={`ex-${bi}`}
                style={{
                  backgroundColor: theme.bgSecondary,
                  borderRadius: RADIUS.lg,
                  borderWidth: 1,
                  borderColor: theme.border,
                  padding: SPACING.md,
                  marginBottom: SPACING.sm
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, marginBottom: SPACING.sm }}>
                  <TextInput
                    style={{
                      flex: 1,
                      borderWidth: 1,
                      borderColor: theme.border,
                      borderRadius: 10,
                      paddingHorizontal: SPACING.md,
                      paddingVertical: 6,
                      color: theme.textPrimary,
                      fontSize: 14.5,
                      fontWeight: '700',
                      backgroundColor: theme.bgPrimary
                    }}
                    value={block.exercise}
                    onChangeText={t => setExerciseName(bi, t)}
                    placeholder="Exercise name"
                    placeholderTextColor={theme.textMuted}
                    accessibilityLabel={`Exercise ${bi + 1} name`}
                  />
                  <Pressable
                    onPress={() => removeExercise(bi)}
                    hitSlop={8}
                    accessibilityLabel={`Remove ${block.exercise || 'exercise'}`}
                    accessibilityRole="button"
                  >
                    <Icon name="close-circle-outline" size={22} color={theme.danger} />
                  </Pressable>
                </View>

                {/* set rows: reps | weight | remove */}
                {block.sets.map((s, si) => (
                  <View key={`set-${bi}-${si}`} style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, marginBottom: 6 }}>
                    <Text style={{ color: theme.textMuted, fontSize: 12, fontWeight: '700', width: 34 }}>
                      {si + 1}.
                    </Text>
                    <View
                      style={{
                        flex: 1,
                        flexDirection: 'row',
                        alignItems: 'center',
                        borderWidth: 1,
                        borderColor: theme.border,
                        borderRadius: 10,
                        backgroundColor: theme.bgPrimary,
                        paddingHorizontal: SPACING.sm,
                        gap: 4
                      }}
                    >
                        <TextInput
                          style={{ flex: 1, color: theme.textPrimary, fontSize: 15, fontWeight: '700', paddingVertical: 6 }}
                          value={s.reps}
                          onChangeText={t => setSetField(bi, si, 'reps', t)}
                          keyboardType="number-pad"
                          placeholder="reps"
                          placeholderTextColor={theme.textMuted}
                          accessibilityLabel={`${block.exercise || 'Exercise'} set ${si + 1} reps`}
                        />
                        <Text style={{ color: theme.textMuted, fontSize: 12 }}>reps</Text>
                      </View>
                    <View
                      style={{
                        flex: 1,
                        flexDirection: 'row',
                        alignItems: 'center',
                        borderWidth: 1,
                        borderColor: theme.border,
                        borderRadius: 10,
                        backgroundColor: theme.bgPrimary,
                        paddingHorizontal: SPACING.sm,
                        gap: 4
                      }}
                    >
                      <TextInput
                        style={{ flex: 1, color: theme.textPrimary, fontSize: 15, fontWeight: '700', paddingVertical: 6 }}
                        value={s.weight}
                        onChangeText={t => setSetField(bi, si, 'weight', t)}
                        keyboardType="decimal-pad"
                        placeholder={`weight (${unit})`}
                        placeholderTextColor={theme.textMuted}
                        accessibilityLabel={`${block.exercise || 'Exercise'} set ${si + 1} weight in ${unit}`}
                      />
                    </View>
                    <Pressable
                      onPress={() => removeSet(bi, si)}
                      hitSlop={8}
                      accessibilityLabel={`Remove set ${si + 1} of ${block.exercise || 'exercise'}`}
                      accessibilityRole="button"
                    >
                      <Icon name="minus-circle-outline" size={20} color={theme.textMuted} />
                    </Pressable>
                  </View>
                ))}

                <Pressable
                  onPress={() => addSet(bi)}
                  accessibilityLabel={`Add set to ${block.exercise || 'exercise'}`}
                  accessibilityRole="button"
                  style={{
                    alignSelf: 'flex-start',
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    paddingVertical: 4,
                    paddingHorizontal: 8,
                    borderRadius: 9,
                    backgroundColor: theme.rowFillSelected
                  }}
                >
                  <Icon name="plus" size={16} color={theme.flowState} />
                  <Text style={{ color: theme.flowState, fontSize: 12.5, fontWeight: '700' }}>Add set</Text>
                </Pressable>
              </View>
            ))}

            <Pressable
              onPress={addExercise}
              accessibilityLabel="Add exercise"
              accessibilityRole="button"
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                paddingVertical: SPACING.md,
                borderRadius: RADIUS.lg,
                borderWidth: 1.5,
                borderStyle: 'dashed',
                borderColor: theme.border,
                marginBottom: SPACING.md
              }}
            >
              <Icon name="plus" size={18} color={theme.flowState} />
              <Text style={{ color: theme.flowState, fontSize: 14, fontWeight: '700' }}>Add exercise</Text>
            </Pressable>

            {/* pack hint */}
            {pack && pack.exercises.length > draft.length ? (
              <Text style={{ color: theme.textMuted, ...TYPE.caption, marginBottom: SPACING.sm }}>
                In the pack but not logged yet: {pack.exercises.filter(e => !draft.some(b => b.exercise.toLowerCase() === e.toLowerCase())).join(', ')}
              </Text>
            ) : null}

            {saveError ? (
              <Text style={{ color: theme.danger, fontSize: 12.5, marginBottom: SPACING.sm }}>
                {saveError}
              </Text>
            ) : null}

            <View style={{ flexDirection: 'row', gap: SPACING.sm, justifyContent: 'flex-end', alignItems: 'center' }}>
              <TextButton theme={theme} label="Cancel" onPress={onClose} />
              <FilledButton theme={theme} label="Save workout" icon="check" onPress={handleSave} />
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  )
}
