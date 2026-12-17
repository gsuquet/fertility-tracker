import { useApp } from '../app/context';
import { Dialog } from '../components/Dialog';
import { Icon } from '../components/Icon';
import { dayView } from '../model/day';
import { DayCard } from './DayCard';

/** The selected day over the chart or the calendar, with a way to open it in Today. */
export function DaySheet(props: { onClose: () => void }) {
  const { i18n, data, nav } = useApp();
  return (
    <Dialog labelledBy="day-sheet-title" onClose={() => props.onClose()} class="sheet day-sheet">
      <header class="sheet-head">
        <h2 id="day-sheet-title">
          {i18n.date(nav.selected(), { weekday: 'long', day: 'numeric', month: 'long' })}
        </h2>
        <button
          type="button"
          class="icon-button"
          aria-label={i18n.dict().app.close}
          onClick={() => props.onClose()}
        >
          <Icon name="close" />
        </button>
      </header>
      <div class="sheet-body">
        <DayCard day={dayView(data.observations(), data.cycles(), nav.selected())} />
        <button
          type="button"
          class="button-secondary"
          onClick={() => {
            props.onClose();
            nav.go('today');
          }}
        >
          {i18n.dict().chart.openToday}
        </button>
      </div>
    </Dialog>
  );
}
