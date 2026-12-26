import { screen, within } from '@solidjs/testing-library';
import userEvent from '@testing-library/user-event';
import { flush } from 'solid-js';
import { groupObservationsIntoCycles } from '../../../domain/cycleBoundaryDetector';
import { reprocessObservations } from '../../../domain/storedObservations';
import type { Observation } from '../../../types/crms';
import { addDays, getTodayStr } from '../../../utils/dateUtils';
import { Shell } from '../../app/Shell';
import { storeObservations } from '../../test/data';
import { renderWithApp } from '../../test/render';
import { barsOf, gaugesOf, spansOf, stampsOf, summarizeCycles } from '../insightsModel';

const today = getTodayStr();
const at = (n: number) => addDays(today, n);

/** Two completed cycles of 30 and 25 days, and a current cycle. */
const days: Partial<Observation>[] = [
  { id: 'a1', date: at(-60), bleeding: 'H' },
  { id: 'a2', date: at(-50), stretch: '10', modifiers: ['K'], intercourse: true },
  { id: 'a3', date: at(-49), stretch: '0', notes: 'n' },
  { id: 'a4', date: at(-31), stretch: '0' },
  { id: 'b1', date: at(-30), bleeding: 'H' },
  { id: 'b2', date: at(-29), stretch: '6', modifiers: ['C'] },
  { id: 'b3', date: at(-28), stretch: '8', modifiers: ['C'] },
  { id: 'b4', date: at(-27), stretch: '2', intercourse: true },
  { id: 'b5', date: at(-6), stretch: '0' },
  { id: 'c1', date: at(-5), bleeding: 'M' },
  { id: 'c2', date: at(-4), stretch: '0', intercourse: true },
];

const toCycles = () =>
  groupObservationsIntoCycles(
    reprocessObservations(
      days.map(d => ({ modifiers: [], symptoms: [], cycleDay: 1, ...d }) as Observation)
    )
  );

describe('insightsModel', () => {
  it('sums up each cycle and the averages of the completed ones', () => {
    const cycles = summarizeCycles(toCycles(), today);
    expect(cycles.map(c => [c.number, c.length, c.peakDay, c.afterPeak, c.intercourse])).toEqual([
      [3, 6, null, null, 1],
      [2, 25, 3, 22, 1],
      [1, 30, 11, 19, 1],
    ]);
    expect(gaugesOf(cycles, 'all')).toEqual({
      length: 27.5,
      afterPeak: 20.5,
      peakDay: 7,
      intercourse: 1,
      completed: 2,
    });
    expect(gaugesOf(cycles, 3)).toMatchObject({ length: 6, peakDay: null });
    expect(stampsOf(cycles, 2).totals).toEqual({ R: 1, G: 1, W: 2, L: 1 });
    expect(stampsOf(cycles, 'all').mucus).toBe(2.4);
    expect(stampsOf([], 'all')).toEqual({
      totals: { R: 0, G: 0, W: 0, L: 0 },
      total: 0,
      mucus: null,
    });
  });

  it('groups the days into phases and scores the mucus', () => {
    const [, second] = summarizeCycles(toCycles(), today);
    const spans = spansOf(second!);
    expect(spans.slice(0, 3)).toEqual([
      { key: 'bleed', from: 1, to: 1 },
      { key: 'fertile', from: 2, to: 2 },
      { key: 'peak', from: 3, to: 3 },
    ]);
    const bars = barsOf(second!);
    expect(bars.slice(0, 5).map(b => [b.score, b.labelled, b.peak])).toEqual([
      [0, false, false],
      [6, true, false],
      [8, true, true],
      [2, false, false],
      [null, false, false],
    ]);
  });

  it('has nothing to average without completed cycles', () => {
    const one = summarizeCycles(toCycles().slice(0, 1), today);
    expect(gaugesOf(one, 'all')).toMatchObject({ length: null, afterPeak: null, peakDay: null });
    const noPeak = { ...(one[0] as (typeof one)[number]), isLatest: false };
    expect(gaugesOf([...one, noPeak], 'all')).toMatchObject({ length: 6, afterPeak: null });
  });
});

describe('Insights', () => {
  const open = () => {
    storeObservations(days);
    const result = renderWithApp(() => <Shell />);
    result.app.nav.go('insights');
    flush();
    return result;
  };

  it('shows the averages, the last rings and the stamps of all cycles', () => {
    open();
    expect(screen.getByRole('heading', { name: 'All cycles' })).toBeInTheDocument();
    expect(screen.getByText('27.5 days')).toBeInTheDocument();
    expect(screen.getByText('Around day 7')).toBeInTheDocument();
    expect(screen.getAllByText('Average of 2 completed cycles')).toHaveLength(2);
    expect(
      screen.getByText('Same scale: one full turn = 30 days.', { exact: false })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Cycle 3: 6 days, ongoing, No Peak Day yet' })
    ).toBeInTheDocument();
    expect(screen.queryByText('Mucus score')).toBeNull();
    expect(screen.getByText('2.4 / 10')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Newer' })).toBeDisabled();
  });

  it('moves through the cycles, one at a time', async () => {
    open();
    await userEvent.click(screen.getByRole('button', { name: 'Older' }));
    expect(screen.getByRole('heading', { name: 'Cycle 3 (now)' })).toBeInTheDocument();
    expect(screen.getAllByText('So far')).toHaveLength(3);
    expect(screen.getByText('Found from observations only')).toBeInTheDocument();
    expect(screen.getAllByText('–').length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole('button', { name: 'Older' }));
    await userEvent.click(screen.getByRole('button', { name: 'Older' }));
    expect(screen.getByRole('heading', { name: 'Cycle 1' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Older' })).toBeDisabled();
    expect(screen.getByText('Day 11')).toBeInTheDocument();
    expect(
      screen.getByRole('img', { name: /cycle 1, highest around Peak Day on day 11$/ })
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Newer' }));
    expect(screen.getByRole('heading', { name: 'Cycle 2' })).toBeInTheDocument();
  });

  it('opens a cycle from its ring and scores its mucus', async () => {
    open();
    const ring = screen.getByRole('button', { name: /^Cycle 3:/ });
    await userEvent.click(ring);
    expect(ring).toHaveAttribute('aria-pressed', 'true');
    const chart = screen.getByRole('img', { name: 'Mucus score by day for cycle 3' });
    expect(within(chart).getAllByText('1')).toHaveLength(1);
  });

  it('keeps a Peak Day that is not confirmed out of the averages', async () => {
    storeObservations([...days, { id: 'c3', date: at(-1), stretch: '10', modifiers: ['K'] }]);
    const { app } = renderWithApp(() => <Shell />);
    app.nav.go('insights');
    flush();
    expect(screen.getByText('Around day 7')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /ongoing, Possible Peak Day 5$/ }));
    expect(screen.getByText('Day 5')).toBeInTheDocument();
    expect(screen.getByText(/, not confirmed yet$/)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Mucus score by day for cycle 3' })).toBeInTheDocument();
  });

  it('goes back to all cycles when the chosen one is gone', async () => {
    const { app } = open();
    await userEvent.click(screen.getByRole('button', { name: /^Cycle 3:/ }));
    app.data.restore(app.data.observations().filter(o => !o.id.startsWith('a')));
    flush();
    expect(screen.getByRole('heading', { name: 'All cycles' })).toBeInTheDocument();
  });

  it('says when there is nothing yet', () => {
    const { app } = renderWithApp(() => <Shell />);
    app.nav.go('insights');
    flush();
    expect(screen.getByText('Insights appear once you log your first cycle.')).toBeInTheDocument();
  });

  it('shows one ring with no scale for a first cycle', () => {
    storeObservations([{ id: 'a', date: at(-2), bleeding: 'H' }]);
    const { app } = renderWithApp(() => <Shell />);
    app.nav.go('insights');
    flush();
    expect(screen.getByText('Tap a ring to see that cycle.')).toBeInTheDocument();
    expect(screen.queryByText(/Same scale/)).toBeNull();
  });
});
