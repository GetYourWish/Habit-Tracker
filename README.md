# Habit Tracker


Habit Tracker keeps your habits and history in a file you control. There is no account to create and no cloud service required. Use the desktop app on Windows, optionally keep the same habits on Android, and let a file-sync service such as Syncthing carry the shared file between them.

## What you can do

- Create habits for anything you want to repeat: exercise, medication, reading, chores, and more.
- Decide how often each habit is due, from every day to selected weekly, monthly, or yearly schedules.
- Set more than one check-in per day and place each one in the part of the day where it belongs — a once-a-day habit can also pick its part of the day (for example “every day, in the morning”).
- Check off today’s habits, undo an accidental check-in, and see what is resting today.
- Track strength training and calisthenics: give a habit a **workout pack** (the exercise list it should include), then log **sets × reps** from the Today page — with your last session pre-filled. Weight is optional per set, so bodyweight exercises stay simple; add load when you use a dip belt, vest, or barbell. Start from built-in packs like *Calisthenics — Push/Pull/Legs* or define every exercise yourself.
- Get optional local reminders on Android — per habit, at the times you choose.
- Add a **motivational nudge** per habit: a message that fires a while after the habit’s due time (default 30 minutes) — but only while it is still unchecked, and cancelled the moment you check it off. Write your own message for each habit or use a built-in one.
- Feel a light haptic tick on every Android check-in.
- Organize habits into custom groups with names and colors.
- Review 30- or 90-day progress, consistency, check-ins, perfect days, and streaks.
- Archive habits without losing their history, or permanently delete ones you no longer need.
- Use the same data on Windows and Android through an optional synced folder.

## Getting started

### Windows desktop app

1. Open Habit Tracker. On first launch, it creates a data file named `habit.json` in its default data folder.
2. Open **Habits** and choose **Add habit**.
3. Give the habit a clear name, choose an icon and color if you like, and select a group.
4. Choose how often it should happen and how many times it is due each day.
5. Save it. Your habit will appear on **Today** whenever it is due.

Your usual next step is simply to open **Today** and check in as you complete each occurrence.

### Android app

The Android app can use the same `habit.json` file as the desktop app.

1. Set up your chosen sync service so the desktop app’s data folder is available on your phone. Syncthing is a good option, but it is not required if you only use one device.
2. Open Habit Tracker on Android and choose **Choose Syncthing folder**.
3. Select the folder that contains `habit.json`—not its parent folder.
4. When the file has arrived, the app opens your habits automatically. If you are starting on the phone, choose **Create default habit.json** instead.

Keep the sync service up to date before switching devices. If both devices change the same habit while offline, resolve the conflict copy shown in **Settings** before continuing.

## Daily use

### Check in on Today

**Today** is the main screen. It groups due check-ins into **Morning**, **Afternoon**, **Evening**, **Night**, and **Anytime**.

- Tap or click a check circle to record that occurrence; tap it again to undo it.
- A habit scheduled multiple times a day has a separate check-in for each chosen time.
- An **Anytime** habit shows its progress, such as `1/3`; keep checking it in until all occurrences are complete.
- The **Resting today** section lists habits that are not scheduled today. You can still add an extra check-in if you completed one.
- The progress display and small seven-day history help you see how the day and your recent routine are going.

### Create a useful schedule

In the habit editor, pick the schedule that matches real life:

- **Every day**, **weekdays**, and **weekends** are useful for regular routines.
- Weekly schedules suit habits such as gym sessions or calling family.
- Monthly and yearly schedules work for less frequent reminders.
- For a habit that happens more than once daily, increase **times per day** and give every occurrence a preferred time. For example, set “Brush teeth” to twice daily with **Morning** and **Evening**.
- A once-a-day habit can also pick the part of the day it belongs to — choose **Morning**, **Afternoon**, **Evening**, or **Night** right under the times-per-day stepper. It then appears in that section of **Today** with its own check-in.
- Use **Anytime** when the time does not matter. The app will track the number of completed occurrences instead of assigning a time slot.

You can change a habit’s schedule later. Your recorded history remains in place; the app calculates progress and streaks from the habit’s current rules and check-in history.

## Manage habits and groups

Open **Habits** to keep your list tidy.

- Select **Add habit** to create another routine.
- Open an existing habit to change its name, icon, color, group, schedule, or daily timing.
- Reorder habits to put the most important ones first.
- Use **Archive** for a habit you may want to revisit. Archived habits stop appearing in daily tracking but retain their history and can be restored.
- Use **Delete** only when you want to remove a habit and its record permanently.
- Manage groups from the group controls to add, rename, recolor, archive, or remove them.

## Understand your progress

Open **Reviews** for a longer view of your routine.

- Switch between **30-day** and **90-day** ranges.
- See total check-ins, active days, perfect days, and your best live streak.
- Review each habit’s dot grid, current streak, best streak, total check-ins, and consistency percentage.
- Darker dots represent more check-ins on that day. A habit due multiple times on one day needs all of its expected occurrences for a perfect day.

Streaks reflect each habit’s schedule. A weekend-only habit, for example, does not lose a streak because it was not due on a weekday.

## Settings, data, and privacy

Habit Tracker is **local-first**: your data is stored in one `habit.json` file rather than in an account on a remote server. The apps are **fully offline**: neither the desktop program nor the Android app connects to the internet in any way, and syncing is handled entirely by separate software you control (see below) — the app itself has no syncing code at all.

**Android — the complete permission inventory.** Every build (release and debug alike) goes through `mobile/plugins/with-offline-manifest.js`, which strips the template's network permissions and pins the entire transitive dependency graph (firebase-messaging, play-services-cloud-messaging, installreferrer, ShortcutBadger, …) out of the manifest merge with `tools:node="remove"` markers. The APK's whole permission surface is exactly:

| Permission | Why |
| --- | --- |
| `POST_NOTIFICATIONS` | show the local habit reminders (Android 13+) |
| `RECEIVE_BOOT_COMPLETED` | re-arm scheduled reminders after a reboot |
| `USE_EXACT_ALARM` / `SCHEDULE_EXACT_ALARM` | fire reminders at the exact chosen time |
| `VIBRATE` | the light in-app haptic tick when you check a habit off (v1.3.0); a normal install-time permission with no privacy surface |
| `<app>.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` | injected by Android's build tools themselves for Android 14+ receivers; a signature-level self-marker with no capability — it cannot be removed and grants nothing |

That is the entire list. No `INTERNET`, no `ACCESS_NETWORK_STATE`, no `WAKE_LOCK`, no push/attribution/badge permissions — even if a future dependency tried to re-introduce one, the removal markers in the main manifest block it from every variant. On top of that, every network-named component is pulled out of the merged manifest: the FCM push services and receiver, Firebase's auto-init provider, and the datatransport upload pipeline. `expo-notifications` itself stays (it is what schedules the local reminders) and is verifiably offline-capable: with zero network permissions, the operating system itself blocks any socket it could ever try to open.

**Windows/desktop — structural lockdown.** Every network request the app could possibly make is cancelled inside the app itself (`electron/netlock.cjs`): in packaged builds only `file://` is allowed, WebSocket handshakes die in the same gate, and Chromium's background networking (component update, safe browsing, DNS prefetch) is disabled at startup. An automated source scan in the test suite additionally fails the build if any `fetch`/XHR/WebSocket/HTTP-client call ever appears in the app code.

There is no code that could go online even if it wanted to. Syncing is done by separate software you control, such as Syncthing, which watches the data folder and moves changes between devices for you. (There is no iOS build of this app; if one is ever added, the same policy applies — no network entitlements, no ATS exceptions.)

In **Settings**, you can:

- View or change the data folder on desktop, or choose a different sync folder on Android.
- Create a backup immediately with **Backup now**.
- Turn automatic refresh from the sync folder on or off.
- Manage **notifications**: the reminder master switch and default time, the motivational-nudge master switch and its default delay, a test notification, and (for workout logs) the weight unit, kg or lb.
- Choose a light, dark, or system theme.
- Set the first day of the week used in weekly views and streak calculations.

### Reminders and motivational nudges

Both apps can notify you about individual habits, entirely locally:

- **Reminders** fire at the habit’s due time. Open any habit in the editor, turn on **Remind me on due days**, and pick the time. Habits without their own time use the default from Settings or the time suggested by their part of the day.
- **Motivational nudges** (v1.3.0) fire a while *after* the due time — 30 minutes by default, per-habit configurable — and only while the habit is still unchecked; checking it off cancels today’s nudge. Each habit can carry its own message (“You didn’t come this far to stop here.”) or fall back to a built-in one.
- They only fire on days the habit is actually due, and are re-armed every time the app data changes or you open the app.
- On Android they are OS-scheduled and survive phone restarts. On desktop they appear as toasts while Habit Tracker is running — a desktop has no way to wake itself up, so a nudge scheduled while the desktop app is closed simply waits for the phone (or the app window) to handle it.
- They are plain local notifications — no account, no servers, no internet use. On Android, notifications ring in their own channels (“Habit reminders” and “Motivational nudges”) so you can tune or silence each kind in the system settings.

### Workout habits (strength training / calisthenics, v1.3.0)

A habit can carry a **workout pack** — the list of exercises the session should include:

- In the habit editor turn on **Track exercises & sets**, add your exercises (or start from a built-in template like *Calisthenics — Push*), and save.
- On **Today**, a 🏋️ **Log workout** button appears next to the check circle. It opens the session logger with the pack’s exercises and your **last session’s numbers pre-filled** — beat your last time, or edit everything freely.
- Reps are required per set; weight is **optional** (kg or lb, from Settings). A bodyweight set simply has no weight — add it only for loaded work (dip belt, weighted vest, barbell).
- Saving logs the session **and** checks the habit off in one action; opening the logger on an already-checked habit edits today’s log instead of stacking a duplicate check-in. The plain check circle still works for a quick check-in without a log.
- If Android has notifications turned off for the app, Settings will point you to the right system screen to allow them.
- Logs ride inside the same `habit.json` (on each check-in’s `sets`), so they sync between Windows and Android like everything else.

The apps create rolling backups before risky changes and keep recent copies. On desktop, backups are kept in a `.backups` folder beside `habit.json`. If the app detects a damaged data file, it offers recovery choices instead of silently overwriting it.

### Syncing safely

Syncthing is an optional way to keep the file in sync between Windows and Android. It is a separate app/service; install and configure it independently, then point Habit Tracker at the synced folder.

For the safest experience:

1. Let syncing finish before opening the other device.
2. Avoid making changes on both devices while they are disconnected.
3. If a sync conflict is reported in **Settings**, keep the version you need and make a backup before replacing files.

## Installation and development

Most people should use a packaged Windows release or Android build provided by the project owner. This repository also includes the source code for people who want to run or build it themselves.

To run the desktop app from source, install Node.js 18 or later, then run:

```bash
npm install
npm run dev
```

To create Windows distributables from source:

```bash
npm run dist:win
```

### Build an Android APK

The `mobile/android` directory is generated by Expo and is intentionally not stored in Git. You do **not** need to create or enter it before building. From the repository root, run:

```bash
npm install
npm run android:apk
```

This command first runs Expo prebuild to create `mobile/android`, then runs Gradle to assemble a release APK. When it finishes, install the APK at:

```text
mobile/android/app/build/outputs/apk/release/app-release.apk
```

The build also copies it next to the repository root as `HabitTracker-v<version>.apk` (for example `HabitTracker-v1.1.0.apk`) — a clean file name for sharing. The app always installs on the phone under the plain name **Habit Tracker**: debug and release builds share the same launcher label and version string, so nothing ever shows up with "DEBUG" appended. If you build both variants, tell them apart by their folders (`apk/debug/` vs `apk/release/`), not by the name.

If you only need the generated Android project (for example, to open it in Android Studio), run:

```bash
npm run android:prebuild
```

Building an APK requires the Android SDK. Install Android Studio and its SDK first, or set `ANDROID_HOME` to the SDK location. On Windows, the usual SDK path is `%LOCALAPPDATA%\Android\Sdk`.

The project is organized as a shared rules package plus desktop and Android apps. Both apps use the same data format so schedules, check-ins, and progress stay consistent across devices. More implementation details are available in [`docs/SYNC-DESIGN.md`](docs/SYNC-DESIGN.md) and [`packages/core/SCHEMA.md`](packages/core/SCHEMA.md).

## Help

- **The Android app says it cannot find `habit.json`:** choose the exact synced folder containing the file, then confirm your sync service has finished.
- **A habit is missing from Today:** check whether it is archived or simply not scheduled for the current day.
- **A check-in was a mistake:** tap or click its completed check circle again to undo it.
- **You want to start over:** back up your current file first, then create or select a new data folder.

## License

[MIT](LICENSE)

## Repository

https://github.com/GetYourWish/Habit-Tracker
