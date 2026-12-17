import { ACTIVITY_KEEP, addActivity, parseActivity } from '../activity';

describe('sync activity', () => {
  it('keeps the newest entries first', () => {
    let list = parseActivity(null);
    list = addActivity(list, { at: 1, kind: 'received', n: 2 });
    list = addActivity(list, { at: 2, kind: 'conflict', n: 1 });
    expect(list.map(e => e.kind)).toEqual(['conflict', 'received']);
  });

  it('folds a quiet sync into the quiet sync before it', () => {
    let list = addActivity([], { at: 1, kind: 'synced' });
    list = addActivity(list, { at: 5, kind: 'synced' });
    expect(list).toEqual([{ at: 5, kind: 'synced' }]);
    list = addActivity(list, { at: 6, kind: 'error', reason: 'relay' });
    list = addActivity(list, { at: 7, kind: 'error', reason: 'relay' });
    expect(list).toEqual([
      { at: 7, kind: 'error', reason: 'relay' },
      { at: 5, kind: 'synced' },
    ]);
    list = addActivity(list, { at: 8, kind: 'error', reason: 'removed' });
    expect(list).toHaveLength(3);
  });

  it('keeps a limited number of entries', () => {
    let list = parseActivity('[]');
    for (let at = 0; at < ACTIVITY_KEEP + 5; at++) {
      list = addActivity(list, { at, kind: at % 2 ? 'received' : 'read', n: 1 });
    }
    expect(list).toHaveLength(ACTIVITY_KEEP);
    expect(list[0]?.at).toBe(ACTIVITY_KEEP + 4);
  });

  it('reads stored entries and drops broken ones', () => {
    const text = JSON.stringify([
      { at: 3, kind: 'joined' },
      { at: 'x', kind: 'joined' },
      { at: 2, kind: 'unknown' },
      null,
      { at: 1, kind: 'received', n: 'two' },
      { at: 1, kind: 'error', reason: 5 },
    ]);
    expect(parseActivity(text)).toEqual([{ at: 3, kind: 'joined' }]);
    expect(parseActivity('{')).toEqual([]);
    expect(parseActivity('{}')).toEqual([]);
  });
});
