import { Show, createSignal, untrack } from 'solid-js';
import { hasUserObservations } from '../../domain/backupReminder';
import { numberCycles, firstDays, printedSpan } from '../../domain/cycleDays';
import { readStorage, writeStorage } from '../../utils/storage';
import { STORAGE_UNUSUAL_NEWS_SEEN_KEY } from '../../utils/storageKeys';
import { useApp } from '../app/context';

/**
 * Says once that the count of three now follows the unusual bleeding of the days that were logged
 * before. A chart without such days never gets the message.
 */
export function UnusualBleedingNews() {
  const { i18n, data, nav } = useApp();
  const t = () => i18n.dict().unusualNews;
  const close = () => {
    writeStorage(STORAGE_UNUSUAL_NEWS_SEEN_KEY, 'true');
    setChanged([]);
  };
  // Only the days of the start: a day logged later is no news
  const [changed, setChanged] = createSignal<string[]>(
    untrack(() => {
      if (readStorage(STORAGE_UNUSUAL_NEWS_SEEN_KEY) === 'true') return [];
      const own = hasUserObservations(data.observations()) ? data.cycles() : [];
      const dates = numberCycles(own).flatMap(cycle =>
        firstDays(cycle.cycle, printedSpan(cycle).length).flatMap(day =>
          day.countsFrom ? day.date : []
        )
      );
      if (!dates.length) writeStorage(STORAGE_UNUSUAL_NEWS_SEEN_KEY, 'true');
      return dates;
    })
  );
  return (
    <Show when={changed().length}>
      <section class="card unusual-news" aria-labelledby="unusual-news-title">
        <strong id="unusual-news-title">{t().title}</strong>
        <span>{i18n.plural(t().text, changed().length)}</span>
        <div>
          <button
            type="button"
            class="button-text"
            onClick={() => {
              const [first] = changed() as [string];
              close();
              nav.select(first);
            }}
          >
            {t().see}
          </button>
          <button type="button" class="button-text" onClick={close}>
            {t().ok}
          </button>
        </div>
      </section>
    </Show>
  );
}
