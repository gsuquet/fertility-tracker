import { createRoot, flush } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { serializeObservations } from '../../../domain/storageFormat';
import { createLock } from '../../../domain/appLock';
import { makeObservation } from '../../../test/factories';
import { limitStorage } from '../../../test/storageQuota';
import * as storage from '../../../utils/storage';
import { addDays, getTodayStr } from '../../../utils/dateUtils';
import {
  STORAGE_BACKUP_REMINDER_START_KEY,
  STORAGE_BACKUP_SNOOZED_UNTIL_KEY,
  STORAGE_LAST_BACKUP_KEY,
  STORAGE_LAST_SYNC_KEY,
  STORAGE_LOCK_KEY,
  STORAGE_OBSERVATIONS_KEY,
  STORAGE_RECOVERY_KEY,
  STORAGE_UNDO_KEY,
} from '../../../utils/storageKeys';
import { createCycleData } from '../cycleData';

const disposers: (() => void)[] = [];
afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose();
  vi.restoreAllMocks();
});

const open = () =>
  createRoot(dispose => {
    disposers.push(dispose);
    const data = createCycleData();
    flush();
    return data;
  });

const day = (date: string, extra: Record<string, unknown> = {}) =>
  makeObservation({ id: `obs_${date}`, date, ...extra });

const store = (list: ReturnType<typeof day>[]) =>
  localStorage.setItem(STORAGE_OBSERVATIONS_KEY, serializeObservations(list));

const saved = () => JSON.parse(localStorage.getItem(STORAGE_OBSERVATIONS_KEY) ?? 'null');

describe('createCycleData', () => {
  it('starts empty, then saves, replaces and deletes a day', () => {
    const data = open();
    expect(data.observations()).toEqual([]);
    expect(data.selectedCycleId()).toBe('all');
    data.saveObservation({ date: '2026-10-01', bleeding: 'H' });
    data.saveObservation({ date: '2026-10-02', stretch: '10', modifiers: ['K'] });
    data.saveObservation({ date: '2026-10-02', stretch: '0' });
    flush();
    expect(data.observations().map(o => [o.date, o.codeString])).toEqual([
      ['2026-10-01', 'H'],
      ['2026-10-02', '0'],
    ]);
    expect(saved()).toHaveLength(2);
    expect(localStorage.getItem(STORAGE_BACKUP_REMINDER_START_KEY)).toBe(getTodayStr());
    const undo = data.deleteObservation(data.observations()[1]?.id as string);
    flush();
    expect(data.observations()).toHaveLength(1);
    undo();
    flush();
    expect(saved()).toHaveLength(2);
  });

  it('keeps one manual Peak Day in a cycle', () => {
    store([day('2026-10-01', { bleeding: 'H' }), day('2026-10-05', { isManualPeak: true })]);
    const data = open();
    data.saveObservation({ date: '2026-10-06', isManualPeak: true });
    flush();
    expect(
      data
        .observations()
        .filter(o => o.isManualPeak)
        .map(o => o.date)
    ).toEqual(['2026-10-06']);
  });

  it('selects a cycle, and falls back to the newest cycle', () => {
    const data = open();
    data.loadDemoData();
    flush();
    const [newest, older] = data.cycles();
    expect(data.selectedCycleId()).toBe(newest?.id);
    data.selectCycle(older?.id as string);
    flush();
    expect(data.selectedCycleId()).toBe(older?.id);
    data.selectCycle('all');
    flush();
    expect(data.selectedCycleId()).toBe('all');
    data.selectCycle('gone');
    flush();
    expect(data.selectedCycleId()).toBe(newest?.id);
  });

  it('imports a backup, and undoes the last change', () => {
    store([day('2026-10-01', { bleeding: 'H' })]);
    const data = open();
    expect(data.importDataJson('not json')).toBeUndefined();
    data.importDataJson(serializeObservations([day('2026-11-01')]));
    const undo = data.importDataJson(serializeObservations([day('2026-11-02')]), 'merge');
    flush();
    expect(data.observations().map(o => o.date)).toEqual(['2026-11-01', '2026-11-02']);
    expect(data.exportDataJson()).toBe(serializeObservations(data.observations(), 2));
    undo?.();
    flush();
    expect(data.observations().map(o => o.date)).toEqual(['2026-11-01']);
  });

  it('loads the demo, and a delete of all data keeps no copy', () => {
    localStorage.setItem(STORAGE_RECOVERY_KEY, 'old');
    localStorage.setItem(STORAGE_UNDO_KEY, serializeObservations([day('2026-09-01')]));
    const data = open();
    data.loadDemoData();
    flush();
    expect(data.observations()).toHaveLength(56);
    expect(localStorage.getItem(STORAGE_BACKUP_REMINDER_START_KEY)).toBeNull();
    data.clearAllData();
    flush();
    expect(data.observations()).toEqual([]);
    expect(localStorage.getItem(STORAGE_UNDO_KEY)).toBeNull();
    expect(localStorage.getItem(STORAGE_RECOVERY_KEY)).toBeNull();
    expect(data.recoveryData()).toBeNull();
  });

  it('keeps unreadable data, and deletes the copy on dismiss', () => {
    localStorage.setItem(STORAGE_OBSERVATIONS_KEY, '{broken');
    const data = open();
    expect(data.recoveryData()).toBe('{broken');
    expect(data.recoveryKept).toBe(true);
    expect(localStorage.getItem(STORAGE_OBSERVATIONS_KEY)).toBe('{broken');
    data.dismissRecovery();
    flush();
    expect(data.recoveryData()).toBeNull();
    expect(localStorage.getItem(STORAGE_RECOVERY_KEY)).toBeNull();
  });

  it('only hides the notice when no copy could be kept', () => {
    localStorage.setItem(STORAGE_OBSERVATIONS_KEY, '{broken');
    vi.spyOn(storage, 'writeStorage').mockReturnValue(false);
    const data = open();
    expect(data.recoveryKept).toBe(false);
    data.dismissRecovery();
    flush();
    expect(data.recoveryData()).toBeNull();
  });

  it('tells when the browser refused a write', () => {
    const data = open();
    vi.spyOn(storage, 'writeStorage').mockReturnValue(false);
    data.saveObservation({ date: '2026-10-01' });
    flush();
    expect(data.saveFailed()).toBe(true);
    expect(data.applySyncedObservations([{ date: '2026-10-02' }])).toBe(false);
  });

  it('records the backup, the snooze and the sync dates', () => {
    const data = open();
    data.markBackedUp();
    data.snoozeBackupReminder();
    data.markSynced();
    flush();
    const today = getTodayStr();
    expect(data.lastBackupDate()).toBe(today);
    expect(localStorage.getItem(STORAGE_LAST_BACKUP_KEY)).toBe(today);
    expect(localStorage.getItem(STORAGE_BACKUP_SNOOZED_UNTIL_KEY)).toBe(addDays(today, 7));
    expect(data.lastSyncDate()).toBe(localStorage.getItem(STORAGE_LAST_SYNC_KEY));
  });

  it('applies a sync result with the ids of the device', () => {
    store([day('2026-10-01', { bleeding: 'H' })]);
    localStorage.setItem(STORAGE_BACKUP_REMINDER_START_KEY, '2026-01-01');
    const data = open();
    expect(data.applySyncedObservations([{ date: '2026-10-01', bleeding: 'M' }])).toBe(true);
    flush();
    expect(data.observations()[0]?.id).toBe('obs_2026-10-01');
  });

  it('keeps the days of a sync at the undo of each change', () => {
    const remote = { date: '2026-10-20', stretch: '0' as const };
    const backup = serializeObservations([day('2026-11-01')]);
    const changes: ((data: ReturnType<typeof open>) => (() => void) | undefined)[] = [
      data => data.saveObservation({ date: '2026-10-02', bleeding: 'M' }),
      data => data.saveObservation({ date: '2026-10-01', bleeding: 'L' }),
      data => data.deleteObservation('obs_2026-10-01'),
      data => data.restore([day('2026-09-01')]),
      data => data.importDataJson(backup),
      data => data.importDataJson(backup, 'merge'),
      data => data.clearAllData(),
    ];
    for (const change of changes) {
      store([day('2026-10-01', { bleeding: 'H' })]);
      const data = open();
      const undo = change(data);
      data.applySyncedObservations([...data.observations(), remote]);
      undo?.();
      flush();
      expect(data.observations().map(o => [o.date, o.codeString])).toEqual([
        ['2026-10-01', 'H'],
        ['2026-10-20', '0'],
      ]);
      expect(saved()).toHaveLength(2);
    }
  });

  it('shows the observations that another tab saved', () => {
    const data = open();
    const send = (key: string, newValue: string | null) =>
      window.dispatchEvent(new StorageEvent('storage', { key, newValue }));
    send('other', 'x');
    send(STORAGE_OBSERVATIONS_KEY, null);
    send(STORAGE_OBSERVATIONS_KEY, '{broken');
    send(STORAGE_OBSERVATIONS_KEY, JSON.stringify([{ date: 'bad' }]));
    flush();
    expect(data.observations()).toEqual([]);
    send(STORAGE_OBSERVATIONS_KEY, serializeObservations([day('2026-10-01')]));
    flush();
    expect(data.observations().map(o => o.date)).toEqual(['2026-10-01']);
  });

  it('tells that a save failed with the app lock on', async () => {
    const { record, key } = await createLock('482913');
    localStorage.setItem(STORAGE_LOCK_KEY, JSON.stringify(record));
    await storage.openLockedStorage(key, record);
    const data = open();
    data.saveObservation({ date: '2026-10-01', bleeding: 'H' });
    await storage.flushStorage();
    flush();
    expect(data.saveFailed()).toBe(false);
    const full = limitStorage(10);
    data.saveObservation({ date: '2026-10-02', bleeding: 'M' });
    flush();
    expect(data.saveFailed()).toBe(true);
    full.mockRestore();
    data.saveObservation({ date: '2026-10-02', bleeding: 'M' });
    flush();
    expect(data.saveFailed()).toBe(false);
    // A refusal after the check, when the encrypted value is written
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('Full', 'QuotaExceededError');
    });
    expect(await storage.flushStorage()).toBe(false);
    flush();
    expect(data.saveFailed()).toBe(true);
    vi.restoreAllMocks();
    await storage.closeLockedStorage();
  });
});
