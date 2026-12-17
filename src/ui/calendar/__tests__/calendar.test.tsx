import { fireEvent, screen, within } from '@solidjs/testing-library';
import userEvent from '@testing-library/user-event';
import { flush } from 'solid-js';
import { addDays, getTodayStr } from '../../../utils/dateUtils';
import { STORAGE_LANGUAGE_KEY } from '../../../utils/storageKeys';
import { Shell } from '../../app/Shell';
import { storeObservations } from '../../test/data';
import { renderWithApp } from '../../test/render';
import { monthDays, shiftMonth } from '../calendarModel';

const today = getTodayStr();

const openCalendar = () => {
  const result = renderWithApp(() => <Shell />);
  result.app.nav.go('calendar');
  flush();
  return result;
};

describe('monthDays', () => {
  it('starts on Monday and ends with the last week of the month', () => {
    const days = monthDays('2026-02', [], []);
    expect(days[0]?.date).toBe('2026-01-26');
    expect(days).toHaveLength(35);
    expect(days.at(-1)?.date).toBe('2026-03-01');
    expect(monthDays('2026-06', [], [])).toHaveLength(35);
    expect(monthDays('2026-03', [], [])).toHaveLength(42);
  });

  it('moves by months across years', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
  });
});

describe('Calendar', () => {
  it('shows the month of the selected day with stamps, codes and cycle starts', () => {
    storeObservations([
      { id: 'a', date: addDays(today, -3), bleeding: 'H', codeString: 'H' },
      { id: 'b', date: addDays(today, -2), stretch: '10', modifiers: ['K'] },
      { id: 'c', date: addDays(today, -1), stretch: '0', codeString: '0' },
    ]);
    openCalendar();
    const start = screen.getByRole('button', { name: /, Bleeding$/ });
    expect(within(start).getByText('Cycle 1')).toBeInTheDocument();
    expect(within(start).getByText('H')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /, Count 1$/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /, Not logged, today$/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next month' })).toBeDisabled();
  });

  it('moves between months and opens a day', async () => {
    const { app } = openCalendar();
    const title = screen.getByRole('heading', { level: 2 }).textContent;
    await userEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(screen.getByRole('heading', { level: 2 }).textContent).not.toBe(title);
    await userEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(title);

    const day = screen.getByRole('button', { name: /, today$/ });
    await userEvent.click(day);
    expect(day).toHaveClass('calendar-selected');
    expect(app.nav.selected()).toBe(today);
    const sheet = within(screen.getByRole('dialog'));
    await userEvent.click(sheet.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens the guide', async () => {
    const { app } = openCalendar();
    await userEvent.click(screen.getByRole('button', { name: 'What do the colors mean?' }));
    expect(app.nav.guide()).toBe('all');
  });

  it('writes the month in French with a capital', () => {
    localStorage.setItem(STORAGE_LANGUAGE_KEY, 'fr');
    const { app } = openCalendar();
    app.nav.select('2026-03-10');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toMatch(/^[A-ZÉ]/);
    fireEvent.click(screen.getByRole('button', { name: 'Mois précédent' }));
  });
});
