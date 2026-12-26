import { describe, it, expect } from 'vitest';
import * as keys from '../storageKeys';

describe('storageKeys', () => {
  it('keeps the stored key names, so saved data stays readable', () => {
    expect({ ...keys }).toEqual({
      STORAGE_OBSERVATIONS_KEY: 'fertility_care_observations',
      STORAGE_RECOVERY_KEY: 'fertility_care_observations_recovery',
      STORAGE_UNDO_KEY: 'fertility_care_observations_undo',
      STORAGE_LAST_BACKUP_KEY: 'fertility_care_last_backup',
      STORAGE_BACKUP_REMINDER_START_KEY: 'fertility_care_backup_reminder_start',
      STORAGE_BACKUP_SNOOZED_UNTIL_KEY: 'fertility_care_backup_snoozed_until',
      STORAGE_OBSERVATIONS_MARK_KEY: 'fertility_care_observations_mark',
      STORAGE_SYNC_STATE_KEY: 'fertility_care_sync_state',
      STORAGE_SYNC_CONFLICTS_KEY: 'fertility_care_sync_conflicts',
      STORAGE_SHARED_CHART_KEY: 'fertility_care_shared_chart',
      STORAGE_SHARED_READ_KEY: 'fertility_care_shared_read',
      STORAGE_LAST_SYNC_KEY: 'fertility_care_last_sync',
      STORAGE_LAST_SYNC_AT_KEY: 'fertility_care_last_sync_at',
      STORAGE_LANGUAGE_KEY: 'fertility_care_lang',
      STORAGE_THEME_KEY: 'fertility_care_theme',
      STORAGE_ENTRY_MODE_KEY: 'fertility_care_entry_mode',
      LAST_SEEN_VERSION_KEY: 'fertility_tracker_last_seen_version',
      STORAGE_HAS_SEEN_WELCOME_KEY: 'fertility_tracker_has_seen_welcome',
      STORAGE_INSTALL_BANNER_CLOSED_KEY: 'fertility_tracker_install_banner_closed',
      STORAGE_SHORTCUTS_OFF_KEY: 'fertility_tracker_shortcuts_off',
      STORAGE_BADGE_ON_KEY: 'fertility_tracker_badge_on',
      STORAGE_CHART_HINT_SEEN_KEY: 'fertility_tracker_chart_hint_seen',
      STORAGE_HAPTICS_OFF_KEY: 'fertility_tracker_haptics_off',
      STORAGE_AUTO_BACKUP_KEY: 'fertility_tracker_auto_backup',
      STORAGE_SNAPSHOTS_KEY: 'fertility_tracker_snapshots',
      STORAGE_SYNC_ACTIVITY_KEY: 'fertility_tracker_sync_activity',
      STORAGE_LOG_DRAFT_KEY: 'fertility_tracker_log_draft',
      STORAGE_LOCK_KEY: 'fertility_tracker_lock',
      STORAGE_SIGHTINGS_KEY: 'fertility_tracker_sightings',
      STORAGE_LEFT_EMPTY_KEY: 'fertility_tracker_left_empty',
      STORAGE_UNUSUAL_NEWS_SEEN_KEY: 'fertility_tracker_unusual_news_seen',
    });
  });
});
