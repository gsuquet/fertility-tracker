import { screen, within } from '@solidjs/testing-library';
import userEvent from '@testing-library/user-event';
import { flush } from 'solid-js';
import { addDays, getTodayStr } from '../../../utils/dateUtils';
import { STORAGE_LANGUAGE_KEY } from '../../../utils/storageKeys';
import { storeDemo, storeObservations } from '../../test/data';
import { renderWithApp } from '../../test/render';
import { Today } from '../Today';

const today = getTodayStr();

describe('Today', () => {
  it('shows an empty day before the first cycle', () => {
    renderWithApp(() => <Today />);
    expect(screen.getByText('No cycle yet')).toBeInTheDocument();
    expect(screen.getAllByText('Not logged')[0]).toBeInTheDocument();
    expect(screen.getByText('Log what you observed today')).toBeInTheDocument();
    expect(screen.queryByRole('slider')).toBeNull();
  });

  it('shows the cycle, the day and the phase', () => {
    storeDemo();
    renderWithApp(() => <Today />);
    expect(screen.getByText('Cycle 2')).toBeInTheDocument();
    expect(screen.getByText('Day 28')).toBeInTheDocument();
    expect(screen.getByText('After Peak')).toBeInTheDocument();
    expect(screen.getByRole('slider')).toHaveAttribute('aria-valuenow', '28');
  });

  it('names the count of three with its number', () => {
    storeObservations([
      { id: 'a', date: addDays(today, -2), bleeding: 'H' },
      { id: 'b', date: addDays(today, -1), stretch: '10', modifiers: ['K'] },
      { id: 'c', date: today, stretch: '0' },
    ]);
    localStorage.setItem(STORAGE_LANGUAGE_KEY, 'fr');
    renderWithApp(() => <Today />);
    expect(screen.getByText('Compte 1')).toBeInTheDocument();
  });

  it('follows the selected day', async () => {
    storeDemo();
    const { app } = renderWithApp(() => <Today />);
    app.nav.select(addDays(today, -15));
    flush();
    expect(await screen.findByText('Peak Day', { selector: '.chip-phase' })).toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: 'This day' })).getByText(/^10KLAD/)
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Edit this day' }));
    expect(app.nav.logDate()).toBe(addDays(today, -15));
  });
});
