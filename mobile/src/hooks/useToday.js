// useToday — keeps "today" true on Android.
//
// The screens used to compute the local date once per render, so an app left
// open overnight kept rendering yesterday: wrong date label, habits grouped
// against the old day, check-ins aimed at a date that had already rolled
// over. This hook re-checks the LOCAL calendar date on a slow interval and
// re-renders the screen exactly once when it changes.
//
// Android suspends timers while backgrounded, so the interval alone could
// stay stale after a resume — the hook also re-checks on every transition to
// 'active' (same pattern as useTracker's foreground refresh). The listener
// is subscribed ONCE (the latest settings are read through a ref), so a
// settings change never churns the AppState subscription.
//
// 2026-12-08: "today" now honors the configurable DAY-END TIME
// (settings.dayEndTime, default 02:00 — core/dayend.js). Between midnight
// and the day-end boundary the PREVIOUS day is still "today", so a habit
// checked at 00:45 counts for the evening that just ended. Pass the data
// settings (or the whole data object); no argument = default 02:00.

import { useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { resolveDayEndTime, effectiveToday } from '@habit-tracker/core'

export function useToday(settings, intervalMs = 30000) {
  // Always resolve with the LATEST settings without re-subscribing timers.
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const compute = () => effectiveToday(new Date(), resolveDayEndTime(settingsRef.current || {}))
  const [today, setToday] = useState(compute)

  useEffect(() => {
    const check = () => {
      const now = compute()
      setToday(prev => (prev === now ? prev : now))
    }

    const timer = setInterval(check, intervalMs)
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') check()
    })

    return () => {
      clearInterval(timer)
      // Optional chaining keeps cleanup safe with older/test implementations
      // that expose no handle (same guard as useTracker).
      subscription?.remove?.()
    }
  }, [intervalMs])

  // A settings change (day-end time edited) re-resolves immediately.
  useEffect(() => {
    const now = compute()
    setToday(prev => (prev === now ? prev : now))
  }, [settings])

  return today
}
