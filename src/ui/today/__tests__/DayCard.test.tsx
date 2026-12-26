import type { Observation } from '../../../types/crms';
import { fireEvent, screen } from '@solidjs/testing-library';
import userEvent from '@testing-library/user-event';
import { flush } from 'solid-js';
import { addDays, getTodayStr } from '../../../utils/dateUtils';
import { storeObservations } from '../../test/data';
import { renderWithApp } from '../../test/render';
import { Today } from '../Today';

const today = getTodayStr();
const yesterday = addDays(today, -1);

const renderDay = (date = today) => {
  const result = renderWithApp(() => <Today />);
  result.app.nav.select(date);
  flush();
  return result;
};

describe('DayCard', () => {
  it('names an unusual bleeding and the count after it', () => {
    storeObservations([
      { id: 'a', date: addDays(today, -2), stretch: '0' },
      { id: 'b', date: yesterday, bleeding: 'VL', isCycleStart: false },
      { id: 'c', date: today, stretch: '0' },
    ]);
    const { app } = renderDay(yesterday);
    expect(screen.getByText('Red stamp, unusual bleeding')).toBeInTheDocument();
    app.nav.select(today);
    flush();
    expect(screen.getByText(/^Count of three, day 1, after the bleeding on /)).toBeInTheDocument();
  });

  it('copies the code of yesterday', async () => {
    storeObservations([{ id: 'y', date: yesterday, stretch: '0', frequency: 'AD' }]);
    const { app } = renderDay();
    await userEvent.click(screen.getByRole('button', { name: 'Same as yesterday · 0AD' }));
    flush();
    expect(app.data.observations().find(o => o.date === today)?.codeString).toBe('0AD');
    expect(app.nav.toast()?.text).toMatch(/^Saved .* as 0AD$/);
    app.nav.toast()?.undo?.();
    flush();
    expect(app.data.observations().map(o => o.date)).toEqual([yesterday]);
  });

  it('opens the form when the code of yesterday has no stretch', () => {
    storeObservations([{ id: 'y', date: addDays(today, -1), modifiers: ['C'], frequency: 'X1' }]);
    const { app } = renderDay();
    fireEvent.click(screen.getByRole('button', { name: 'Same as yesterday · CX1' }));
    flush();
    expect(app.nav.logDate()).toBe(today);
    expect(app.nav.logDraft()).toMatchObject({ date: today, modifiers: ['C'], frequency: 'X1' });
    expect(app.data.observations()).toHaveLength(1);
  });

  it('offers to pick a code when yesterday has none, and logs another day', async () => {
    storeObservations([{ id: 'y', date: addDays(today, -3), bleeding: 'H' }]);
    const { app } = renderDay(addDays(today, -1));
    expect(screen.getByText('Nothing logged for this day')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Or pick a code you often use' }));
    expect(app.nav.logDate()).toBe(addDays(today, -1));
    app.nav.closeLog();
    await userEvent.click(screen.getByRole('button', { name: /^Log / }));
    expect(app.nav.logDate()).toBe(addDays(today, -1));
  });

  it('shows the marks and the notes, and adds intercourse', async () => {
    storeObservations([{ id: 't', date: today, stretch: '0', symptoms: ['RAP', 'AP'] }]);
    const { app } = renderDay();
    expect(screen.getByText('Right side pain, Abdominal pain')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '+ I' }));
    flush();
    expect(app.data.observations()[0]?.intercourse).toBe(true);
    expect(screen.getByText('Intercourse recorded')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '+ Note' })).toBeNull();
    app.nav.toast()?.undo?.();
    flush();
    expect(app.data.observations()[0]).toMatchObject({
      intercourse: false,
      symptoms: ['RAP', 'AP'],
    });
  });

  it('opens the form from the quick adds, and tells when nothing is added', async () => {
    storeObservations([{ id: 't', date: today, stretch: '0' }]);
    const { app } = renderDay();
    expect(screen.getByText('No notes, marks or symptoms')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '+ Note' }));
    expect(app.nav.logDate()).toBe(today);
    app.nav.closeLog();
    await userEvent.click(screen.getByRole('button', { name: '+ Pain' }));
    expect(app.nav.logDate()).toBe(today);
  });

  it('keeps two extras and counts the others', () => {
    storeObservations([
      { id: 't', date: today, stretch: '0', intercourse: true, symptoms: ['LAP'], notes: 'Tired' },
    ]);
    renderDay();
    expect(screen.getByText('Intercourse recorded')).toBeInTheDocument();
    expect(screen.getByText('Left side pain · +1 more')).toBeInTheDocument();
    expect(screen.queryByText('Tired')).toBeNull();
  });

  it.each<[Partial<Observation>, string]>([
    [{ bleeding: 'H' }, 'R'],
    [{ stretch: '0' }, 'G'],
    [{ stretch: '10', modifiers: ['K'] }, 'P'],
    [{ notes: 'only' }, 'E'],
  ])('opens the guide of the stamp %o', async (fields, key) => {
    storeObservations([{ id: 't', date: today, ...fields }]);
    const { app } = renderDay();
    await userEvent.click(screen.getByRole('button', { name: /^What does this stamp mean/ }));
    expect(app.nav.guide()).toBe(key);
  });

  it('opens the guide of the white, count and yellow stamps', async () => {
    storeObservations([
      { id: 'a', date: addDays(today, -3), stretch: '10', modifiers: ['K'] },
      { id: 'b', date: addDays(today, -2), stretch: '10', modifiers: ['K'] },
      { id: 'c', date: addDays(today, -1), stretch: '0' },
      { id: 'd', date: today, stretch: '0', modifiers: ['Y'] },
    ]);
    const { app } = renderDay(addDays(today, -3));
    await userEvent.click(screen.getByRole('button', { name: /^What does this stamp mean/ }));
    expect(app.nav.guide()).toBe('W');
    app.nav.select(addDays(today, -1));
    flush();
    await userEvent.click(screen.getByRole('button', { name: /^What does this stamp mean/ }));
    expect(app.nav.guide()).toBe('L');
  });
});
