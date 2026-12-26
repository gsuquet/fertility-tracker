import { describe, expect, it } from 'vitest';
import { codeConflictOf } from '../codeConflict';
import { parseCodeString } from '../codeParser';

const conflict = (code: string) => codeConflictOf(parseCodeString(code));

describe('codeConflictOf', () => {
  it('finds dry with an appearance of mucus', () => {
    expect(conflict('0KX1')).toEqual({ kind: 'dry', appearance: 'K' });
    expect(conflict('0CL')).toEqual({ kind: 'dry', appearance: 'C, L' });
  });

  it.each([
    ['2LX1', '2', '10DL'],
    ['2WL', '2W', '10WL'],
    ['4KL', '4', '10SL'],
  ])('finds no lubrication with lubricative in %s', (code, stretch, instead) => {
    expect(conflict(code)).toEqual({ kind: 'lubrication', stretch, instead });
  });

  it.each(['0AD', 'VL 0AD', 'H', 'KX1', '2X1', '2WC', '4B', '6CX1', '10KLAD', '10DL', '10WLL'])(
    'accepts %s',
    code => {
      expect(conflict(code)).toBeNull();
    }
  );
});
