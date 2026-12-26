import { fireEvent, screen, within } from '@solidjs/testing-library';
import userEvent from '@testing-library/user-event';
import { flush } from 'solid-js';
import { addDays, getTodayStr } from '../../../utils/dateUtils';
import { STORAGE_CHART_HINT_SEEN_KEY } from '../../../utils/storageKeys';
import { Shell } from '../../app/Shell';
import { storeObservations } from '../../test/data';
import { renderWithApp } from '../../test/render';

const today = getTodayStr();

const openChart = () => {
  storeObservations([
    { id: 'a', date: addDays(today, -4), bleeding: 'H' },
    {
      id: 'b',
      date: addDays(today, -3),
      stretch: '10',
      modifiers: ['K'],
      intercourse: true,
      codeString: '10K I',
    },
    { id: 'c', date: addDays(today, -2), stretch: '0', notes: 'only' },
    { id: 'd', date: addDays(today, -1), notes: 'no code' },
  ]);
  const result = renderWithApp(() => <Shell />);
  result.app.nav.go('chart');
  flush();
  return result;
};
const cells = () => screen.getAllByRole('button', { name: /, cycle 1 day / });

describe('Chart', () => {
  afterEach(() => vi.useRealTimers());

  it('shows a row for each cycle with codes, tags and missing days', () => {
    openChart();
    expect(screen.getByRole('heading', { name: 'Cycle 1 (now)' })).toBeInTheDocument();
    expect(cells()).toHaveLength(5);
    expect(cells()[1]).toHaveAccessibleName(/cycle 1 day 2, Possible Peak Day$/);
    expect(cells()[2]).toHaveAccessibleName(/day 3, Count 1$/);
    expect(within(cells()[1] as HTMLElement).getByText('Peak?')).toBeInTheDocument();
    expect(within(cells()[3] as HTMLElement).getByText('–')).toBeInTheDocument();
    expect(within(cells()[4] as HTMLElement).getByText('Today')).toBeInTheDocument();
    expect(screen.queryByText(/not logged/)).toBeNull();
  });

  it('tags a confirmed Peak Day', () => {
    storeObservations([
      { id: 'p', date: addDays(today, -4), stretch: '10' },
      ...[3, 2, 1].map(n => ({ id: `d${n}`, date: addDays(today, -n), stretch: '0' as const })),
    ]);
    const { app } = renderWithApp(() => <Shell />);
    app.nav.go('chart');
    flush();
    expect(cells()[0]).toHaveAccessibleName(/day 1, Peak Day$/);
    expect(cells()[0]).toHaveTextContent(/Peak$/);
  });

  it('shows the last six cycles, then the earlier ones on demand', async () => {
    // Eight cycles of three days: a heavy bleeding day starts each one
    storeObservations(
      Array.from({ length: 24 }, (_, i) => ({
        id: `d${i}`,
        date: addDays(today, i - 23),
        ...(i % 3 === 0 ? { bleeding: 'H' as const } : { stretch: '0' as const }),
      }))
    );
    const { app } = renderWithApp(() => <Shell />);
    app.nav.go('chart');
    flush();
    const rows = () => screen.getAllByRole('heading', { level: 2, name: /^Cycle / });
    expect(rows()).toHaveLength(6);
    expect(rows()[0]).toHaveTextContent('Cycle 8 (now)');
    await userEvent.click(screen.getByRole('button', { name: 'Show 2 earlier cycles' }));
    flush();
    expect(rows()).toHaveLength(8);
    expect(screen.queryByRole('button', { name: /earlier cycle/ })).toBeNull();
  });

  it('counts the days not logged', () => {
    storeObservations([{ id: 'a', date: addDays(today, -3), bleeding: 'H' }]);
    const { app } = renderWithApp(() => <Shell />);
    app.nav.go('chart');
    flush();
    expect(screen.getByText('2 days not logged')).toBeInTheDocument();
  });

  it('switches to stamps and lines up on the Peak Day', async () => {
    openChart();
    await userEvent.click(screen.getByRole('button', { name: 'Stamps' }));
    expect(screen.queryByText('10K I')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Peak' }));
    expect(screen.getByText('P')).toBeInTheDocument();
    expect(screen.getByText('−1')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Day 1' }));
    await userEvent.click(screen.getByRole('button', { name: 'Codes' }));
    expect(screen.getByText('10K I')).toBeInTheDocument();
  });

  it('explains a stamp on a long press, once the hint is read', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    openChart();
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    flush();
    expect(localStorage.getItem(STORAGE_CHART_HINT_SEEN_KEY)).toBe('true');
    expect(screen.queryByText(/^Long-press/)).toBeNull();

    const peak = cells()[1] as HTMLElement;
    fireEvent.pointerDown(peak);
    vi.advanceTimersByTime(500);
    flush();
    fireEvent.pointerUp(peak);
    fireEvent.click(peak);
    flush();
    expect(screen.queryByRole('dialog')).toBeNull();
    const tip = document.querySelector('.chart-tip') as HTMLElement;
    expect(within(tip).getByText('Peak Day (P)')).toBeInTheDocument();

    fireEvent.pointerDown(cells()[0] as HTMLElement);
    fireEvent.pointerLeave(cells()[0] as HTMLElement);
    vi.advanceTimersByTime(500);
    fireEvent.click(within(tip).getByRole('button', { name: 'Close' }));
    flush();
    expect(screen.queryByText('Peak Day (P)')).toBeNull();
  });

  it('explains a stamp from the context menu and hides the hint', () => {
    openChart();
    fireEvent.contextMenu(cells()[3] as HTMLElement);
    flush();
    expect(screen.getByText('Light green stamp with baby, 1 2 3')).toBeInTheDocument();
    fireEvent.contextMenu(cells()[4] as HTMLElement);
    flush();
    expect(screen.getByText('Dashed outline')).toBeInTheDocument();
    expect(screen.queryByText(/^Long-press/)).toBeNull();
    fireEvent.contextMenu(cells()[0] as HTMLElement);
    flush();
    expect(screen.getByText('Red stamp')).toBeInTheDocument();
  });

  it('tags an unusual bleeding and explains the count after it', () => {
    storeObservations([
      { id: 'a', date: addDays(today, -3), stretch: '0' },
      { id: 'b', date: addDays(today, -2), bleeding: 'VL', isCycleStart: false },
      { id: 'c', date: addDays(today, -1), stretch: '0' },
    ]);
    const { app } = renderWithApp(() => <Shell />);
    app.nav.go('chart');
    flush();
    expect(within(cells()[1] as HTMLElement).getByText('Unusual')).toBeInTheDocument();
    fireEvent.contextMenu(cells()[1] as HTMLElement);
    flush();
    expect(screen.getByText('Unusual bleeding')).toBeInTheDocument();
    fireEvent.contextMenu(cells()[2] as HTMLElement);
    flush();
    expect(screen.getByText(/^After the unusual bleeding on /)).toBeInTheDocument();
  });

  it('opens a day, then Today', async () => {
    const { app } = openChart();
    await userEvent.click(cells()[0] as HTMLElement);
    const sheet = within(screen.getByRole('dialog'));
    expect(app.nav.selected()).toBe(addDays(today, -4));
    expect(cells()[0]).toHaveClass('chart-selected');
    await userEvent.click(sheet.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await userEvent.click(cells()[2] as HTMLElement);
    await userEvent.click(screen.getByRole('button', { name: 'Open in Today' }));
    expect(app.nav.tab()).toBe('today');
    expect(app.nav.selected()).toBe(addDays(today, -2));
  });

  it('closes the day with Escape', async () => {
    openChart();
    await userEvent.click(cells()[0] as HTMLElement);
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
    flush();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  const fakeLayout = () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element
    ) {
      const scrolled = (this.closest('.chart-scroll') as HTMLElement).scrollLeft;
      return { left: 0, right: 500 - scrolled } as DOMRect;
    });
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(300);
  };
  const longCycles = () =>
    storeObservations([
      { id: 'a', date: addDays(today, -40), bleeding: 'H' },
      { id: 'c', date: addDays(today, -15), stretch: '0' },
      { id: 'b', date: addDays(today, -10), bleeding: 'H' },
    ]);
  const scrolls = () => [...document.querySelectorAll<HTMLElement>('.chart-scroll')];
  const frame = () => new Promise(requestAnimationFrame);

  it('opens on today, and scrolls the rows together', async () => {
    fakeLayout();
    longCycles();
    const { app } = renderWithApp(() => <Shell />);
    app.nav.go('chart');
    flush();
    await frame();
    expect(document.querySelectorAll('.chart-blank')).toHaveLength(19);
    expect(scrolls().map(row => row.scrollLeft)).toEqual([216, 216]);
    const [first, second] = scrolls();
    first!.scrollLeft = 120;
    fireEvent.scroll(first as HTMLElement);
    expect(second?.scrollLeft).toBe(120);
    fireEvent.scroll(first as HTMLElement);
    expect(second?.scrollLeft).toBe(120);
    vi.restoreAllMocks();
  });

  it('does not pull a row back when another row reports the scroll it was given', async () => {
    fakeLayout();
    longCycles();
    const { app } = renderWithApp(() => <Shell />);
    app.nav.go('chart');
    flush();
    await frame();
    const [first, second] = scrolls();
    fireEvent.scroll(first as HTMLElement);
    fireEvent.scroll(second as HTMLElement);
    first!.scrollLeft = 120;
    fireEvent.scroll(first as HTMLElement);
    first!.scrollLeft = 150;
    fireEvent.scroll(second as HTMLElement);
    expect(first?.scrollLeft).toBe(150);
    fireEvent.scroll(first as HTMLElement);
    expect(second?.scrollLeft).toBe(150);
    vi.restoreAllMocks();
  });

  it('keeps the place when the days change, and goes back to today on a new view', async () => {
    fakeLayout();
    longCycles();
    const { app } = renderWithApp(() => <Shell />);
    app.nav.go('chart');
    flush();
    await frame();
    const [first] = scrolls();
    first!.scrollLeft = 40;
    fireEvent.scroll(first as HTMLElement);
    app.data.saveObservation({ date: addDays(today, -5), stretch: '0' });
    flush();
    await frame();
    expect(scrolls().map(row => row.scrollLeft)).toEqual([40, 40]);
    await userEvent.click(screen.getByRole('button', { name: 'Stamps' }));
    flush();
    await frame();
    expect(scrolls().map(row => row.scrollLeft)).toEqual([216, 216]);
    vi.restoreAllMocks();
  });

  it('says how the chart starts when there is no day', () => {
    const { app } = renderWithApp(() => <Shell />);
    app.nav.go('chart');
    flush();
    expect(screen.getByText('Your chart appears here once you log a day.')).toBeInTheDocument();
    expect(screen.queryByText(/^Long-press/)).toBeNull();
  });
});
