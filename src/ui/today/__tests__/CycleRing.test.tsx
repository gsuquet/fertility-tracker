import { phaseArc } from '../ringGeometry';
import { fireEvent, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { addDays, getTodayStr } from '../../../utils/dateUtils';
import { storeDemo, storeObservations } from '../../test/data';
import { renderWithApp } from '../../test/render';
import { Today } from '../Today';

const today = getTodayStr();

describe('CycleRing', () => {
  it('moves the selected day with the keys of a slider', () => {
    storeDemo();
    const { app } = renderWithApp(() => <Today />);
    const slider = screen.getByRole('slider');
    expect(slider).toHaveAccessibleName('Cycle 2, day 28 of 28');
    fireEvent.keyDown(slider, { key: 'ArrowLeft' });
    flush();
    expect(app.nav.selected()).toBe(addDays(today, -1));
    fireEvent.keyDown(slider, { key: 'Home' });
    flush();
    expect(slider).toHaveAttribute('aria-valuenow', '1');
    expect(slider.getAttribute('aria-valuetext')).toMatch(/cycle day 1, Bleeding$/);
    fireEvent.keyDown(slider, { key: 'PageUp' });
    flush();
    expect(slider).toHaveAttribute('aria-valuenow', '8');
    expect(screen.getByText('Before Peak')).toBeInTheDocument();
    expect(screen.getByText('5 days')).toBeInTheDocument();
    fireEvent.keyDown(slider, { key: 'End' });
    fireEvent.keyDown(slider, { key: 'Tab' });
    flush();
    expect(app.nav.selected()).toBe(today);
    expect(screen.getByText('Since Peak')).toBeInTheDocument();
  });

  it('selects a day by a tap, and names the count with its number', () => {
    storeDemo();
    const { app, container } = renderWithApp(() => <Today />);
    const counts = container.querySelectorAll('.ring-day.stamp-lightGreen');
    fireEvent.click(counts[1] as Element);
    flush();
    expect(screen.getByRole('slider').getAttribute('aria-valuetext')).toMatch(/Count of three 2$/);
    expect(app.nav.selected()).toBe(addDays(today, -13));
    expect(container.querySelectorAll('.ring-label')).toHaveLength(5);
  });

  it('shows a cycle without a Peak Day, and an older cycle', () => {
    storeObservations([
      { id: 'a', date: addDays(today, -40), bleeding: 'H' },
      { id: 'b', date: addDays(today, -39), stretch: '0' },
      { id: 'c', date: addDays(today, -37), stretch: '0' },
      { id: 'd', date: addDays(today, -3), bleeding: 'H' },
    ]);
    const { app } = renderWithApp(() => <Today />);
    expect(screen.getByText('Not found yet')).toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();
    app.nav.select(addDays(today, -38));
    flush();
    expect(screen.getByText('None this cycle')).toBeInTheDocument();
    expect(screen.getByRole('slider')).toHaveAccessibleName('Cycle 1, day 3 of 37');
  });
});

describe('CycleRing with a Peak Day that is not confirmed', () => {
  it('shows it as possible until three logged days follow', () => {
    storeObservations([
      { id: 'a', date: addDays(today, -12), bleeding: 'H' },
      { id: 'b', date: addDays(today, -3), stretch: '10', modifiers: ['K'] },
      { id: 'c', date: addDays(today, -2), stretch: '0' },
      { id: 'd', date: addDays(today, -1), stretch: '0' },
    ]);
    const { app, container } = renderWithApp(() => <Today />);
    expect(screen.getByText('Since possible Peak')).toBeInTheDocument();
    expect(screen.getByText(/, not confirmed$/)).toBeInTheDocument();
    expect(container.querySelector('.ring-p-open')).not.toBeNull();
    app.nav.select(addDays(today, -4));
    flush();
    expect(screen.getByText('Before possible Peak')).toBeInTheDocument();
    app.data.saveObservation({ date: today, stretch: '0' });
    app.nav.select(today);
    flush();
    expect(screen.getByText('Since Peak')).toBeInTheDocument();
    expect(container.querySelector('.ring-p-open')).toBeNull();
  });
});

describe('CycleRing between two cycles', () => {
  it('shows a day that is not logged, after the last observation of a completed cycle', () => {
    storeObservations([
      { id: 'a', date: addDays(today, -30), bleeding: 'H' },
      { id: 'b', date: addDays(today, -5), stretch: '0' },
      { id: 'c', date: addDays(today, -1), bleeding: 'H' },
    ]);
    const { app, container } = renderWithApp(() => <Today />);
    app.nav.select(addDays(today, -2));
    flush();
    const slider = screen.getByRole('slider');
    expect(slider).toHaveAccessibleName('Cycle 1, day 29 of 29');
    expect(slider.getAttribute('aria-valuetext')).toMatch(/cycle day 29, Not logged$/);
    expect(container.querySelectorAll('.ring-selected')).toHaveLength(1);
    fireEvent.keyDown(slider, { key: 'ArrowLeft' });
    flush();
    expect(slider).toHaveAccessibleName('Cycle 1, day 28 of 29');
    expect(slider).toHaveAttribute('aria-valuemax', '29');
    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    flush();
    expect(app.nav.selected()).toBe(addDays(today, -2));
    app.nav.select(addDays(today, -5));
    flush();
    expect(slider).toHaveAccessibleName('Cycle 1, day 26 of 29');
  });
});

describe('CycleRing after midnight', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('moves to the new day with the arrow key', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-05T23:59:00') });
    storeObservations([{ id: 'a', date: '2026-10-01', bleeding: 'H' }]);
    const { app } = renderWithApp(() => <Today />);
    vi.setSystemTime(new Date('2026-10-06T00:01:00'));
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowRight' });
    flush();
    expect(app.nav.selected()).toBe('2026-10-06');
    expect(screen.getByRole('slider')).toHaveAccessibleName('Cycle 1, day 6 of 6');
  });
});

describe('ringGeometry', () => {
  it('draws a phase arc longer than half the ring the long way round', () => {
    expect(phaseArc(0, 20, 28)).toMatch(/A126 126 0 1 1/);
    expect(phaseArc(0, 5, 28)).toMatch(/A126 126 0 0 1/);
  });
});
