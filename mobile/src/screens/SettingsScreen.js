// SettingsScreen — lean habit-app settings (desktop Settings.jsx parity):
// Data, Appearance, Calendar, About. The task-era sections (difficulties,
// scoring, dashboard cards, logs, priority multipliers) are gone with the
// task model. Every write goes through store.mutate → rebase → verified
// write, so settings edits sync to the desktop like any other mutation.

import React, { useState } from 'react'
import { View, Text, TextInput, ScrollView, Switch, Pressable, Share, Linking } from 'react-native'
import { MaterialCommunityIcons as Icon } from '@expo/vector-icons'
import { TopAppBar, GlassCard, SettingsRow, Segmented, Snackbar, TimeField } from '../components/ui.js'
import { updateSettings } from '../actions.js'
import {
  sendTestReminder,
  requestReminderPermission,
  getReminderPermission
} from '../notifications/reminders.js'
import { notificationSettings, DEFAULT_SETTINGS_NOTIFICATIONS, DEFAULT_REMINDER_MESSAGE, NUDGE_DELAY_OPTIONS, REMINDER_MAX_MESSAGE_LEN, resolveDayEndTime, DEFAULT_DAY_END_TIME } from '../notifications/plan.js'
import { SPACING, TYPE, ACCENTS } from '../theme.js'
import appJson from '../../app.json'

const APP_VERSION = appJson.expo.version || ''

function SectionCard({ theme, title, children }) {
  return (
    <GlassCard theme={theme} style={{ padding: SPACING.lg, marginBottom: SPACING.md }}>
      <Text style={{ color: theme.textSecondary, ...TYPE.sectionTitle, marginBottom: SPACING.sm }}>
        {title.toUpperCase()}
      </Text>
      {children}
    </GlassCard>
  )
}

export function SettingsScreen({
  theme,
  state,
  store,
  folderUri,
  autoSync,
  onSetAutoSync,
  onPickFolder,
  themeValue,
  onThemeChange
}) {
  const [busy, setBusy] = useState(false)
  const [snack, setSnack] = useState('')
  // Android 13+ can revoke POST_NOTIFICATIONS; surfaced so the master
  // switch never lies about reminders actually being deliverable.
  const [permBlocked, setPermBlocked] = useState(null) // null = not checked yet

  const data = state.data
  const settings = (data && data.settings) || {}
  const weekStartsOn = settings.weekStartsOn ?? 1
  const notif = notificationSettings(data)
  const units = settings.units === 'lb' ? 'lb' : 'kg'

  const setUnits = value => {
    store
      .mutate((d, now) => updateSettings(d, { units: value }, now))
      .catch(() => setSnack('Could not save the setting'))
  }

  const setNudgeSetting = patch => {
    store
      .mutate((d, now) =>
        updateSettings(
          d,
          {
            notifications: {
              ...DEFAULT_SETTINGS_NOTIFICATIONS,
              ...(d.settings && d.settings.notifications),
              ...patch
            }
          },
          now
        )
      )
      .catch(() => setSnack('Could not save the setting'))
  }

  // Check the OS permission once when the section first matters (master
  // switch ON) so a revoked permission is visible immediately.
  React.useEffect(() => {
    if (!notif.enabled || permBlocked !== null) return
    let alive = true
    getReminderPermission().then(ok => {
      if (alive) setPermBlocked(!ok)
    })
    return () => {
      alive = false
    }
  }, [notif.enabled, permBlocked])

  const setRemindersEnabled = async enabled => {
    if (enabled) {
      const granted = await requestReminderPermission()
      setPermBlocked(!granted)
      if (!granted) {
        setSnack('Android is blocking notifications — allow Habit Tracker in the phone\u2019s notification settings.')
      }
    } else {
      setPermBlocked(null)
    }
    store
      .mutate((d, now) =>
        updateSettings(
          d,
          {
            notifications: {
              ...DEFAULT_SETTINGS_NOTIFICATIONS,
              ...(d.settings && d.settings.notifications),
              enabled
            }
          },
          now
        )
      )
      .catch(() => setSnack('Could not save the setting'))
  }

  const setDefaultReminderTime = value => {
    store
      .mutate((d, now) =>
        updateSettings(
          d,
          {
            notifications: {
              ...DEFAULT_SETTINGS_NOTIFICATIONS,
              ...(d.settings && d.settings.notifications),
              defaultTime: value
            }
          },
          now
        )
      )
      .catch(() => setSnack('Could not save the setting'))
  }

  // v1.4.0 (request 2026-12-08): the DEFAULT body every reminder shows
  // when the time is up (per-habit overrides live in the habit editor).
  const setDefaultReminderMessage = value => {
    store
      .mutate((d, now) =>
        updateSettings(
          d,
          {
            notifications: {
              ...DEFAULT_SETTINGS_NOTIFICATIONS,
              ...(d.settings && d.settings.notifications),
              reminderMessage: value
            }
          },
          now
        )
      )
      .catch(() => setSnack('Could not save the setting'))
  }

  // v1.4.0: the configurable DAY-END TIME (default 02:00) and the
  // completion sound toggle.
  const setDayEndTime = value => {
    store
      .mutate((d, now) => updateSettings(d, { dayEndTime: value }, now))
      .catch(() => setSnack('Could not save the setting'))
  }

  const setCompletionSound = value => {
    store
      .mutate((d, now) => updateSettings(d, { completionSound: value }, now))
      .catch(() => setSnack('Could not save the setting'))
  }

  const testReminder = async () => {
    const granted = await requestReminderPermission()
    setPermBlocked(!granted)
    if (!granted) {
      setSnack('Android is blocking notifications — allow Habit Tracker in the phone\u2019s notification settings.')
      return
    }
    try {
      await sendTestReminder()
      setSnack('Test reminder coming in a few seconds…')
    } catch (e) {
      setSnack('Could not schedule the test reminder')
    }
  }

  const setWeekStart = value => {
    store
      .mutate((d, now) => updateSettings(d, { weekStartsOn: Number(value) }, now))
      .catch(() => setSnack('Could not save the setting'))
  }

  const backupNow = async () => {
    if (busy) return
    setBusy(true)
    try {
      const result = await store.backupNow()
      setSnack(result && result.path ? `Backup saved: ${result.path}` : 'Backup created')
    } catch (e) {
      setSnack('Backup failed: ' + (e && e.message ? e.message : 'unknown error'))
    } finally {
      setBusy(false)
    }
  }

  const shareFolder = async () => {
    try {
      if (folderUri) await Share.share({ message: folderUri })
    } catch (e) {
      // sharing cancelled — not an error worth surfacing
    }
  }

  return (
    <View style={{ flex: 1 }}>
      <TopAppBar theme={theme} title="Settings" subtitle={`v${APP_VERSION}`} />
      <ScrollView contentContainerStyle={{ padding: SPACING.md, paddingBottom: 110 }}>
        {/* ---- Data ---- */}
        <SectionCard theme={theme} title="Data">
          <SettingsRow
            theme={theme}
            icon="folder-outline"
            label="Sync folder"
            hint={folderUri ? 'Your habit.json lives in this folder' : 'No folder picked yet'}
            control={
              folderUri ? (
                <Pressable onPress={shareFolder} accessibilityLabel="Share folder path" accessibilityRole="button" hitSlop={8}>
                  <Icon name="share-outline" size={20} color={theme.flowState} />
                </Pressable>
              ) : null
            }
          />
          {folderUri ? (
            <Text
              style={{
                color: theme.textMuted,
                fontSize: 11.5,
                lineHeight: 16,
                marginBottom: SPACING.sm,
                marginTop: -4
              }}
              numberOfLines={2}
            >
              {folderUri}
            </Text>
          ) : null}
          <SettingsRow
            theme={theme}
            icon="folder-swap-outline"
            label="Change sync folder"
            hint="Pick a different folder for habit.json"
            onPress={() => onPickFolder()}
          />
          <SettingsRow
            theme={theme}
            icon="backup-restore"
            label={busy ? 'Backing up…' : 'Backup now'}
            hint="Copy the current habit.json into .backups"
            onPress={backupNow}
          />
          <SettingsRow
            theme={theme}
            icon="autorenew"
            label="Auto-sync"
            hint="Reload habit.json when the folder changes (Syncthing)"
            control={
              <Switch
                value={autoSync}
                onValueChange={onSetAutoSync}
                trackColor={{ true: theme.flowState, false: theme.rowFillSelected }}
                thumbColor="#ffffff"
                accessibilityLabel="Auto sync"
              />
            }
          />
          {/* The store has ALWAYS tracked Syncthing's conflict copies
              (state.conflicts, refreshed on every poll) — but until now no
              screen ever showed them. Desktop surfaces conflicts in its
              Settings → Data tab and with an amber chip in the nav; this is
              the mobile counterpart. */}
          {state.conflicts && state.conflicts.length > 0 ? (
            <View
              style={{
                marginTop: SPACING.sm,
                borderWidth: 1,
                borderColor: ACCENTS.warning,
                backgroundColor: 'rgba(251,191,36,0.12)',
                borderRadius: 12,
                padding: SPACING.md
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Icon name="sync-alert" size={20} color={ACCENTS.warning} />
                <Text style={{ color: theme.textPrimary, fontSize: 13.5, fontWeight: '700', flex: 1 }}>
                  Sync conflict copies detected
                </Text>
              </View>
              <Text style={{ color: theme.textSecondary, fontSize: 12, lineHeight: 17, marginTop: 6 }}>
                {state.conflicts.length} conflict file{state.conflicts.length > 1 ? 's were' : ' was'} created next to
                habit.json — another device saved changes at the same moment. The copies hold the other device's
                edits: open your sync folder, compare, and keep what you want. This list refreshes on its own.
              </Text>
              <Text style={{ color: theme.textMuted, fontSize: 11, lineHeight: 15, marginTop: 6 }} numberOfLines={4}>
                {state.conflicts.join('\n')}
              </Text>
            </View>
          ) : null}
        </SectionCard>

        {/* ---- Reminders (2026-10-22 notification system) ---- */}
        <SectionCard theme={theme} title="Reminders">
          <Text style={{ color: theme.textSecondary, ...TYPE.caption, marginBottom: SPACING.sm }}>
            Optional per-habit reminders, scheduled locally on this phone. Habit Tracker
            never connects to the internet — reminders work fully offline.
          </Text>
          <SettingsRow
            theme={theme}
            icon="bell-outline"
            label="Habit reminders"
            hint={
              permBlocked
                ? 'Android is blocking notifications for this app'
                : 'Master switch — each habit opts in from its editor'
            }
            control={
              <Switch
                value={notif.enabled}
                onValueChange={setRemindersEnabled}
                trackColor={{ true: theme.flowState, false: theme.rowFillSelected }}
                thumbColor="#ffffff"
                accessibilityLabel="Habit reminders"
              />
            }
          />
          {permBlocked ? (
            <Pressable
              onPress={() =>
                Linking.openSettings().catch(() => setSnack('Could not open the notification settings'))
              }
              style={{
                borderWidth: 1,
                borderColor: ACCENTS.warning,
                backgroundColor: 'rgba(251,191,36,0.12)',
                borderRadius: 12,
                padding: SPACING.md,
                marginBottom: SPACING.sm
              }}
              accessibilityRole="button"
              accessibilityLabel="Open notification settings"
            >
              <Text style={{ color: theme.textPrimary, fontSize: 12.5, lineHeight: 17 }}>
                Notifications are turned off for Habit Tracker in Android. Tap here to open
                the app’s notification settings and allow them, then come back.
              </Text>
            </Pressable>
          ) : null}
          <SettingsRow
            theme={theme}
            icon="clock-outline"
            label="Default reminder time"
            hint="Used by habits that don\u2019t pick their own time"
          />
          <View style={{ alignItems: 'flex-start', marginTop: -6, marginBottom: SPACING.sm }}>
            <TimeField
              theme={theme}
              value={notif.defaultTime}
              onChange={setDefaultReminderTime}
              accessibilityLabel="Default reminder time"
            />
          </View>
          <SettingsRow
            theme={theme}
            icon="message-text-outline"
            label="Default reminder message"
            hint="The text every reminder shows when the time is up"
          />
          <View style={{ marginTop: -8, marginBottom: SPACING.sm }}>
            <TextInput
              style={{
                borderWidth: 1,
                borderColor: theme.border,
                borderRadius: 10,
                paddingHorizontal: SPACING.md,
                paddingVertical: 9,
                color: theme.textPrimary,
                fontSize: 14,
                backgroundColor: theme.bgSecondary
              }}
              value={notif.reminderMessage === DEFAULT_REMINDER_MESSAGE ? '' : notif.reminderMessage}
              onChangeText={setDefaultReminderMessage}
              placeholder={DEFAULT_REMINDER_MESSAGE}
              placeholderTextColor={theme.textMuted}
              maxLength={REMINDER_MAX_MESSAGE_LEN}
              accessibilityLabel="Default reminder message"
            />
            <Text style={{ color: theme.textMuted, ...TYPE.caption, marginTop: 4 }}>
              Habits can carry their own message from their editor. Leave empty for the built-in default.
            </Text>
          </View>
          <SettingsRow
            theme={theme}
            icon="send-outline"
            label="Send a test reminder"
            hint="Check that reminders look and sound right"
            onPress={testReminder}
          />
          <Text style={{ color: theme.textMuted, ...TYPE.caption, marginTop: SPACING.xs }}>
            Reminders fire only on days a habit is due, skip the day once it’s checked
            off, and are re-armed every time you open the app.
          </Text>
        </SectionCard>

        {/* ---- Motivational nudges (v1.2.0) ---- */}
        <SectionCard theme={theme} title="Motivational nudges">
          <Text style={{ color: theme.textSecondary, ...TYPE.caption, marginBottom: SPACING.sm }}>
            An extra message a while AFTER a habit’s due time — fired only while it is
            still unchecked, and cancelled the moment you check it off. Each habit opts
            in from its editor and can carry its own message.
          </Text>
          <SettingsRow
            theme={theme}
            icon="fire-alert"
            label="Nudges"
            hint="Master switch — each habit opts in from its editor"
            control={
              <Switch
                value={notif.nudgeEnabled}
                onValueChange={value => setNudgeSetting({ nudgeEnabled: value })}
                trackColor={{ true: theme.flowState, false: theme.rowFillSelected }}
                thumbColor="#ffffff"
                accessibilityLabel="Motivational nudges"
              />
            }
          />
          <SettingsRow
            theme={theme}
            icon="timer-sand"
            label="Default delay after due time"
            hint="Habits can override this with their own delay"
          />
          <View style={{ marginTop: -4, marginBottom: SPACING.xs }}>
            <Segmented
              theme={theme}
              options={NUDGE_DELAY_OPTIONS.map(d => ({ label: d < 60 ? `${d}m` : `${d / 60}h`, value: d }))}
              value={notif.nudgeDelayMinutes}
              onChange={value => setNudgeSetting({ nudgeDelayMinutes: value })}
              accessibilityLabel="Default nudge delay"
            />
          </View>
          <Text style={{ color: theme.textMuted, ...TYPE.caption, marginTop: SPACING.xs }}>
            Like reminders, nudges are plain local notifications — no account, no servers,
            no internet use.
          </Text>
        </SectionCard>

        {/* ---- Strength training (v1.2.0) ---- */}
        <SectionCard theme={theme} title="Strength training">
          <Text style={{ color: theme.textSecondary, ...TYPE.caption, marginBottom: SPACING.sm }}>
            Weight unit shown in workout logs. Weight is optional per set — bodyweight
            exercises simply leave it empty.
          </Text>
          <Segmented
            theme={theme}
            options={[
              { label: 'Kilograms (kg)', value: 'kg' },
              { label: 'Pounds (lb)', value: 'lb' }
            ]}
            value={units}
            onChange={setUnits}
            accessibilityLabel="Weight unit"
          />
        </SectionCard>

        {/* ---- Completion feedback (v1.4.0) ---- */}
        <SectionCard theme={theme} title="Completion feedback">
          <Text style={{ color: theme.textSecondary, ...TYPE.caption, marginBottom: SPACING.sm }}>
            A short chime and a little pop animation every time a habit is checked off —
            alongside the existing haptic tick.
          </Text>
          <SettingsRow
            theme={theme}
            icon="music-note-outline"
            label="Play a sound on check-in"
            hint="A tiny bundled chime — fully offline"
            control={
              <Switch
                value={settings.completionSound !== false}
                onValueChange={setCompletionSound}
                trackColor={{ true: theme.flowState, false: theme.rowFillSelected }}
                thumbColor="#ffffff"
                accessibilityLabel="Play a sound on check-in"
              />
            }
          />
        </SectionCard>

        {/* ---- Appearance ---- */}
        <SectionCard theme={theme} title="Appearance">
          <Text style={{ color: theme.textSecondary, ...TYPE.caption, marginBottom: SPACING.sm }}>
            Light, dark, or follow your system setting.
          </Text>
          <Segmented
            theme={theme}
            options={[
              { label: 'System', value: 'system' },
              { label: 'Light', value: 'light' },
              { label: 'Dark', value: 'dark' }
            ]}
            value={themeValue || 'system'}
            onChange={onThemeChange}
            accessibilityLabel="Theme"
          />
        </SectionCard>

        {/* ---- Calendar ---- */}
        <SectionCard theme={theme} title="Calendar">
          <Text style={{ color: theme.textSecondary, ...TYPE.caption, marginBottom: SPACING.sm }}>
            Used by streak and weekly-goal math.
          </Text>
          <Segmented
            theme={theme}
            options={[
              { label: 'Monday', value: 1 },
              { label: 'Sunday', value: 0 }
            ]}
            value={weekStartsOn}
            onChange={setWeekStart}
            accessibilityLabel="Week starts on"
          />
          <View style={{ marginTop: SPACING.md }}>
            <SettingsRow
              theme={theme}
              icon="weather-sunset-down"
              label="Day ends at"
              hint="Late-night check-ins still count for the day that just ended"
            />
            <View style={{ alignItems: 'flex-start', marginTop: -6 }}>
              <TimeField
                theme={theme}
                value={resolveDayEndTime(settings)}
                onChange={setDayEndTime}
                accessibilityLabel="Day ends at"
              />
            </View>
            <Text style={{ color: theme.textMuted, ...TYPE.caption, marginTop: 4 }}>
              With the default {DEFAULT_DAY_END_TIME} a 00:45 check-in still counts for the evening that just
              ended — set 00:00 for a classic midnight rollover. Applies to check-ins, the Today
              screen and reminders, on Android and Windows alike.
            </Text>
          </View>
        </SectionCard>

        {/* ---- About ---- */}
        <SectionCard theme={theme} title="About">
          <Text style={{ color: theme.textSecondary, ...TYPE.secondary, lineHeight: 21 }}>
            Habit Tracker — a local-first habit app. Everything lives in one habit.json you can
            sync between devices (Syncthing works great). Habits can repeat as often as you
            like — once a day, twice a day with a best time for each occurrence, every other
            day, weekly, monthly…
          </Text>
          <View style={{ marginTop: SPACING.md }}>
            <SettingsRow
              theme={theme}
              icon="code-json"
              label="Schema version"
              control={
                <Text style={{ color: theme.textSecondary, ...TYPE.bodyStrong }}>
                  {(data && data.schemaVersion) ?? 1}
                </Text>
              }
            />
          </View>
        </SectionCard>
      </ScrollView>

      <Snackbar theme={theme} message={snack} onDone={() => setSnack('')} />
    </View>
  )
}
