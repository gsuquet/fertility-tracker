import { For, Show, createSignal, flush, untrack } from 'solid-js';
import { getCycleEndDate } from '../../domain/cycleBoundaryDetector';
import { chartImageUrl, saveChartFile } from '../../utils/chartImage';
import type { ChartImageText } from '../../utils/chartImage';
import { getTodayStr } from '../../utils/dateUtils';
import { cycleLength, selectPrintCycles } from '../../utils/printCycles';
import { useApp } from '../app/context';

const SHORT_DATE = { day: 'numeric', month: 'short' } as const;

/** The chart of the chosen cycles as a PDF file or on paper, as the practitioner reads it. */
export function ExportPage() {
  const { i18n, data, nav } = useApp();
  const t = () => i18n.dict().settings.export;
  const cycles = () => data.cycles();
  const first = untrack(() =>
    data.selectedCycleId() === 'all' ? cycles()[0]?.id : data.selectedCycleId()
  );
  const [chosen, setChosen] = createSignal<string[]>(first ? [first] : []);
  const [printImage, setPrintImage] = createSignal<string | null>(null);

  const ids = () => (cycles().length ? chosen() : ['all']);
  const toggle = (id: string) =>
    setChosen(list => (list.includes(id) ? list.filter(c => c !== id) : [...list, id]));
  const text = (): ChartImageText => ({ locale: i18n.locale(), ...i18n.dict().chartFile });
  const printCycles = () => selectPrintCycles(cycles(), ids(), getTodayStr());
  const fileDetail = () => {
    const list = printCycles();
    if (list.length === 1) return `cycle-${list[0]?.number}`;
    return list.length < cycles().length ? 'selected-cycles' : 'all-cycles';
  };

  // The file is made in the click: iOS opens its share sheet only from a click
  const savePdf = async () => {
    const result = await saveChartFile(printCycles(), text(), fileDetail(), 'pdf');
    if (result === 'failed') nav.showToast(t().failed);
    else if (result !== 'cancelled') nav.showToast(t().saved);
  };
  const print = () => {
    const url = chartImageUrl(printCycles(), text());
    if (!url) {
      nav.showToast(t().failed);
      return;
    }
    setPrintImage(url);
    flush();
    window.print();
  };

  return (
    <>
      <Show when={cycles().length} fallback={<p class="card settings-disclaimer">{t().empty}</p>}>
        <fieldset class="card settings-box settings-choices">
          <legend class="settings-heading">{t().cycles}</legend>
          <For each={cycles()}>
            {(cycle, index) => (
              <label class="settings-choice">
                <input
                  type="checkbox"
                  checked={chosen().includes(cycle.id)}
                  onChange={() => toggle(cycle.id)}
                />
                <span>
                  <span class="settings-cycle-name">
                    {i18n.format(t().cycle, { n: cycles().length - index() })}
                    {index() === 0 ? <span class="settings-tag">{t().current}</span> : null}
                  </span>
                  <small>
                    {i18n.date(cycle.startDate, SHORT_DATE)} –{' '}
                    {i18n.date(getCycleEndDate(cycle), SHORT_DATE)} ·{' '}
                    {i18n.plural(t().days, cycleLength(cycle))}
                  </small>
                </span>
              </label>
            )}
          </For>
        </fieldset>
      </Show>
      <div class="settings-actions">
        <button
          type="button"
          class="button-primary"
          disabled={!ids().length}
          onClick={() => void savePdf()}
        >
          {t().pdf}
        </button>
        <button type="button" class="button-secondary" disabled={!ids().length} onClick={print}>
          {t().print}
        </button>
      </div>
      <p class="settings-note">{t().note}</p>
      <Show when={printImage()}>{url => <img class="print-image" src={url()} alt="" />}</Show>
    </>
  );
}
