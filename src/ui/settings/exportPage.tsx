import { For, Show, createMemo, createSignal, flush, untrack } from 'solid-js';
import { numberCycles, printedSpan } from '../../domain/cycleDays';
import { chartImageUrl, saveChartFile } from '../../utils/chartImage';
import type { ChartImageText } from '../../utils/chartImage';
import { getTodayStr } from '../../utils/dateUtils';
import { selectPrintCycles, withoutNotes } from '../../utils/printCycles';
import { useApp } from '../app/context';

const SHORT_DATE = { day: 'numeric', month: 'short' } as const;

/** The chart of the chosen cycles as a PDF file or on paper, as the practitioner reads it. */
export function ExportPage() {
  const { i18n, data, nav } = useApp();
  const t = () => i18n.dict().settings.export;
  const cycles = () => data.cycles();
  const listed = createMemo(() =>
    numberCycles(cycles()).map(numbered => ({ ...numbered, span: printedSpan(numbered) }))
  );
  const first = untrack(() =>
    data.selectedCycleId() === 'all' ? cycles()[0]?.id : data.selectedCycleId()
  );
  const [chosen, setChosen] = createSignal<string[]>(first ? [first] : []);
  const [notes, setNotes] = createSignal(true);
  const [printImage, setPrintImage] = createSignal<string | null>(null);

  const ids = () => (cycles().length ? chosen() : ['all']);
  const toggle = (id: string) =>
    setChosen(list => (list.includes(id) ? list.filter(c => c !== id) : [...list, id]));
  const text = (): ChartImageText => ({ locale: i18n.locale(), ...i18n.dict().chartFile });
  const chosenCycles = () => selectPrintCycles(cycles(), ids(), getTodayStr());
  const hasNotes = () =>
    chosenCycles().some(({ cycle }) => cycle.observations.some(obs => obs.notes?.trim()));
  const printCycles = () => (notes() ? chosenCycles() : withoutNotes(chosenCycles()));
  const fileDetail = () => {
    const list = printCycles();
    if (list.length === 1) return `cycle-${list[0]?.number}`;
    return list.length < cycles().length ? 'selected-cycles' : 'all-cycles';
  };

  // The file is made in the click: iOS opens its share sheet only from a click
  const savePdf = async () => {
    const result = await saveChartFile(printCycles(), text(), fileDetail());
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
          <For each={listed()}>
            {({ cycle, number, isLatest, span }) => (
              <label class="settings-choice">
                <input
                  type="checkbox"
                  checked={chosen().includes(cycle.id)}
                  onChange={() => toggle(cycle.id)}
                />
                <span>
                  <span class="settings-cycle-name">
                    {i18n.format(t().cycle, { n: number })}
                    {isLatest ? <span class="settings-tag">{t().current}</span> : null}
                  </span>
                  <small>
                    {i18n.date(cycle.startDate, SHORT_DATE)} – {i18n.date(span.end, SHORT_DATE)} ·{' '}
                    {i18n.plural(t().days, span.length)}
                  </small>
                </span>
              </label>
            )}
          </For>
        </fieldset>
      </Show>
      <Show when={hasNotes()}>
        <div class="card settings-box">
          <label class="settings-choice">
            <input type="checkbox" checked={notes()} onChange={() => setNotes(on => !on)} />
            <span>
              {t().notes}
              <small>{t().notesHint}</small>
            </span>
          </label>
        </div>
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
