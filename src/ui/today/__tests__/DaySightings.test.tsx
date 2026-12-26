import { fireEvent, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import type { Observation } from '../../../types/crms';
import { addDays, getTodayStr } from '../../../utils/dateUtils';
import type { Sighting } from '../../../domain/sightings';
import { storeObservations } from '../../test/data';
import { renderWithApp } from '../../test/render';
import { Today } from '../Today';

const today = getTodayStr();
const yesterday = addDays(today, -1);
const click = (name: string | RegExp) => {
  fireEvent.click(screen.getByRole('button', { name }));
  flush();
};
type Sign = Partial<Omit<Sighting, 'id'>>;
const clear: Sign = { stretch: '10', modifiers: ['K'] };
const dry: Sign = { stretch: '0' };

const open = (signs: Sign[], observations: Partial<Observation>[] = [], date = today) => {
  if (observations.length) storeObservations(observations);
  const { app } = renderWithApp(() => <Today />);
  const see = (sign: Sign) => {
    app.sightings.put(date, { time: '08:00', modifiers: [], ...sign }, null);
    flush();
  };
  app.nav.select(date);
  signs.forEach(see);
  flush();
  return { app, see };
};

describe('the sightings before the code', () => {
  it('opens the first sighting from an empty day', () => {
    const { app } = open([]);
    click('Add a sighting');
    expect(app.nav.sighting()).toEqual({ date: today, id: null });
  });

  it('shows the suggested code and saves it only when asked', () => {
    const { app } = open([dry, clear, clear], [{ id: 't', date: today, notes: 'Tired' }]);
    expect(screen.getByText('So far, not saved')).toBeInTheDocument();
    expect(screen.getByText('Most fertile sign: 10K, seen twice.')).toBeInTheDocument();
    expect(screen.getAllByText('Counts')).toHaveLength(2);
    expect(app.data.observations()[0]?.codeString).toBe('');
    click('Change the sighting of 8:00 AM, 0');
    expect(app.nav.sighting()).toEqual({ date: today, id: 1 });
    click('Add a sighting');
    expect(app.nav.sighting()).toEqual({ date: today, id: null });

    click('Save 10KX2 for today');
    expect(app.data.observations()).toMatchObject([{ codeString: '10KX2', notes: 'Tired' }]);
    expect(app.nav.toast()?.text).toMatch(/^Saved .* as 10KX2$/);
    app.nav.toast()?.undo?.();
    flush();
    expect(screen.getByText('So far, not saved')).toBeInTheDocument();
    expect(app.sightings.kept(today)).toBeUndefined();
  });

  it('opens the form when the sign has no stretch', () => {
    const { app } = open([{ modifiers: ['C'] }]);
    click('Save CX1 for today');
    expect(app.nav.logDate()).toBe(today);
    expect(app.data.observations()).toEqual([]);
  });

  it('reminds to record the mucus when a light day has only bleeding', () => {
    open([{ bleeding: 'VL' }]);
    expect(screen.getByText(/^Bleeding only\. On light and very light days/)).toBeInTheDocument();
  });

  it('asks how often from three sightings', () => {
    open([clear, clear, clear]);
    expect(screen.getByText('Most fertile sign: 10K, seen 3 times.')).toBeInTheDocument();
    click('All day');
    expect(screen.getByRole('button', { name: 'Save 10KAD for today' })).toBeInTheDocument();
    click('3 times');
    expect(screen.getByRole('button', { name: 'Save 10KX3 for today' })).toBeInTheDocument();
  });

  it.each([
    [dry, 'Dry at every sighting.'],
    [clear, 'Most fertile sign: 10K, seen once.'],
    [{ bleeding: 'B' } satisfies Sign, 'Bleeding only.'],
  ])('tells why it suggests the code of %o', (sign, reason) => {
    open([sign], [], yesterday);
    expect(screen.getByText(reason)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Save \w+ for \w+ \d+$/ })).toBeInTheDocument();
  });

  it('opens the form when a bleeding can start a cycle', () => {
    const { app } = open(
      [{ bleeding: 'H' }],
      [
        { id: 'a', date: addDays(today, -20), bleeding: 'H', isCycleStart: true },
        { id: 'b', date: yesterday, stretch: '0' },
      ]
    );
    click('Save H for today');
    expect(app.nav.logDate()).toBe(today);
    expect(app.nav.logDraft()).toMatchObject({ bleeding: 'H' });
    expect(app.data.observations()).toHaveLength(2);
  });
});

describe('the sightings of a logged day', () => {
  const logged = { id: 't', date: today, stretch: '0', frequency: 'AD' } as const;

  it('asks before it changes the saved code', () => {
    const { app, see } = open([dry], [logged]);
    expect(screen.getByText('From 1 sighting')).toBeInTheDocument();
    expect(screen.queryByText(/^Your sightings now give/)).toBeNull();
    see(clear);
    expect(screen.getByText('Your sightings now give 10KX1')).toBeInTheDocument();
    click('Keep 0AD');
    expect(screen.queryByText(/^Your sightings now give/)).toBeNull();
    expect(app.data.observations()[0]?.codeString).toBe('0AD');
    see(clear);
    click('Change to 10KX2');
    expect(app.data.observations()[0]?.codeString).toBe('10KX2');
    expect(app.nav.toast()?.text).toMatch(/^Changed .* to 10KX2$/);
  });

  it('adds a sighting to a day that has its code', () => {
    const { app } = open([], [logged]);
    expect(screen.queryByText(/^From/)).toBeNull();
    click('+ Sighting');
    expect(app.nav.sighting()).toEqual({ date: today, id: null });
  });

  it('keeps the button when the day has notes and marks', () => {
    open([dry], [{ ...logged, notes: 'x', intercourse: true }]);
    expect(screen.getByRole('button', { name: '+ Sighting' })).toBeInTheDocument();
  });
});
