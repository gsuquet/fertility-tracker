import { Match, Show, Switch, createSignal, untrack } from 'solid-js';
import { googleCalendarUrl, reminderFile, tellsHealth } from '../../domain/calendarReminder';
import type { Reminder } from '../../domain/calendarReminder';
import { isBadgeSupported } from '../../pwa/appBadge';
import { getTodayStr } from '../../utils/dateUtils';
import { saveFile } from '../../utils/exportUtils';
import { useApp } from '../app/context';
import { Icon } from '../components/Icon';
import { BadgeToggle } from './devicePages';
import { Choices } from './rows';

const DEFAULT_TIME = '21:00';

type Calendar = 'file' | 'google';

/** The badge of the app icon, and a daily event for the calendar of the person. */
export function RemindersPage() {
  const { i18n } = useApp();
  const t = () => i18n.dict().settings.reminders;
  const [time, setTime] = createSignal(DEFAULT_TIME);
  const defaultTitle = untrack(() => t().defaultTitle);
  const [title, setTitle] = createSignal(defaultTitle);
  const [calendar, setCalendar] = createSignal<Calendar>('file');
  const [state, setState] = createSignal<'form' | 'made' | 'failed'>('form');
  const shownTitle = () => title().trim() || defaultTitle;
  const reminder = (): Reminder => ({
    time: time(),
    title: shownTitle(),
    start: getTodayStr(),
  });
  const makeFile = async () => {
    const text = reminderFile(reminder(), new Date(), crypto.randomUUID());
    // The name of the file shows in the downloads: it does not name the app
    const result = await saveFile(new Blob([text], { type: 'text/calendar' }), 'reminder.ics');
    if (result !== 'cancelled') setState(result === 'failed' ? 'failed' : 'made');
  };
  return (
    <>
      <Show when={isBadgeSupported()}>
        <BadgeToggle />
      </Show>
      <section class="settings-group">
        <h2>{t().title}</h2>
        <div class="card settings-panel">
          <p class="settings-panel-body">{t().intro}</p>
          <div class="reminder-fields">
            <label class="settings-field">
              {t().time}
              <input
                type="time"
                ref={el => {
                  el.value = DEFAULT_TIME;
                }}
                onInput={event => {
                  // An empty field keeps the last valid time
                  if (event.currentTarget.value) setTime(event.currentTarget.value);
                  setState('form');
                }}
              />
            </label>
            <label class="settings-field">
              {t().name}
              <input
                ref={el => {
                  el.value = defaultTitle;
                }}
                maxlength="60"
                autocomplete="off"
                aria-describedby="reminder-title-note"
                onInput={event => {
                  setTitle(event.currentTarget.value);
                  setState('form');
                }}
              />
            </label>
          </div>
          <p
            id="reminder-title-note"
            class={tellsHealth(shownTitle()) ? 'reminder-warning' : 'settings-note'}
            aria-live="polite"
          >
            {tellsHealth(shownTitle()) ? t().tellsHealth : t().nameNote}
          </p>
          <div class="reminder-preview">
            <span>{t().preview}</span>
            <div>
              <Icon name="calendar" size={18} />
              <span>
                <strong>{shownTitle()}</strong>
                {i18n.time(time())}
              </span>
            </div>
          </div>
        </div>
      </section>
      <Choices<Calendar>
        name="calendar"
        label={t().where}
        options={[
          { value: 'file', label: t().file, hint: t().fileHint },
          { value: 'google', label: t().google, hint: t().googleHint },
        ]}
        value={calendar()}
        onChange={value => {
          setCalendar(value);
          setState('form');
        }}
      />
      <Switch>
        <Match when={state() === 'made'}>
          <div class="card settings-panel" role="status">
            <h2 class="settings-panel-title">{t().oneMore}</h2>
            <p class="settings-panel-body">
              {calendar() === 'file' ? t().openFile : t().saveGoogle} {t().cannotSee}
            </p>
            <button type="button" class="button-secondary" onClick={() => setState('form')}>
              {t().again}
            </button>
          </div>
        </Match>
        <Match when={calendar() === 'google'}>
          <a
            class="button-primary button-link"
            href={googleCalendarUrl(reminder())}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setState('made')}
          >
            {t().openGoogle}
          </a>
        </Match>
        <Match when={calendar() === 'file'}>
          <button type="button" class="button-primary" onClick={() => void makeFile()}>
            {t().create}
          </button>
        </Match>
      </Switch>
      <Show when={state() === 'failed'}>
        <p class="settings-error" role="alert">
          {t().failed}
        </p>
      </Show>
      <p class="settings-note">{t().note}</p>
    </>
  );
}
