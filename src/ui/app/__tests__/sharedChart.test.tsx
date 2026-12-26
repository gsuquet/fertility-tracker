import { screen, within } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { serializeVaultDays } from '../../../domain/sync/vaultContent';
import { addDays, getTodayStr } from '../../../utils/dateUtils';
import { STORAGE_SHARED_CHART_KEY } from '../../../utils/storageKeys';
import { storeObservations } from '../../test/data';
import { renderWithApp } from '../../test/render';
import { Shell } from '../Shell';

const today = getTodayStr();
const clock = { time: 1, counter: 0, member: 'm' };

describe('the shared chart of a partner', () => {
  it('shows the days of the shared chart, read only, and the own chart elsewhere', () => {
    storeObservations([{ id: 'mine', date: today, bleeding: 'H' }]);
    localStorage.setItem(
      STORAGE_SHARED_CHART_KEY,
      serializeVaultDays([{ date: today, day: { stretch: '10', modifiers: ['K'] }, clock }])
    );
    const { app } = renderWithApp(() => <Shell />);
    expect(screen.getByText(/This is the shared chart/)).toBeInTheDocument();
    const main = screen.getByRole('main');
    expect(main).toHaveTextContent('10K');
    expect(within(main).queryByRole('button', { name: /Edit/ })).toBeNull();
    expect(app.data.observations()[0]?.bleeding).toBe('H');
    app.nav.go('chart');
    flush();
    expect(screen.getByText(/This is the shared chart/)).toBeInTheDocument();
  });

  it('does not ask the partner to log today', () => {
    storeObservations([{ id: 'mine', date: addDays(today, -1), bleeding: 'H' }]);
    localStorage.setItem(
      STORAGE_SHARED_CHART_KEY,
      serializeVaultDays([{ date: today, day: { stretch: '10', modifiers: ['K'] }, clock }])
    );
    renderWithApp(() => <Shell />);
    expect(screen.queryByText('Today is not logged yet.')).toBeNull();
  });

  it('shows the own chart without a shared chart', () => {
    storeObservations([{ id: 'mine', date: today, bleeding: 'H' }]);
    renderWithApp(() => <Shell />);
    expect(screen.queryByText(/This is the shared chart/)).toBeNull();
    expect(screen.getByRole('button', { name: /Edit/ })).toBeInTheDocument();
  });
});
