import { screen } from '@solidjs/testing-library';
import userEvent from '@testing-library/user-event';
import { flush } from 'solid-js';
import { chartImageUrl, saveChartFile } from '../../../utils/chartImage';
import { addDays, getTodayStr } from '../../../utils/dateUtils';
import { Shell } from '../../app/Shell';
import { storeFixture, storeObservations } from '../../test/data';
import { renderWithApp } from '../../test/render';

vi.mock('../../../utils/chartImage', async original => ({
  ...(await original<object>()),
  saveChartFile: vi.fn(),
  chartImageUrl: vi.fn(),
}));

const openExport = () => {
  const view = renderWithApp(() => <Shell />);
  view.app.nav.openSettings('export');
  flush();
  return view;
};
const click = async (name: string) => {
  await userEvent.click(screen.getByRole('button', { name }));
  flush();
};
const saved = () => vi.mocked(saveChartFile).mock.calls.at(-1);

describe('ExportPage', () => {
  beforeEach(() => {
    vi.mocked(saveChartFile).mockReset().mockResolvedValue('downloaded');
    vi.mocked(chartImageUrl).mockReset();
    vi.spyOn(window, 'print').mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it('saves the PDF of the current cycle, in the words of the language', async () => {
    storeFixture();
    openExport();
    const boxes = screen.getAllByRole('checkbox');
    expect(boxes).toHaveLength(3);
    expect(boxes[0]).toBeChecked();
    expect(screen.getByText('Current')).toBeInTheDocument();
    await click('Download PDF');
    const [cycles, text, detail] = saved() ?? [];
    expect(cycles).toHaveLength(1);
    expect(text?.locale).toBe('en-US');
    expect(text?.chartStrip.cycleBadge).toBe('Cycle');
    expect(detail).toBe('cycle-3');
    await vi.waitFor(() => expect(screen.getByText('PDF saved')).toBeInTheDocument());
  });

  it('names the file by the cycles chosen, and needs one', async () => {
    storeFixture();
    openExport();
    const [current, second, third] = screen.getAllByRole('checkbox') as HTMLElement[];
    await userEvent.click(second as HTMLElement);
    flush();
    await click('Download PDF');
    expect(saved()?.[2]).toBe('selected-cycles');
    await userEvent.click(third as HTMLElement);
    flush();
    await click('Download PDF');
    expect(saved()?.[2]).toBe('all-cycles');
    for (const box of [current, second, third]) await userEvent.click(box as HTMLElement);
    flush();
    expect(screen.getByRole('button', { name: 'Download PDF' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Print' })).toBeDisabled();
  });

  it('starts from the cycle chosen on the chart', () => {
    storeFixture();
    const view = renderWithApp(() => <Shell />);
    const oldest = view.app.data.cycles().at(-1)?.id as string;
    view.app.data.selectCycle(oldest);
    view.app.nav.openSettings('export');
    flush();
    expect(screen.getAllByRole('checkbox').at(-1)).toBeChecked();
  });

  it('puts the notes in the file unless the person leaves them out', async () => {
    storeObservations([
      { id: 'a', date: addDays(getTodayStr(), -1), bleeding: 'H', notes: 'Tired' },
      { id: 'b', date: getTodayStr(), bleeding: 'M' },
    ]);
    openExport();
    const notes = () => saved()?.[0].flatMap(c => c.cycle.observations.map(o => o.notes));
    const box = screen.getByRole('checkbox', { name: /^Include my notes/ });
    expect(box).toBeChecked();
    await click('Download PDF');
    expect(notes()).toContain('Tired');
    await userEvent.click(box);
    flush();
    await click('Download PDF');
    expect(notes()).toEqual([undefined, undefined]);
  });

  it('gives a blank cycle on an empty chart', async () => {
    openExport();
    expect(screen.getByText(/Your chart is empty/)).toBeInTheDocument();
    await click('Download PDF');
    expect(saved()?.[0]?.[0]?.cycle.startDate).toBe(getTodayStr());
    expect(saved()?.[2]).toBe('cycle-1');
  });

  it('says nothing when the share sheet closes, and says when the browser fails', async () => {
    storeFixture();
    openExport();
    vi.mocked(saveChartFile).mockResolvedValueOnce('cancelled');
    await click('Download PDF');
    await Promise.resolve();
    flush();
    expect(screen.queryByText('PDF saved')).toBeNull();
    vi.mocked(saveChartFile).mockResolvedValueOnce('failed');
    await click('Download PDF');
    await vi.waitFor(() => {
      flush();
      expect(screen.getByText(/could not draw the chart/)).toBeInTheDocument();
    });
  });

  it('prints the image of the chart', async () => {
    storeFixture();
    const { container } = openExport();
    await click('Print');
    expect(window.print).not.toHaveBeenCalled();
    expect(screen.getByText(/could not draw the chart/)).toBeInTheDocument();
    vi.mocked(chartImageUrl).mockReturnValue('data:image/png;base64,AAA');
    await click('Print');
    expect(window.print).toHaveBeenCalledOnce();
    expect(container.querySelector('.print-image')).toHaveAttribute(
      'src',
      'data:image/png;base64,AAA'
    );
  });
});
