import { useState } from 'react'
import { applyTheme, readStoredTheme } from '../theme'
import {
  notificationSettings,
  DEFAULT_SETTINGS_NOTIFICATIONS,
  DEFAULT_REMINDER_MESSAGE,
  NUDGE_DELAY_OPTIONS,
  REMINDER_MAX_MESSAGE_LEN,
  resolveDayEndTime,
  DEFAULT_DAY_END_TIME
} from '@habit-tracker/core'

// Settings — lean habit-app settings: data file, appearance, calendar.
// (Retired task-management settings — difficulties, scoring, dashboard
// cards, marker spacing — were removed with the task model.)

function Settings({ data, onSave, dataFile, conflicts, onBackupNow, onOpenFolder, onChangeDataFolder, autoSync, onToggleAutoSync }) {
  const [activeTab, setActiveTab] = useState('data')
  const [moveStatus, setMoveStatus] = useState(null) // null | 'choosing' | 'confirming' | 'moving'
  const [pendingFolder, setPendingFolder] = useState(null)
  const [error, setError] = useState('')

  const settings = data?.settings || {}
  const theme = settings.theme || readStoredTheme()
  const notif = notificationSettings(data)

  const updateNotificationSetting = (patch) => {
    onSave({
      ...data,
      settings: {
        ...settings,
        notifications: {
          ...DEFAULT_SETTINGS_NOTIFICATIONS,
          ...(settings.notifications || {}),
          ...patch
        }
      },
      meta: { ...(data?.meta || {}), updatedAt: new Date().toISOString() }
    })
  }

  const updateSetting = (key, value) => {
    onSave({
      ...data,
      settings: { ...settings, [key]: value },
      meta: { ...(data?.meta || {}), updatedAt: new Date().toISOString() }
    })
  }

  const handleThemeChange = (value) => {
    applyTheme(value)
    updateSetting('theme', value)
  }

  const handleChangeFolderClick = async () => {
    setMoveStatus('choosing')
    setError('')
    try {
      const folderPath = await window.api.chooseDataFolder()
      if (folderPath) {
        setPendingFolder(folderPath)
        setMoveStatus('confirming')
      } else {
        setMoveStatus(null)
      }
    } catch (err) {
      setError('Failed to select folder: ' + (err.message || err))
      setMoveStatus(null)
    }
  }

  const confirmMove = async () => {
    setMoveStatus('moving')
    setError('')
    try {
      const result = await onChangeDataFolder(pendingFolder)
      if (!result || !result.success) {
        throw new Error(result && result.error ? result.error : 'Move failed')
      }
      setMoveStatus('success')
    } catch (err) {
      setError('Failed to move data: ' + (err.message || err))
      setMoveStatus(null)
    }
  }

  const cancelMove = () => {
    setMoveStatus(null)
    setPendingFolder(null)
    setError('')
  }

  return (
    <div className="settings-container">
      <h2>Settings</h2>

      <div className="settings-tabs">
        <button className={`tab ${activeTab === 'data' ? 'active' : ''}`} onClick={() => setActiveTab('data')}>Data</button>
        <button className={`tab ${activeTab === 'notifications' ? 'active' : ''}`} onClick={() => setActiveTab('notifications')}>Notifications</button>
        <button className={`tab ${activeTab === 'strength' ? 'active' : ''}`} onClick={() => setActiveTab('strength')}>Strength</button>
        <button className={`tab ${activeTab === 'appearance' ? 'active' : ''}`} onClick={() => setActiveTab('appearance')}>Appearance</button>
        <button className={`tab ${activeTab === 'calendar' ? 'active' : ''}`} onClick={() => setActiveTab('calendar')}>Calendar</button>
        <button className={`tab ${activeTab === 'about' ? 'active' : ''}`} onClick={() => setActiveTab('about')}>About</button>
      </div>

      <div className="settings-content scrollable">
        {activeTab === 'data' && (
          <div className="settings-section">
            <h3>Data File</h3>
            <div className="setting-item">
              <label>Current Data Folder</label>
              <div className="file-path">{dataFile ? dataFile.replace(/[\\/][^\\/]+$/, '') : 'Not set'}</div>
            </div>
            <div className="setting-item">
              <label>Data File</label>
              <div className="file-path" style={{ fontSize: '0.85em', opacity: 0.8 }}>{dataFile || 'Not set'}</div>
            </div>

            <div className="data-actions">
              <button className="action-btn" onClick={onOpenFolder}>Open Data Folder</button>
              <button className="action-btn" onClick={onBackupNow}>Backup Now</button>
              <button className="action-btn" onClick={handleChangeFolderClick} disabled={moveStatus === 'moving'}>
                {moveStatus === 'moving' ? 'Moving…' : 'Change Data Folder'}
              </button>
            </div>

            {moveStatus === 'confirming' && pendingFolder && (
              <div className="folder-confirm-dialog">
                <p><strong>Move your data to:</strong></p>
                <div className="file-path">{pendingFolder}</div>
                <p className="setting-note">
                  A backup will be created first. Your <code>habit.json</code> will be copied to the new folder
                  and the app will switch to using that location.
                </p>
                <div className="data-actions">
                  <button className="action-btn" onClick={confirmMove}>Confirm Move</button>
                  <button className="action-btn" onClick={cancelMove}>Cancel</button>
                </div>
              </div>
            )}

            {moveStatus === 'success' && (
              <div className="folder-move-success">
                Data moved successfully. The new location will take full effect on the next save.
              </div>
            )}

            {error && <div className="error-message" style={{ marginTop: '8px' }}>{error}</div>}

            <div className="setting-item" style={{ marginTop: '16px' }}>
              <label className="sync-toggle-label">
                <span>Auto-Sync File Watching</span>
                <label className="toggle-switch">
                  <input
                    type="checkbox"
                    checked={autoSync}
                    onChange={e => onToggleAutoSync(e.target.checked)}
                  />
                  <span className="toggle-slider"></span>
                </label>
              </label>
              <p className="setting-note">
                Watch habit.json for external changes (e.g. Syncthing) and reload automatically.
              </p>
            </div>

            {conflicts && conflicts.length > 0 && (
              <div className="setting-item">
                <label>⚠️ Sync Conflicts Detected</label>
                <div className="conflict-list">
                  {conflicts.map((c, i) => (
                    <div key={i} className="conflict-item">{c}</div>
                  ))}
                </div>
                <p className="setting-note">
                  Conflict copies were found next to your data file. Resolve them in the folder,
                  then remove the copies.
                </p>
              </div>
            )}
          </div>
        )}

        {activeTab === 'notifications' && (
          <div className="settings-section">
            <h3>Reminders</h3>
            <p className="setting-note">
              Per-habit local notifications. On Android they fire on time through OS alarms;
              here they appear as desktop toasts while Habit Tracker is running. The same
              settings apply on both devices — each habit opts in from its editor.
            </p>
            <div className="setting-item">
              <label className="sync-toggle-label">
                <span>Habit reminders (master switch)</span>
                <label className="toggle-switch">
                  <input
                    type="checkbox"
                    checked={notif.enabled}
                    onChange={e => updateNotificationSetting({ enabled: e.target.checked })}
                  />
                  <span className="toggle-slider"></span>
                </label>
              </label>
            </div>
            <div className="setting-item">
              <label>Default reminder time</label>
              <input
                type="time"
                value={notif.defaultTime}
                onChange={e => updateNotificationSetting({ defaultTime: e.target.value || '09:00' })}
                aria-label="Default reminder time"
              />
              <p className="setting-note">Used by habits that don’t pick their own time.</p>
            </div>

            <div className="setting-item">
              <label htmlFor="default-reminder-message">Default reminder message</label>
              <input
                id="default-reminder-message"
                type="text"
                value={notif.reminderMessage === DEFAULT_REMINDER_MESSAGE ? '' : notif.reminderMessage}
                onChange={e => updateNotificationSetting({ reminderMessage: e.target.value })}
                placeholder={DEFAULT_REMINDER_MESSAGE}
                maxLength={REMINDER_MAX_MESSAGE_LEN}
                aria-label="Default reminder message"
                data-testid="default-reminder-message"
              />
              <p className="setting-note">
                The text every reminder shows when the time is up (unless a habit carries its own
                message in its editor). Leave empty for the built-in default.
              </p>
            </div>

            <h3 style={{ marginTop: 18 }}>Completion feedback</h3>
            <div className="setting-item">
              <label className="sync-toggle-label">
                <span>Play a sound on check-in</span>
                <label className="toggle-switch">
                  <input
                    type="checkbox"
                    checked={settings.completionSound !== false}
                    onChange={e => updateSetting('completionSound', e.target.checked)}
                    aria-label="Play a sound on check-in"
                    data-testid="completion-sound-toggle"
                  />
                  <span className="toggle-slider"></span>
                </label>
              </label>
              <p className="setting-note">
                A short chime and a little pop animation every time a habit is checked off.
              </p>
            </div>

            <h3 style={{ marginTop: 18 }}>Motivational nudges</h3>
            <p className="setting-note">
              An extra message a while AFTER a habit’s due time — fired only while it is still
              unchecked, and cancelled the moment you check it off. Each habit opts in and can
              carry its own message.
            </p>
            <div className="setting-item">
              <label className="sync-toggle-label">
                <span>Nudges (master switch)</span>
                <label className="toggle-switch">
                  <input
                    type="checkbox"
                    checked={notif.nudgeEnabled}
                    onChange={e => updateNotificationSetting({ nudgeEnabled: e.target.checked })}
                  />
                  <span className="toggle-slider"></span>
                </label>
              </label>
            </div>
            <div className="setting-item">
              <label>Default delay after due time</label>
              <select
                value={notif.nudgeDelayMinutes}
                onChange={e => updateNotificationSetting({ nudgeDelayMinutes: parseInt(e.target.value, 10) })}
                aria-label="Default nudge delay"
              >
                {NUDGE_DELAY_OPTIONS.map(d => (
                  <option key={d} value={d}>{d < 60 ? `${d} minutes` : `${d / 60} hour${d > 60 ? 's' : ''}`}</option>
                ))}
              </select>
              <p className="setting-note">Habits can override this with their own delay.</p>
            </div>

            <h3 style={{ marginTop: 18 }}>Test</h3>
            <div className="setting-item">
              <div className="data-actions">
                <button
                  className="action-btn"
                  onClick={() => {
                    if (typeof window.api?.showNotification === 'function') {
                      window.api.showNotification('⏰ Habit Tracker', 'This is a reminder — “time to check it off.”').catch(() => {})
                      window.api.showNotification('💪 Habit Tracker', 'And this is a motivational nudge — what you’ll see when a habit is still unchecked after its due time.').catch(() => {})
                    }
                  }}
                >
                  Show sample notifications
                </button>
              </div>
              <p className="setting-note">Everything is local — no account, no servers, no internet use.</p>
            </div>
          </div>
        )}

        {activeTab === 'strength' && (
          <div className="settings-section">
            <h3>Strength training</h3>
            <div className="setting-item">
              <label>Weight unit</label>
              <select
                value={settings.units === 'lb' ? 'lb' : 'kg'}
                onChange={e => updateSetting('units', e.target.value)}
                aria-label="Weight unit"
              >
                <option value="kg">Kilograms (kg)</option>
                <option value="lb">Pounds (lb)</option>
              </select>
              <p className="setting-note">
                Shown in workout logs. Weight is optional per set — bodyweight exercises simply
                leave it empty (dip-belt and barbell sets are where it matters).
              </p>
            </div>
          </div>
        )}

        {activeTab === 'appearance' && (
          <div className="settings-section">
            <h3>Appearance</h3>
            <div className="setting-item">
              <label>Theme</label>
              <select value={theme} onChange={e => handleThemeChange(e.target.value)}>
                <option value="system">System</option>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
              <p className="setting-note">Light, dark, or follow your OS setting.</p>
            </div>
          </div>
        )}

        {activeTab === 'calendar' && (
          <div className="settings-section">
            <h3>Calendar</h3>
            <div className="setting-item">
              <label>Week Starts On</label>
              <select
                value={settings.weekStartsOn ?? 1}
                onChange={e => updateSetting('weekStartsOn', parseInt(e.target.value, 10))}
              >
                <option value={1}>Monday</option>
                <option value={0}>Sunday</option>
              </select>
              <p className="setting-note">Used by streak and weekly-goal math.</p>
            </div>
            <div className="setting-item">
              <label htmlFor="day-end-time">Day Ends At</label>
              <input
                id="day-end-time"
                type="time"
                value={resolveDayEndTime(settings)}
                onChange={e => updateSetting('dayEndTime', e.target.value || DEFAULT_DAY_END_TIME)}
                aria-label="Day ends at"
                data-testid="day-end-time"
              />
              <p className="setting-note">
                The moment one day rolls into the next. With the default {DEFAULT_DAY_END_TIME} a
                00:45 check-in still counts for the evening that just ended — set 00:00 for a
                classic midnight rollover. Applies to check-ins, the Today page and reminders,
                on Windows and Android alike.
              </p>
            </div>
          </div>
        )}

        {activeTab === 'about' && (
          <div className="settings-section">
            <h3>About</h3>
            <div className="setting-item">
              <p className="setting-note" style={{ maxWidth: '46ch', lineHeight: 1.6 }}>
                Habit Tracker — a local-first habit app. Everything lives in one
                <code> habit.json</code> you can sync between devices (Syncthing works great).
                Habits can repeat as often as you like — once a day, twice a day with a best
                time for each occurrence, every other day, weekly, monthly…
              </p>
            </div>
            <div className="setting-item">
              <label>Schema Version</label>
              <div className="file-path">{data?.schemaVersion ?? 1}</div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export default Settings
