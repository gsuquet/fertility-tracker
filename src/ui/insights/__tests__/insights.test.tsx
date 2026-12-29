import { screen, within } from '@solidjs/testing-library';
import userEvent from '@testing-library/user-event';
import { flush } from 'solid-js';
import { parseCodeString } from '../../../domain/codeParser';
import { groupObservationsIntoCycles } from '../../../domain/cycleBoundaryDetector';
import { cycleScoreOf } from '../../../domain/mucusScore';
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
  { id: 'b3', date: at(-28), stretch: '10', modifiers: ['C'] },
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
    expect(gaugesOf(cycles, null)).toEqual({
      length: 27.5,
      afterPeak: 20.5,
      peakDay: 7,
      intercourse: 1,
      completed: 2,
    });
    expect(gaugesOf(cycles, cycles[0]!)).toMatchObject({ length: 6, peakDay: null });
    expect(stampsOf(cycles, cycles[1]!).totals).toEqual({ R: 1, G: 1, W: 2, L: 1 });
    expect(stampsOf([], null)).toEqual({
      totals: { R: 0, G: 0, W: 0, L: 0 },
      total: 0,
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
    expect(bars.slice(0, 5).map(b => [b.score, b.labelled, b.peak, b.fertile])).toEqual([
      [0, false, false, false],
      [6, true, false, true],
      [8, true, true, true],
      [2, false, false, false],
      [null, false, false, false],
    ]);
  });

  it('has nothing to average without completed cycles', () => {
    const one = summarizeCycles(toCycles().slice(0, 1), today);
    expect(gaugesOf(one, null)).toMatchObject({ length: null, afterPeak: null, peakDay: null });
    const noPeak = { ...(one[0] as (typeof one)[number]), isLatest: false };
    expect(gaugesOf([...one, noPeak], null)).toMatchObject({ length: 6, afterPeak: null });
  });
});

/** A cycle of 13 logged days that started 12 days ago, with its Peak Day on day 10. */
const scored = (codes = ['H', 'H', 'M', 'L', '0', '6C', '8C', '10CK', '10KL', '10KL']) =>
  [...codes, '0', '0', '0'].map((code, i): Partial<Observation> => {
    const { bleeding, stretch, modifiers } = parseCodeString(code);
    return { id: `s${i}`, date: at(i - 12), bleeding, stretch, modifiers };
  });

describe('cycleScoreOf', () => {
  const scoreOf = (list: Partial<Observation>[]) => {
    const observations = list.map(
      d => ({ modifiers: [], symptoms: [], cycleDay: 1, ...d }) as Observation
    );
    const cycles = groupObservationsIntoCycles(reprocessObservations(observations));
    return cycleScoreOf(summarizeCycles(cycles, today)[0]!);
  };

  it('averages the Peak Day and the five days before it', () => {
    expect(scoreOf(scored())).toEqual({
      status: 'ready',
      value: 9,
      points: [0, 6, 6, 10, 16, 16],
      sum: 54,
    });
  });

  it('has no score with a day that is not logged, or that has only a note', () => {
    const missing = scored().filter((_, i) => i !== 6);
    expect(scoreOf(missing)).toEqual({ status: 'missing', logged: 5 });
    expect(scoreOf([...missing, { id: 'n', date: at(-6), notes: 'n' }])).toEqual({
      status: 'missing',
      logged: 5,
    });
  });

  it('has no score when the cycle has fewer than six days up to the Peak Day', () => {
    expect(scoreOf(scored(['H', '6C', '10KL']))).toEqual({ status: 'missing', logged: 3 });
  });

  it('waits for the Peak Day and its confirmation', () => {
    expect(scoreOf(scored().slice(0, 12))).toEqual({ status: 'open' });
    expect(scoreOf(scored().slice(0, 8))).toMatchObject({ status: 'open' });
    expect(scoreOf(scored().slice(0, 7))).toEqual({ status: 'noPeak' });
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
    expect(screen.getByText('Mucus cycle score')).toBeInTheDocument();
    expect(screen.queryByText(/divided by 6/)).toBeNull();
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

  it('shows the mucus cycle score and how it is calculated', async () => {
    storeObservations(scored());
    const { app } = renderWithApp(() => <Shell />);
    app.nav.go('insights');
    flush();
    await userEvent.click(screen.getByRole('button', { name: /Peak Day 10.*9\.0/ }));
    expect(screen.getByRole('heading', { name: 'Cycle 1 (now)' })).toBeInTheDocument();
    expect(screen.getByText('9.0 / 16')).toBeInTheDocument();
    expect(
      screen.getByText(/: 0 \+ 6 \+ 6 \+ 10 \+ 16 \+ 16 = 54, divided by 6$/)
    ).toBeInTheDocument();
  });

  it('says why a cycle has no score', async () => {
    storeObservations([...days, { id: 'c3', date: at(-1), stretch: '10', modifiers: ['K'] }]);
    const { app } = renderWithApp(() => <Shell />);
    app.nav.go('insights');
    flush();
    expect(screen.getByText('Waits until the Peak Day is confirmed')).toBeInTheDocument();
    expect(
      screen.getAllByText(/^Needs six logged days up to Peak Day, [23] found$/).length
    ).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole('button', { name: /Waits until/ }));
    expect(screen.getByText('Waits until the Peak Day is confirmed')).toBeInTheDocument();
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
