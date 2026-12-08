// celebrate.test.js — the completion-feedback contract (2026-12-08).
//
// The chime moved from expo-av to expo-audio after the v1.4.0 release
// crashed on open: expo-av is unmaintained, does not support the New
// Architecture, and — the fatal part — its legacy AVPackage eagerly
// constructs AVManager at APP STARTUP (System.loadLibrary + JNI
// initHybrid before any JS runs), so a native failure there kills the
// process with no JavaScript error to show for it. expo-audio registers
// only a lazy Kotlin module: nothing runs unless the app asks for a
// sound, and a failure inside the play call is a silent no-op.
//
// These tests lock the behavioral contract:
//   1. the chime plays through expo-audio with the bundled WAV asset
//   2. the player is created ONCE and replayed by rewinding (seekTo 0)
//   3. any failure — missing module, throwing factory, broken player —
//      degrades to `false` and never throws (a celebration must never
//      take the tracker down)

jest.mock('expo-audio', () => {
  const player = { play: jest.fn(), seekTo: jest.fn(), release: jest.fn() }
  return {
    __esModule: true,
    createAudioPlayer: jest.fn(() => player),
    __player: player
  }
})
// The bundled WAV is a binary asset jest cannot transform; Metro turns it
// into an asset id (a number) at bundle time — mock the same shape.
jest.mock('../assets/complete.wav', () => 777, { virtual: true })

describe('completion chime (expo-audio)', () => {
  let playCompletionChime
  let POP_SPRING
  let createAudioPlayer
  let player

  beforeEach(() => {
    jest.resetModules()
    const celebrate = require('../src/celebrate.js')
    playCompletionChime = celebrate.playCompletionChime
    POP_SPRING = celebrate.POP_SPRING
    const expoAudio = require('expo-audio')
    createAudioPlayer = expoAudio.createAudioPlayer
    player = expoAudio.__player
  })

  it('plays the bundled WAV through a persistent expo-audio player', () => {
    expect(playCompletionChime()).toBe(true)
    expect(createAudioPlayer).toHaveBeenCalledTimes(1)
    // Metro resolves require('../assets/complete.wav') to an asset id
    // (a number) at bundle time — never undefined.
    expect(typeof createAudioPlayer.mock.calls[0][0]).toBe('number')
    expect(player.play).toHaveBeenCalledTimes(1)
  })

  it('replays by rewinding the SAME player (no re-create, seekTo 0)', () => {
    expect(playCompletionChime()).toBe(true)
    expect(playCompletionChime()).toBe(true)
    expect(createAudioPlayer).toHaveBeenCalledTimes(1)
    expect(player.seekTo).toHaveBeenCalledWith(0)
    expect(player.play).toHaveBeenCalledTimes(2)
  })

  it('degrades to a silent no-op when the player factory throws', () => {
    createAudioPlayer.mockImplementation(() => {
      throw new Error('native module unavailable')
    })
    expect(playCompletionChime()).toBe(false)
    expect(player.play).toHaveBeenCalledTimes(0)
  })

  it('degrades to a silent no-op when the player is unusable', () => {
    createAudioPlayer.mockReturnValueOnce({ seekTo: jest.fn() }) // no .play
    expect(playCompletionChime()).toBe(false)
  })

  it('POP_SPRING keeps useNativeDriver (the pop must run on the UI thread)', () => {
    expect(POP_SPRING).toMatchObject({ useNativeDriver: true })
  })
})
