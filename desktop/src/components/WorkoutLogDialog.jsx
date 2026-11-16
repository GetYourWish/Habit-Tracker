import { useMemo, useState } from 'react'
import {
  draftWorkoutSession,
  draftToSets,
  lastWorkoutLog,
  summarizeWorkout,
  workoutPackOf,
  hasWorkoutLog,
  DEFAULT_UNIT
} from '@habit-tracker/core'

// WorkoutLogDialog — the desktop twin of the mobile WorkoutSheet (v1.2.0
// strength/calisthenics model, full-parity request). Opens from the "Log
// workout" button on a workout habit row:
//   - pre-filled from the pack, with reps/weight seeded from the LAST logged
//     session; when today's occurrence already carries a log, the draft seeds
//     from THAT (edit mode — saving never stacks a duplicate check-in);
//   - weight is OPTIONAL (bodyweight sets leave it blank; the unit label
//     follows Settings → units, kg by default);
//   - saving writes a completion carrying `sets` with add-or-edit semantics
//     identical to the mobile actions.logWorkoutCompletion — the two apps
//     must produce the same data for the same user action.

export default function WorkoutLogDialog({ habit, today, data, occ, onSave, onClose }) {
  const unit = data?.settings?.units === 'lb' ? 'lb'
    : data?.settings?.units === 'kg' ? 'kg'
    : DEFAULT_UNIT
  const pack = workoutPackOf(habit || {})

  // Build the editable draft (same priority as mobile): today's log →
  // pack + last session → pack with blanks.
  const buildDraft = () => {
    const completions = data?.completions || []
    const dayComps = completions.filter(c => c && c.habitId === habit.id && c.date === today)
    const todays = (occ && occ.slotKey
      ? dayComps.filter(c => c.slot === occ.slotKey)
      : dayComps.filter(c => !c.slot)
    ).filter(c => Array.isArray(c.sets) && c.sets.length)

    const fromToday = todays[todays.length - 1]
    if (fromToday) {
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

    const last = lastWorkoutLog(completions, habit.id)
    return draftWorkoutSession(habit, last).map(b => ({
      exercise: b.exercise,
      sets: b.sets.map(s => ({
        reps: s.reps === '' ? '' : String(s.reps),
        weight: typeof s.weight === 'number' ? String(s.weight) : ''
      }))
    }))
  }

  const [draft, setDraft] = useState(buildDraft)
  const [error, setError] = useState(null)
  const summary = useMemo(() => summarizeWorkout(draftToSets(draft) || []), [draft])

  const setExerciseName = (i, name) => {
    setDraft(prev => prev.map((b, bi) => (bi === i ? { ...b, exercise: name } : b)))
  }
  const setSetField = (bi, si, field, value) => {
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
      setError('Add at least one set (reps) before saving — or close and use the plain check-off.')
      return
    }
    onSave({ habitId: habit.id, date: today, slot: occ && occ.slotKey ? occ.slotKey : null, sets })
  }

  const loggedToday = (data?.completions || [])
    .filter(c => c && c.habitId === habit.id && c.date === today)
    .some(c => hasWorkoutLog(c))

  return (
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal-card" role="dialog" aria-label={`Log workout for ${habit.title}`} style={{ maxWidth: 560 }}>
        <div className="modal-head">
          <div className="modal-title">{habit.icon} Log workout — {habit.title}</div>
          <button className="icon-btn" onClick={onClose} title="Close" aria-label="Close">✕</button>
        </div>

        <p className="editor-hint" style={{ marginTop: 0 }}>
          {summary
            ? `${summary.exercises} exercise${summary.exercises > 1 ? 's' : ''} · ${summary.sets} sets · ${summary.reps} reps${summary.weighted ? ` · ${Math.round(summary.volume).toLocaleString()} ${unit} moved` : ''}`
            : 'Log your sets — reps required, weight optional. Your last session pre-fills the numbers.'}
          {loggedToday ? ' · editing today’s log' : ''}
        </p>

        {draft.map((block, bi) => (
          <div key={`ex-${bi}`} className="editor-field" style={{ marginBottom: 8 }}>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 6 }}>
              <input
                className="editor-input"
                style={{ flex: 1, fontWeight: 600 }}
                value={block.exercise}
                onChange={e => setExerciseName(bi, e.target.value)}
                placeholder="Exercise name"
                aria-label={`Exercise ${bi + 1} name`}
              />
              <button
                type="button"
                className="btn-ghost"
                onClick={() => removeExercise(bi)}
                aria-label={`Remove ${block.exercise || 'exercise'}`}
                title="Remove exercise"
              >✕</button>
            </div>
            {block.sets.map((s, si) => (
              <div key={`set-${bi}-${si}`} style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 6 }}>
                <span style={{ width: 24, color: 'var(--text-secondary)', fontSize: '0.85em' }}>{si + 1}.</span>
                <input
                  className="editor-input"
                  style={{ width: 110 }}
                  type="text"
                  inputMode="numeric"
                  value={s.reps}
                  onChange={e => setSetField(bi, si, 'reps', e.target.value)}
                  placeholder="reps"
                  aria-label={`${block.exercise || 'Exercise'} set ${si + 1} reps`}
                />
                <input
                  className="editor-input"
                  style={{ width: 150 }}
                  type="text"
                  inputMode="decimal"
                  value={s.weight}
                  onChange={e => setSetField(bi, si, 'weight', e.target.value)}
                  placeholder={`weight (${unit}) — optional`}
                  aria-label={`${block.exercise || 'Exercise'} set ${si + 1} weight in ${unit}`}
                />
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => removeSet(bi, si)}
                  aria-label={`Remove set ${si + 1} of ${block.exercise || 'exercise'}`}
                  title="Remove set"
                >−</button>
              </div>
            ))}
            <button type="button" className="btn-soft" onClick={() => addSet(bi)} aria-label={`Add set to ${block.exercise || 'exercise'}`}>
              ＋ Add set
            </button>
          </div>
        ))}

        <button type="button" className="btn-soft" onClick={addExercise} aria-label="Add exercise">
          ＋ Add exercise
        </button>

        {pack && pack.exercises.length > draft.length ? (
          <p className="editor-hint">
            In the pack but not logged yet: {pack.exercises.filter(e => !draft.some(b => b.exercise.toLowerCase() === e.toLowerCase())).join(', ')}
          </p>
        ) : null}

        {error && <p className="editor-hint" style={{ color: 'var(--danger, #f43f5e)' }}>{error}</p>}

        <div className="modal-actions">
          <button className="btn-happy" onClick={handleSave}>Save workout</button>
          <div className="spacer" />
          <button className="btn-ghost" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  )
}
