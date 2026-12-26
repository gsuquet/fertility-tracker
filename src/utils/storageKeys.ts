/**
 * The `localStorage` keys of the app. Each key is defined here one time.
 * Do not change a value: saved data uses these names.
 */
export const STORAGE_OBSERVATIONS_KEY = 'fertility_care_observations';
export const STORAGE_RECOVERY_KEY = 'fertility_care_observations_recovery';
export const STORAGE_UNDO_KEY = 'fertility_care_observations_undo';
export const STORAGE_LAST_BACKUP_KEY = 'fertility_care_last_backup';
export const STORAGE_BACKUP_REMINDER_START_KEY = 'fertility_care_backup_reminder_start';
export const STORAGE_BACKUP_SNOOZED_UNTIL_KEY = 'fertility_care_backup_snoozed_until';
export const STORAGE_OBSERVATIONS_MARK_KEY = 'fertility_care_observations_mark';
export const STORAGE_SYNC_STATE_KEY = 'fertility_care_sync_state';
export const STORAGE_SYNC_CONFLICTS_KEY = 'fertility_care_sync_conflicts';
export const STORAGE_SHARED_CHART_KEY = 'fertility_care_shared_chart';
export const STORAGE_SHARED_READ_KEY = 'fertility_care_shared_read';
export const STORAGE_LAST_SYNC_KEY = 'fertility_care_last_sync';
export const STORAGE_LAST_SYNC_AT_KEY = 'fertility_care_last_sync_at';
export const STORAGE_LANGUAGE_KEY = 'fertility_care_lang';
export const STORAGE_THEME_KEY = 'fertility_care_theme';
export const STORAGE_ENTRY_MODE_KEY = 'fertility_care_entry_mode';
export const LAST_SEEN_VERSION_KEY = 'fertility_tracker_last_seen_version';
export const STORAGE_HAS_SEEN_WELCOME_KEY = 'fertility_tracker_has_seen_welcome';
export const STORAGE_INSTALL_BANNER_CLOSED_KEY = 'fertility_tracker_install_banner_closed';
export const STORAGE_SHORTCUTS_OFF_KEY = 'fertility_tracker_shortcuts_off';
export const STORAGE_BADGE_ON_KEY = 'fertility_tracker_badge_on';
export const STORAGE_HAPTICS_OFF_KEY = 'fertility_tracker_haptics_off';
export const STORAGE_CHART_HINT_SEEN_KEY = 'fertility_tracker_chart_hint_seen';
export const STORAGE_AUTO_BACKUP_KEY = 'fertility_tracker_auto_backup';
export const STORAGE_SNAPSHOTS_KEY = 'fertility_tracker_snapshots';
export const STORAGE_SYNC_ACTIVITY_KEY = 'fertility_tracker_sync_activity';
/** The day that was open in the form, not saved, when the app locked (src/ui/state/logDraft.ts). */
export const STORAGE_LOG_DRAFT_KEY = 'fertility_tracker_log_draft';
/** What the person saw in the day, on this device only (src/domain/sightings.ts). */
export const STORAGE_SIGHTINGS_KEY = 'fertility_tracker_sightings';
/** The days without a code that the app does not ask about again. */
export const STORAGE_LEFT_EMPTY_KEY = 'fertility_tracker_left_empty';
/** The message about the count of three after unusual bleeding was closed, or was not needed. */
export const STORAGE_UNUSUAL_NEWS_SEEN_KEY = 'fertility_tracker_unusual_news_seen';
/** The app lock record (src/domain/appLock.ts). It stays plain: the lock screen reads it. */
export const STORAGE_LOCK_KEY = 'fertility_tracker_lock';
