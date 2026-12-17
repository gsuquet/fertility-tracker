import { describe, expect, it } from 'vitest';
import { getTodayStr } from '../../utils/dateUtils';
import { toObservation } from '../storedObservations';

describe('toObservation', () => {
  it('dates an input with no date today', () => {
    const obs = toObservation({ bleeding: null, stretch: null, modifiers: [] } as never);
    expect(obs.date).toBe(getTodayStr());
    expect(obs.id.startsWith(`obs_${getTodayStr()}_`)).toBe(true);
  });
});
