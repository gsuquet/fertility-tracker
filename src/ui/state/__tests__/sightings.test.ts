import { createRoot, flush } from 'solid-js';
import { STORAGE_LEFT_EMPTY_KEY, STORAGE_SIGHTINGS_KEY } from '../../../utils/storageKeys';
import * as storage from '../../../utils/storage';
import { createSightings } from '../sightings';

const date = '2026-01-02';
const dry = { time: '08:00', stretch: '0', modifiers: [] } as const;
const clear = { time: '07:00', stretch: '10', modifiers: ['K' as const] } as const;
const input = (s: typeof dry | typeof clear) => ({ ...s, modifiers: [...s.modifiers] });

const start = () => {
  let stop!: () => void;
  const sightings = createRoot(dispose => {
    stop = dispose;
    return createSightings();
  });
  flush();
  return { sightings, stop };
};
const fromOtherTab = (key: string, newValue: string | null) => {
  window.dispatchEvent(new StorageEvent('storage', { key, newValue }));
  flush();
};

describe('createSightings', () => {
  it('adds, changes and removes the sightings of a day, and stores them', () => {
    const { sightings, stop } = start();
    expect(sightings.put(date, input(dry), null)).toBe(true);
    sightings.put(date, input(clear), null);
    flush();
    expect(sightings.dates()).toEqual([date]);
    expect(sightings.on(date).map(s => [s.id, s.time])).toEqual([
      [2, '07:00'],
      [1, '08:00'],
    ]);
    sightings.put(date, { ...input(clear), time: '09:00' }, 2);
    const undo = sightings.remove(date, 1);
    flush();
    expect(sightings.on(date)).toMatchObject([{ id: 2, time: '09:00' }]);
    undo();
    flush();
    expect(sightings.on(date)).toHaveLength(2);
    sightings.remove(date, 1);
    sightings.remove(date, 2);
    flush();
    expect(sightings.dates()).toEqual([]);
    expect(sightings.remove(date, 5)).toBeTypeOf('function');
    sightings.put(date, input(dry), null);
    stop();
    expect(start().sightings.on(date)).toHaveLength(1);
  });

  it('keeps the code that the person answered', () => {
    const { sightings } = start();
    sightings.settle(date)();
    flush();
    expect(sightings.dates()).toEqual([]);
    sightings.put(date, input(dry), null);
    const undo = sightings.settle(date);
    flush();
    expect(sightings.kept(date)).toBe('0AD');
    sightings.put(date, input(clear), null);
    undo();
    flush();
    expect(sightings.kept(date)).toBeUndefined();
    expect(sightings.on(date)).toHaveLength(2);
  });

  it('leaves days empty, and clears all with an undo', () => {
    const { sightings } = start();
    sightings.leave([date]);
    const undo = sightings.leave([date, '2026-01-03']);
    flush();
    expect(sightings.leftEmpty()).toEqual([date, '2026-01-03']);
    undo();
    sightings.put(date, input(dry), null);
    const restore = sightings.clear();
    flush();
    expect([sightings.leftEmpty(), sightings.dates()]).toEqual([[], []]);
    restore();
    flush();
    expect([sightings.leftEmpty(), sightings.dates()]).toEqual([[date], [date]]);
  });

  it('follows another tab until it stops', () => {
    const { sightings, stop } = start();
    fromOtherTab(
      STORAGE_SIGHTINGS_KEY,
      JSON.stringify({ [date]: { seen: [{ time: '08:00', stretch: '0' }] } })
    );
    fromOtherTab(STORAGE_LEFT_EMPTY_KEY, JSON.stringify([date]));
    fromOtherTab('other', '1');
    expect([sightings.dates(), sightings.leftEmpty()]).toEqual([[date], [date]]);
    stop();
  });

  it('tells when the browser could not store a sighting', () => {
    const { sightings } = start();
    vi.spyOn(storage, 'writeStorage').mockReturnValueOnce(false);
    expect(sightings.put(date, input(dry), null)).toBe(false);
  });
});
