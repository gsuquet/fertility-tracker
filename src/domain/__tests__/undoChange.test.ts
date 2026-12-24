import { makeObservation } from '../../test/factories';
import { undoChange } from '../undoChange';

const day = (date: string, extra: Record<string, unknown> = {}) =>
  makeObservation({ id: `obs_${date}`, date, isManualPeak: false, ...extra });
const A = '2026-10-01';
const B = '2026-10-02';
const C = '2026-10-03';

describe('undoChange', () => {
  it('gives the list before the change when nothing changed later', () => {
    const before = [day(A, { bleeding: 'H' }), day(B, { isManualPeak: true })];
    for (const after of [[], [day(A)], [...before, day(C)], [day(C)]]) {
      expect(undoChange(before, after, after)).toEqual(before);
    }
  });

  it('keeps the days that came, changed or went later', () => {
    const before = [day(A), day(B, { notes: 'old' })];
    const after = [day(A), day(B, { notes: 'new' })];
    expect(undoChange(before, after, [...after, day(C)])).toEqual([...before, day(C)]);
    const edited = [day(A), day(B, { notes: 'other device' })];
    expect(undoChange(before, after, edited)).toEqual(edited);
    expect(undoChange(before, after, [day(B, { notes: 'new' })])).toEqual([before[1]]);
    expect(undoChange(before, after, [day(A)])).toEqual([day(A)]);
  });

  it('keeps a deleted day that another device wrote again', () => {
    const again = [day(A, { notes: 'other device' })];
    expect(undoChange([day(A), day(B)], [], again)).toEqual([...again, day(B)]);
  });

  it('drops the demo days that went later, and keeps the days of the user in their place', () => {
    const demo = [day(A, { id: 'demo_a' }), day(B, { id: 'demo_b' })];
    const after = [...demo, day(C)];
    expect(undoChange(demo, after, [day(A), day(C)])).toEqual([day(A)]);
  });

  it('gives back the days of the user that a restored demo day replaced', () => {
    const before = [day(A), day(B, { notes: 'mine' })];
    const after = [day(B, { id: 'demo_b' }), day(C, { id: 'demo_c' })];
    expect(undoChange(before, after, [])).toEqual(before);
  });

  describe('with a manual Peak Day', () => {
    const peak = { isManualPeak: true };
    const peaks = (list: ReturnType<typeof day>[]) =>
      list.filter(o => o.isManualPeak).map(o => o.date);
    const before = [day(A, peak), day(B)];
    const after = [day(A), day(B, peak)];

    it('lets a Peak Day that came later win in its cycle', () => {
      expect(undoChange(before, after, after)).toEqual(before);
      expect(peaks(undoChange(before, after, [day(A), day(B), day(C, peak)]))).toEqual([C]);
      const other = day(C, { ...peak, bleeding: 'H', isCycleStart: true });
      expect(peaks(undoChange(before, after, [...after, other]))).toEqual([A, C]);
    });

    it('moves the Peak Day back when another device edited one of the two days', () => {
      const notes = 'other device';
      for (const current of [
        [day(A, { notes }), day(B, peak)],
        [day(A), day(B, { ...peak, notes })],
      ]) {
        const undone = undoChange(before, after, current);
        expect(peaks(undone)).toEqual([A]);
        expect(undone.filter(o => o.notes === notes)).toHaveLength(1);
      }
    });

    it('gives back a Peak Day that went later, because a sync can have cleared it', () => {
      const added = [...before, day(C)];
      expect(undoChange(before, added, [day(A), day(B), day(C)])).toEqual(before);
    });

    it('keeps a new day that got the Peak Day later', () => {
      expect(undoChange([day(A)], [day(A), day(B)], [day(A), day(B, peak)])).toEqual([
        day(A),
        day(B, peak),
      ]);
    });

    it('keeps the current Peak Day when the cycles of two Peak Days joined later', () => {
      const cycles = [day(A, peak), day(B, { isCycleStart: true }), day(C, peak)];
      const later = [day(B, { isCycleStart: false }), day(C, peak)];
      expect(peaks(undoChange(cycles, cycles.slice(1), later))).toEqual([C]);
    });

    it('keeps two Peak Days that the cycle had before the change', () => {
      const both = [day(A, peak), day(B, peak)];
      expect(undoChange(both, [day(B, peak)], [day(B, peak), day(C)])).toEqual([...both, day(C)]);
      const joined = [day(A, peak), day(B, { isCycleStart: true }), day(C, peak)];
      const later = [day(B, { isCycleStart: false })];
      expect(peaks(undoChange(joined, [joined[1] as (typeof both)[0]], later))).toEqual([C]);
    });

    it('lets a later Peak Day win over a current one, and a current one over an old one', () => {
      const start = (isCycleStart: boolean) => day(B, { isCycleStart });
      const one = [day(A), start(false), day(C, peak)];
      const split = [day(A), start(true), day(C, peak)];
      expect(peaks(undoChange(one, split, [day(A, peak), ...split.slice(1)]))).toEqual([A]);
      const two = [day(A, peak), start(true), day(C, peak)];
      const later = [day(A, peak), start(false)];
      expect(peaks(undoChange(two, two.slice(0, 2), later))).toEqual([A]);
    });

    it('does not bring back a Peak Day that lost before an unrelated change', () => {
      const both = [day(A, peak), day(B, peak)];
      const after = [...both, day(C)];
      expect(peaks(undoChange(both, after, [day(A), day(B, peak), day(C)]))).toEqual([B]);
    });

    describe('that lost to another one in a sync', () => {
      const D = '2026-10-04';
      const start = day(C, { isCycleStart: true });

      it('gives it back when the change joined two cycles', () => {
        const two = [day(A, peak), day(B), start, day(D, peak)];
        const joined = [day(A, peak), day(B), day(D, peak)];
        expect(undoChange(two, joined, [day(A), day(B), day(D, peak)])).toEqual(two);
        expect(peaks(undoChange(two, joined, [day(A), day(B), day(D)]))).toEqual([A, D]);
      });

      it('gives it back when the change joined two cycles and the other one came later', () => {
        const old = [day(A, peak), start, day(D)];
        const joined = [day(A, peak), day(D)];
        expect(peaks(undoChange(old, joined, [day(A), day(D, peak)]))).toEqual([A, D]);
      });

      it('gives it back when the two are already in different cycles again', () => {
        const two = [day(A, peak), day(B), start, day(D, peak)];
        const noted = [day(A, peak), day(B), { ...start, notes: 'note' }, day(D, peak)];
        expect(undoChange(two, noted, [day(A), ...noted.slice(1)])).toEqual(two);
      });

      it('gives it back when the change deleted the other one', () => {
        const two = [day(A, peak), day(C, { ...peak, isCycleStart: true }), day(D)];
        expect(undoChange(two, [day(A, peak), day(D)], [day(A), day(D)])).toEqual(two);
      });

      it('gives it back when the other one came from the change', () => {
        const old = [day(A), start, day(D, peak)];
        const marked = [day(A, peak), start, day(D, peak)];
        const now = [day(A, peak), day(C, { isCycleStart: false }), day(D)];
        expect(peaks(undoChange(old, marked, now))).toEqual([D]);
      });
    });
  });
});
