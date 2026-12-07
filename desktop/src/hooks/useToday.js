import { useEffect, useRef, useState } from 'react'
import { resolveDayEndTime, effectiveToday } from '@habit-tracker/core'

// useToday — keeps "today" true.
//
// The views used to compute the local date ONCE per render, so an app left
// open overnight kept rendering yesterday: wrong date label, habits grouped
// against the old day, check-ins aimed at a date that had already rolled
// over. This hook re-checks the LOCAL calendar date on a slow interval and
// re-renders the view exactly once when it changes — a habit tracker is
// precisely the kind of app people leave open for days.
//
// 2026-12-08: "today" now honors the configurable DAY-END TIME
// (settings.dayEndTime, default 02:00 — core/dayend.js). Between midnight
// and the day-end boundary the PREVIOUS day is still "today", so a habit
// checked at 00:45 counts for the evening that just ended. Pass the data
// settings (or the whole data object); no argument = default 02:00.
export function useToday(settings, intervalMs = 30000) {
  // Always resolve with the LATEST settings without resetting the timer.
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const compute = () => effectiveToday(new Date(), resolveDayEndTime(settingsRef.current || {}))
  const [today, setToday] = useState(compute)

  useEffect(() => {
    const timer = setInterval(() => {
      const now = compute()
      setToday(prev => (prev === now ? prev : now))
    }, intervalMs)
    return () => clearInterval(timer)
  }, [intervalMs])

  // A settings change (day-end time edited) re-resolves immediately.
  useEffect(() => {
    const now = compute()
    setToday(prev => (prev === now ? prev : now))
  }, [settings])

  return today
}
