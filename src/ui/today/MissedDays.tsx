import { Show, createMemo } from 'solid-js';
import { hasUserObservations } from '../../domain/backupReminder';
import { missedDays } from '../../domain/missedDays';
import { addDays, getTodayStr } from '../../utils/dateUtils';
import { useApp } from '../app/context';
import { Icon } from '../components/Icon';

/** The most dates that the row names. */
const NAMED = 3;

/** The recent days without a code, with a way to go through them or to leave them empty. */
export function MissedDays() {
  const { i18n, data, nav, sightings } = useApp();
  const t = () => i18n.dict().missed;
  const dates = createMemo(() => {
    const own = hasUserObservations(data.observations());
    return missedDays(
      {
        // The demo has nothing to catch up on
        cycle: own ? data.cycles()[0] : undefined,
        sighted: sightings.dates(),
        leftEmpty: sightings.leftEmpty(),
      },
      data.observations(),
      getTodayStr()
    );
  });
  const short = (date: string) => i18n.date(date, { day: 'numeric', month: 'short' });
  /** The sightings of the only missed day. */
  const waiting = () => (dates().length === 1 ? sightings.on(dates()[0] as string).length : 0);
  const title = () => {
    const [first] = dates() as [string];
    if (!waiting()) return i18n.plural(t().title, dates().length);
    return first === addDays(getTodayStr(), -1)
      ? t().yesterday
      : i18n.format(t().noCode, { date: short(first) });
  };
  const text = () => {
    if (waiting()) return i18n.plural(t().sightings, waiting());
    const all = dates().map(short);
    // One more date takes no more room than "and 1 more"
    if (all.length <= NAMED + 1) return i18n.list(all);
    const others = i18n.format(t().others, { n: all.length - NAMED });
    return i18n.list([...all.slice(0, NAMED), others]);
  };
  return (
    <Show when={dates().length}>
      <section class="card missed" aria-label={title()}>
        <div class="missed-text">
          <strong>{title()}</strong>
          <span>{text()}</span>
        </div>
        <button type="button" class="button-secondary" onClick={() => nav.openCatchUp(dates())}>
          {waiting() ? t().review : t().open}
        </button>
        <button
          type="button"
          class="icon-button"
          aria-label={t().leave}
          onClick={() => nav.showToast(t().left, sightings.leave(dates()))}
        >
          <Icon name="close" size={18} />
        </button>
      </section>
    </Show>
  );
}
