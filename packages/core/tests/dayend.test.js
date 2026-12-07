// dayend.test.js — the configurable day-end time (request 2026-12-08).
// Locks the semantics: with the default 02:00 end, the small hours of the
// morning still belong to the PREVIOUS habit-day; 00:00 behaves like the
// classic midnight rollover.
import { describe, it, expect } from 'vitest'
import {
  DEFAULT_DAY_END_TIME,
  resolveDayEndTime,
  effectiveToday,
  isDayEndExtension
} from '../index.js'

describe('resolveDayEndTime', () => {
  it('defaults to 02:00 and accepts a settings object or whole file', () => {
    expect(DEFAULT_DAY_END_TIME).toBe('02:00')
    expect(resolveDayEndTime(undefined)).toBe('02:00')
    expect(resolveDayEndTime({})).toBe('02:00')
    expect(resolveDayEndTime({ dayEndTime: '04:30' })).toBe('04:30')
    expect(resolveDayEndTime({ settings: { dayEndTime: '01:15' } })).toBe('01:15')
  })

  it('falls back to the default on junk', () => {
    expect(resolveDayEndTime({ dayEndTime: 'banana' })).toBe('02:00')
    expect(resolveDayEndTime({ dayEndTime: '25:00' })).toBe('02:00')
    expect(resolveDayEndTime({ dayEndTime: '2:5' })).toBe('02:00')
  })

  it('normalizes to zero-padded HH:MM', () => {
    expect(resolveDayEndTime({ dayEndTime: '2:00' })).toBe('02:00')
    expect(resolveDayEndTime({ dayEndTime: '23:07' })).toBe('23:07')
  })
})

describe('effectiveToday', () => {
  // Monday 2026-12-07 23:50, Monday 2026-12-08 00:45 / 01:59 / 02:00 / 14:00
  it('keeps pre-2am moments on the previous day (default end)', () => {
    expect(effectiveToday(new Date(2026, 11, 8, 0, 45), '02:00')).toBe('2026-12-07')
    expect(effectiveToday(new Date(2026, 11, 8, 1, 59), '02:00')).toBe('2026-12-07')
    expect(effectiveToday(new Date(2026, 11, 8, 2, 0), '02:00')).toBe('2026-12-08')
    expect(effectiveToday(new Date(2026, 11, 8, 14, 0), '02:00')).toBe('2026-12-08')
    expect(effectiveToday(new Date(2026, 11, 7, 23, 50), '02:00')).toBe('2026-12-07')
  })

  it('00:00 is the classic midnight rollover', () => {
    expect(effectiveToday(new Date(2026, 11, 8, 0, 0), '00:00')).toBe('2026-12-08')
    expect(effectiveToday(new Date(2026, 11, 8, 0, 45), '00:00')).toBe('2026-12-08')
  })

  it('handles late day ends crossing the whole morning', () => {
    expect(effectiveToday(new Date(2026, 11, 8, 9, 30), '10:00')).toBe('2026-12-07')
    expect(effectiveToday(new Date(2026, 11, 8, 10, 0), '10:00')).toBe('2026-12-08')
  })

  it('rolls correctly across month and year boundaries', () => {
    expect(effectiveToday(new Date(2026, 11, 1, 1, 0), '02:00')).toBe('2026-11-30')
    expect(effectiveToday(new Date(2027, 0, 1, 1, 0), '02:00')).toBe('2026-12-31')
  })
})

describe('isDayEndExtension', () => {
  it('is true only inside the extended tail', () => {
    expect(isDayEndExtension(new Date(2026, 11, 8, 0, 45), '02:00')).toBe(true)
    expect(isDayEndExtension(new Date(2026, 11, 8, 1, 59), '02:00')).toBe(true)
    expect(isDayEndExtension(new Date(2026, 11, 8, 2, 0), '02:00')).toBe(false)
    expect(isDayEndExtension(new Date(2026, 11, 8, 15, 0), '02:00')).toBe(false)
    expect(isDayEndExtension(new Date(2026, 11, 8, 0, 45), '00:00')).toBe(false)
  })
})
