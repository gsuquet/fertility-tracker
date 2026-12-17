import type { Observation } from '../../types/crms';
import {
  AUTO_BACKUP_KEEP,
  addSnapshot,
  isSnapshotDue,
  parseAutoBackupSettings,
  parseSnapshots,
  takeSnapshot,
} from '../autoBackup';

const obs = (date: string) =>
  ({
    id: date,
    date,
    bleeding: 'H',
    modifiers: [],
    symptoms: [],
    cycleDay: 1,
  }) as unknown as Observation;
const list = [obs('2026-12-01'), obs('2026-12-02')];
const settings = { on: true, every: 7 as const };

describe('autoBackup', () => {
  it('reads the settings, on every week unless saved otherwise', () => {
    expect(parseAutoBackupSettings(null)).toEqual({ on: true, every: 7 });
    expect(parseAutoBackupSettings('{"on":false,"every":30}')).toEqual({ on: false, every: 30 });
    expect(parseAutoBackupSettings('{"on":"yes","every":3}')).toEqual({ on: true, every: 7 });
    expect(parseAutoBackupSettings('not json')).toEqual({ on: true, every: 7 });
    expect(parseAutoBackupSettings('null')).toEqual({ on: true, every: 7 });
  });

  it('reads the kept copies and drops the broken ones', () => {
    const good = takeSnapshot(list, '2026-12-02');
    expect(parseSnapshots(JSON.stringify([good, { date: 1 }, null]))).toEqual([good]);
    expect(parseSnapshots(null)).toEqual([]);
    expect(parseSnapshots('{}')).toEqual([]);
    expect(parseSnapshots('oops')).toEqual([]);
  });

  it('keeps the date, the number of days and the observations', () => {
    expect(takeSnapshot(list, '2026-12-02')).toEqual({
      date: '2026-12-02',
      count: 2,
      data: expect.stringContaining('2026-12-01'),
    });
  });

  it('takes a copy when the last one is old enough and the chart changed', () => {
    const last = takeSnapshot(list, '2026-12-01');
    expect(isSnapshotDue([], list, settings, '2026-12-01')).toBe(true);
    expect(isSnapshotDue([last], [...list, obs('2026-12-03')], settings, '2026-12-07')).toBe(false);
    expect(isSnapshotDue([last], [...list, obs('2026-12-03')], settings, '2026-12-08')).toBe(true);
    expect(isSnapshotDue([last], list, settings, '2026-12-20')).toBe(false);
    expect(isSnapshotDue([], list, { on: false, every: 7 }, '2026-12-01')).toBe(false);
    expect(isSnapshotDue([], [], settings, '2026-12-01')).toBe(false);
  });

  it('keeps the newest copies first', () => {
    let kept = [] as ReturnType<typeof takeSnapshot>[];
    for (let day = 1; day <= AUTO_BACKUP_KEEP + 2; day++) {
      kept = addSnapshot(kept, takeSnapshot(list, `2026-12-0${day}`));
    }
    expect(kept.map(s => s.date)).toEqual([
      '2026-12-07',
      '2026-12-06',
      '2026-12-05',
      '2026-12-04',
      '2026-12-03',
    ]);
  });
});
