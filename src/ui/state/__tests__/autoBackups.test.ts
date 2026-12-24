import { createRoot, createSignal, flush } from 'solid-js';
import { takeSnapshot } from '../../../domain/autoBackup';
import type { Observation } from '../../../types/crms';
import { addDays, getTodayStr } from '../../../utils/dateUtils';
import { STORAGE_AUTO_BACKUP_KEY, STORAGE_SNAPSHOTS_KEY } from '../../../utils/storageKeys';
import { createAutoBackups } from '../autoBackups';

const today = getTodayStr();
const obs = (date: string) =>
  ({
    id: `obs_${date}`,
    date,
    bleeding: 'H',
    modifiers: [],
    symptoms: [],
    cycleDay: 1,
  }) as unknown as Observation;

const start = (list: Observation[] = []) =>
  createRoot(dispose => {
    const [observations, setObservations] = createSignal(list);
    const backups = createAutoBackups({ observations });
    return { backups, setObservations, dispose };
  });
const stored = () => JSON.parse(localStorage.getItem(STORAGE_SNAPSHOTS_KEY) ?? '[]');
const old = (days: number) => takeSnapshot([obs('2026-01-01')], addDays(today, -days));

describe('createAutoBackups', () => {
  afterEach(() => vi.restoreAllMocks());

  it('deletes every copy', () => {
    localStorage.setItem(STORAGE_SNAPSHOTS_KEY, JSON.stringify([old(10), old(20)]));
    const { backups, dispose } = start([obs(today)]);
    flush();
    expect(backups.snapshots()).toHaveLength(3);
    backups.clear();
    flush();
    expect(backups.snapshots()).toEqual([]);
    expect(localStorage.getItem(STORAGE_SNAPSHOTS_KEY)).toBeNull();
    dispose();
  });

  it('takes a first copy once the chart has a day', () => {
    const { backups, setObservations, dispose } = start();
    flush();
    expect(backups.snapshots()).toEqual([]);
    setObservations([obs(today)]);
    flush();
    expect(backups.snapshots()).toHaveLength(1);
    expect(stored()).toEqual(backups.snapshots());
    expect(backups.observationsOf(backups.snapshots()[0] as never).map(o => o.date)).toEqual([
      today,
    ]);
    dispose();
  });

  it('waits for the interval before the next copy', () => {
    localStorage.setItem(STORAGE_SNAPSHOTS_KEY, JSON.stringify([old(3)]));
    const { backups, setObservations, dispose } = start([obs(today)]);
    flush();
    expect(backups.snapshots()).toHaveLength(1);
    backups.change({ every: 14 });
    setObservations([obs(today), obs(addDays(today, -1))]);
    flush();
    expect(backups.snapshots()).toHaveLength(1);
    expect(JSON.parse(localStorage.getItem(STORAGE_AUTO_BACKUP_KEY) as string)).toEqual({
      on: true,
      every: 14,
    });
    dispose();
  });

  it('takes no copy when turned off', () => {
    localStorage.setItem(STORAGE_AUTO_BACKUP_KEY, '{"on":false,"every":7}');
    const { backups, dispose } = start([obs(today)]);
    flush();
    expect(backups.snapshots()).toEqual([]);
    backups.change({ on: true });
    flush();
    expect(backups.snapshots()).toHaveLength(1);
    dispose();
  });

  it('drops the oldest copies when the storage is full', () => {
    localStorage.setItem(
      STORAGE_SNAPSHOTS_KEY,
      JSON.stringify([old(10), old(20), old(30), old(40), old(50)])
    );
    const setItem = localStorage.setItem.bind(localStorage);
    vi.spyOn(localStorage, 'setItem').mockImplementation((k, v) => {
      if (k === STORAGE_SNAPSHOTS_KEY && JSON.parse(v).length > 3) throw new Error('full');
      setItem(k, v);
    });
    const { backups, dispose } = start([obs(today)]);
    flush();
    expect(backups.snapshots().map(s => s.date)).toEqual([
      today,
      addDays(today, -10),
      addDays(today, -20),
    ]);
    dispose();
  });

  it('keeps no copy when the storage refuses all of them', () => {
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    const { backups, dispose } = start([obs(today)]);
    flush();
    expect(backups.snapshots()).toEqual([]);
    expect(backups.observationsOf({ date: today, count: 1, data: 'broken' })).toEqual([]);
    dispose();
  });
});
