import { fireEvent, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { addDays, getTodayStr } from '../../../utils/dateUtils';
import { storeObservations } from '../../test/data';
import { renderWithApp } from '../../test/render';
import { Today } from '../Today';

const today = getTodayStr();
const ago = (n: number) => addDays(today, -n);
const click = (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }));
  flush();
};
const open = (cycleStart?: number) => {
  if (cycleStart) {
    storeObservations([
      { id: 's', date: ago(cycleStart), bleeding: 'H', isCycleStart: true, codeString: 'H' },
    ]);
  }
  return renderWithApp(() => <Today />).app;
};
const seen = { time: '08:00', stretch: '0', modifiers: [] } as const;
const sight = (app: ReturnType<typeof open>, date: string) => {
  app.sightings.put(date, { ...seen, modifiers: [] }, null);
  flush();
};

describe('MissedDays', () => {
  it('opens the days without a code, only from today', () => {
    const app = open(3);
    expect(screen.getByText('2 days not logged')).toBeInTheDocument();
    click('Catch up');
    expect(app.nav.catchUp()).toEqual([ago(2), ago(1)]);
    app.nav.select(ago(1));
    flush();
    expect(screen.queryByText('2 days not logged')).toBeNull();
  });

  it('names three dates and counts the others', () => {
    open(8);
    expect(screen.getByText('7 days not logged').nextSibling).toHaveTextContent(/4 more$/);
  });

  it('leaves the days empty, with an undo', () => {
    const app = open(2);
    click('Leave these days empty');
    expect(screen.queryByText('1 day not logged')).toBeNull();
    app.nav.toast()?.undo?.();
    flush();
    expect(screen.getByText('1 day not logged')).toBeInTheDocument();
  });

  it('asks nothing about the demo or an empty chart', () => {
    open();
    expect(screen.queryByRole('button', { name: 'Catch up' })).toBeNull();
  });

  it('names a single day whose sightings wait for a code', () => {
    const app = open();
    sight(app, ago(1));
    expect(screen.getByText('Yesterday has no code yet')).toBeInTheDocument();
    expect(screen.getByText('You added 1 sighting')).toBeInTheDocument();
    click('Review');
    expect(app.nav.catchUp()).toEqual([ago(1)]);
    app.sightings.clear();
    sight(app, ago(4));
    expect(screen.getByText(/^(?!Yesterday).* has no code yet$/)).toBeInTheDocument();
  });
});
