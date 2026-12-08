# AGENT.md — rules for every change to this repository

Habit Tracker ships as TWO apps over ONE shared `habit.json`:

- `desktop/` — Electron + React (Windows)
- `mobile/` — Expo / React Native (Android)

The desktop app and the Android app both read and write the SAME data file
(usually carried between devices with Syncthing). When one app gains or
changes data behavior and the other does not, the two writers diverge and a
stale app can then mangle or refuse the fresh file (unknown fields dropped,
schema gates tripping, backup rotation disagreeing). **A half-applied change
is not a smaller change — it is a data-integrity bug.**

## The rule

**Every functional change is made in BOTH the desktop and the Android app
unless the user explicitly says it applies to one platform only.**

- "Functionality" = anything observable in the data file (`habit.json`),
  in the shared core (`packages/core`), or in what the user can do with the
  app: cadence/schedule rules, weekday pins, postponement, completions and
  their logs (sets, reading, slots), streaks, backups, categories,
  settings (day-end time, notification messages, units), reminders,
  nudges, repair/recovery behavior.
- If a request changes `packages/core`, apply the new behavior through
  **both** clients on the next write and in their healing paths.
- If a request adds a UI feature (popup, sheet, sound, animation, slider,
  postpone button), port it to both UIs in the same change set.
- Pure presentation plumbing (WebAudio chime vs expo-audio + bundled asset,
  CSS pop vs Animated.spring) may differ where the platforms provide no
  shared primitive — but the user-visible behavior ("a sound plays, the
  check pops") and any data written must be identical.

## Allowed platform differences

Implementation details MAY differ between platforms when the platform forces
it — but the observable functionality and the resulting `habit.json` MUST
be identical:

- Android keeps its rolling backups in the app-private `.backups/`
  directory instead of a sibling `Tracker Backups/`-style folder next to
  `habit.json`, because the Storage Access Framework cannot create
  sibling folders in the user-picked sync folder (and backup churn must
  not be synced to every peer). Same cap, same date-numbered naming,
  same rotation rule, same "backup before every real change" behavior.
- UI toolkits obviously differ (React DOM vs React Native); visual styles
  should track each other, pixel-identical output is not required.
- Notification plumbing differs where the OS provides no shared primitive:
  desktop fires Electron toasts while the app runs (planned by the SAME
  core rules the Android scheduler uses); Android schedules OS alarms
  through expo-notifications. The notification CLICK ACTION differs in
  plumbing only: desktop opens the habit's chosen local file
  (`habit.notificationAction.openFile` via `shell.openPath`), Android
  opens that habit's editor — both take you straight to the habit's
  action, and both carry `habitId` in the payload.
- The completion chime is synthesized with the Web Audio API on desktop
  and played from a bundled WAV via expo-audio on Android — local only on
  both, no network surface. (expo-av was REMOVED 2026-12-08: its legacy
  AVPackage eagerly constructs AVManager at app startup — System.loadLibrary
  + JNI initHybrid before any JS runs — and an unmaintained, non-New-Arch
  native lib that loads at every launch is exactly the "crashes on open
  with no error" failure class. Use expo-audio for local playback.)

When in doubt: implement it on both platforms, or ask the user before
shipping it on one.

## Offline by design — no ports, no network, ever

**Neither the desktop app nor the Android app may open any ports, listen,
connect, send, or receive any data. Both apps must be completely offline
and impossible to connect to the internet. The ONLY thing moves
`habit.json` between devices is the external syncing service (e.g.
Syncthing) — separate software the apps never talk to.**

- No HTTP requests, no fetch, no telemetry, no analytics, no update checks,
  no remote content, no WebSockets, no listening sockets, no outbound
  connections — nothing. If a new dependency needs the network, that is a
  red flag: drop it or replace it. Do not add `electron-updater`,
  `expo-updates`, analytics SDKs, or any permission/manifest entry that
  implies connectivity. (`expo-audio` playing a BUNDLED local asset and
  `expo-notifications` scheduling LOCAL alarms are fine — they need no
  network permission and open no socket.) Also never add an
  unmaintained native dependency that initializes EAGERLY at app
  startup (legacy expo BasePackage / eager System.loadLibrary in a
  package's createInternalModules) — that takes the whole app down
  before the JS crash reporter can even install; see the expo-av
  removal in mobile/__tests__/package-contract.test.js.
- **Android**: the merged manifest of EVERY shipped variant (debug AND
  release) must declare no network permissions — enforced by
  `mobile/plugins/with-offline-manifest.js`, which strips INTERNET /
  ACCESS_NETWORK_STATE (and other unused template/Expo-module baggage) from
  all variants via `tools:node="remove"` overlays. With no INTERNET
  permission, the OS itself blocks every socket — the offline rule is
  structural, not aspirational. Keep POST_NOTIFICATIONS and
  RECEIVE_BOOT_COMPLETED: the deadline reminders need them.
- **Desktop (Electron)**: keep the existing zero-network guards in
  `electron/main.cjs` (permission handler denies everything, navigation
  allow-list of own file:// pages only, window.open refused) and never add
  listeners, servers, or remote URLs. `shell.openPath` (the notification
  click action) opens a LOCAL file — it is not network. Watchdog
  file-watching for external changes is LOCAL filesystem watching only —
  allowed, it is not network.
- Local file access (habit.json, backups, the Android SAF folder) is not
  network and stays allowed; anything that talks to another process or
  machine is not.

## Definition of done for any change

1. Both apps updated (or a written, user-approved platform exception).
2. `npm run test` (core + desktop) and `npm run test:core:rn` (mobile) pass.
3. `npm run lint` passes (zero errors).
4. The commit message states explicitly which platforms changed and which
   were intentionally left untouched (and why).
5. Shared golden fixtures / schema docs regenerated or explicitly
   re-verified when core data shape changes (both Node/Vitest and
   jest-expo/Hermes must agree). Additive habit/completion/settings keys
   ride along without a fixture bump as long as `createDefaultData()`
   output is byte-identical — document them in `packages/core/SCHEMA.md`.
6. `npm run check:core-pin` must stay green: both apps pin
   `@habit-tracker/core` to the EXACT same version as `packages/core`
   itself (bump all three together).
