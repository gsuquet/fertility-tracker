import { describe, it, expect } from 'vitest';
import { getMucusScore } from '../mucusScore';
import { parseCodeString } from '../codeParser';

describe('getMucusScore', () => {
  it('returns 0 when there is no stretch and no modifier', () => {
    expect(getMucusScore({})).toBe(0);
  });

  it.each([
    ['0', 0],
    ['2', 2],
    ['2W', 2],
    ['4', 2],
    ['6', 4],
    ['6C', 6],
    ['8C', 6],
    ['8Y', 6],
    ['6R', 6],
    ['6GP', 4],
    ['10C', 8],
    ['10K', 10],
    ['10C/K', 10],
    ['10CK', 10],
    ['10DL', 8],
    ['10SL', 8],
    ['10WL', 8],
    ['2L', 8],
    ['10CL', 14],
    ['10KL', 16],
  ])('scores %s as %i of 16', (code, expected) => {
    expect(getMucusScore(parseCodeString(code))).toBe(expected);
  });

  it('scores an appearance without a stretch', () => {
    expect(getMucusScore({ modifiers: ['K'] })).toBe(6);
  });
});
