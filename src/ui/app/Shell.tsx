import { haptic } from '../../utils/haptics';
import { For, Match, Show, Switch, createEffect, onSettled } from 'solid-js';
import { addDays, getTodayStr } from '../../utils/dateUtils';
import { Icon } from '../components/Icon';
import { PrevNext } from '../components/PrevNext';
import type { Dictionary } from '../i18n/i18n';
import { TABS } from '../state/nav';
import { Calendar } from '../calendar/Calendar';
import { Chart } from '../chart/Chart';
import { GuideSheet } from '../guide/GuideSheet';
import { Insights } from '../insights/Insights';
import { Settings } from '../settings/Settings';
import { useAppBadge, useShortcuts } from '../state/device';
import { useHistory } from '../state/history';
import { takeLogDraft } from '../state/logDraft';
import { createSharedData } from '../state/sharedData';
import { CatchUpSheet } from '../log/CatchUpSheet';
import { LogSheet } from '../log/LogSheet';
import { SightingSheet } from '../log/SightingSheet';
import { Today } from '../today/Today';
import { AppSyncDialogs } from '../sync/AppSyncDialogs';
import { needsAttention } from '../../utils/syncFailure';
import {
  clearLaunchShortcut,
  listenForLaunches,
  readLaunchShortcut,
} from '../../utils/launchShortcut';
import type { LaunchShortcut } from '../../utils/launchShortcut';
import { readStorage } from '../../utils/storage';
import { STORAGE_HAS_SEEN_WELCOME_KEY } from '../../utils/storageKeys';
import { Notices } from './Notices';
import { Toast } from './Toast';
import { TopBanner } from './TopBanner';
import { AppContext, useApp } from './context';
import './shell.css';

const PAGES = { today: Today, chart: Chart, calendar: Calendar, insights: Insights };

function Header() {
  const { i18n, nav, sync } = useApp();
  const attention = () =>
    needsAttention(
      {
        hasRecord: sync.hasRecord(),
        lastError: sync.lastError(),
        failures: sync.failures(),
        lastSyncedAt: sync.lastSyncedAt(),
      },
      Date.now()
    );
  const t = () => i18n.dict();
  const isToday = () => nav.selected() === getTodayStr();
  const isPastDay = () => !nav.settings() && nav.tab() === 'today' && !isToday();
  const date = () =>
    i18n.date(nav.selected(), { weekday: 'short', day: 'numeric', month: 'short' });
  return (
    <header class="app-header">
      <div class={['header-pill header-place', { 'past-day': isPastDay() }]}>
        <Show
          when={nav.settings()}
          fallback={
            <span class="brand" role="img" aria-label={t().shell.brand}>
              <Icon name="sprout" size={18} stroke={2} />
            </span>
          }
        >
          {page => (
            <button
              type="button"
              class="icon-button"
              aria-label={t().app.back}
              onClick={() => (page() === 'home' ? nav.closeSettings() : nav.openSettings())}
            >
              <Icon name="left" />
            </button>
          )}
        </Show>
        <Switch fallback={<h1 class="page-title">{t().app.tabs[nav.tab()]}</h1>}>
          <Match when={nav.settings()}>
            {page => (
              <h1 class="page-title">
                {page() === 'home'
                  ? t().settings.title
                  : t().settings.pages[page() as keyof Dictionary['settings']['pages']]}
              </h1>
            )}
          </Match>
          <Match when={nav.tab() === 'today'}>
            <PrevNext
              class="date-nav"
              previous={t().today.previous}
              next={t().today.next}
              isLast={isToday()}
              onMove={by => nav.select(addDays(nav.selected(), by))}
            >
              <h1 class="date-title" tabindex="-1">
                <button
                  type="button"
                  aria-label={isToday() ? undefined : `${date()}, ${t().today.backToToday}`}
                  onClick={() => nav.select(getTodayStr())}
                >
                  {date()}
                  <Show when={!isToday()}>
                    <span class="back-to-today">
                      <Icon name="return" size={14} stroke={2.4} />
                      {t().today.jump}
                    </span>
                  </Show>
                </button>
              </h1>
            </PrevNext>
          </Match>
        </Switch>
      </div>
      <Show when={isPastDay()}>
        <button type="button" class="text-button jump" onClick={() => nav.select(getTodayStr())}>
          {t().today.jump}
        </button>
      </Show>
      <div class="header-pill header-actions">
        <button
          type="button"
          class="icon-button"
          aria-label={t().app.guide}
          onClick={() => nav.openGuide('all')}
        >
          <Icon name="help" stroke={1.8} />
        </button>
        <button
          type="button"
          class={['icon-button', { 'gear-attention': attention() }]}
          aria-label={attention() ? t().app.settingsAttention : t().app.settings}
          onClick={() => nav.openSettings()}
        >
          <Icon name="gear" stroke={1.8} />
        </button>
      </div>
    </header>
  );
}

function TabBar() {
  const { i18n, nav } = useApp();
  return (
    <nav class="tab-bar" aria-label={i18n.dict().app.pages}>
      <For each={TABS}>
        {tab => (
          <button
            type="button"
            aria-current={!nav.settings() && nav.tab() === tab ? 'page' : undefined}
            onClick={() => {
              haptic('light');
              nav.go(tab);
            }}
          >
            <Icon name={tab} />
            <span>{i18n.dict().app.tabs[tab]}</span>
          </button>
        )}
      </For>
    </nav>
  );
}

/** The page of the tab. A partner device shows the shared chart, read only. */
function Tabs() {
  const app = useApp();
  const shared = createSharedData(app.data, app.sync.sharedDays);
  const tabs = () => {
    const Page = PAGES[app.nav.tab()];
    return <Page />;
  };
  return (
    <>
      <Notices />
      <Show when={shared.active()} fallback={tabs()}>
        <p class="shared-note">{app.i18n.dict().shell.sharedNote}</p>
        <AppContext value={{ ...app, data: shared.view }}>{tabs()}</AppContext>
      </Show>
    </>
  );
}

function useAppKeys() {
  const { nav, sync } = useApp();
  const onToday = () => !nav.settings() && nav.tab() === 'today';
  const moveDay = (by: number) => {
    const next = addDays(nav.selected(), by);
    if (onToday() && next <= getTodayStr()) nav.select(next);
  };
  useShortcuts({
    today: () => nav.go('today'),
    chart: () => nav.go('chart'),
    calendar: () => nav.go('calendar'),
    analytics: () => nav.go('insights'),
    newEntry: () => {
      // Nobody changes the shared chart
      if (sync.sharedDays() === null) nav.openLog(nav.selected());
    },
    prevDay: () => moveDay(-1),
    nextDay: () => moveDay(1),
    goToToday: () => {
      if (onToday()) nav.select(getTodayStr());
    },
    help: () => nav.openSettings('shortcuts'),
  });
}

/** The shortcuts of the app icon, and a backup file opened with the app. */
function useLaunches() {
  const { nav, sync } = useApp();
  const open = (shortcut: LaunchShortcut) => {
    if (shortcut === 'chart') {
      nav.go('chart');
      return;
    }
    nav.go('today');
    // The welcome comes first, nobody changes the shared chart, and an open log keeps its draft
    if (!readStorage(STORAGE_HAS_SEEN_WELCOME_KEY) || sync.sharedDays() !== null || nav.logDate())
      return;
    nav.openLog(getTodayStr());
  };
  const first = readLaunchShortcut();
  onSettled(() => {
    clearLaunchShortcut();
    const draft = takeLogDraft();
    if (draft && sync.sharedDays() === null) nav.openLog(draft.date, draft);
    if (first) open(first);
    listenForLaunches(open, text => nav.openRestore(text));
  });
}

export function Shell() {
  const { nav, data } = useApp();
  useHistory(nav);
  useAppKeys();
  useLaunches();
  useAppBadge(data.observations);
  let main!: HTMLElement;
  // The pages share one scroll area: each page starts at its top
  createEffect(
    () => `${nav.tab()} ${nav.settings()}`,
    () => {
      main.scrollTop = 0;
    }
  );
  return (
    <div class="shell">
      <Header />
      <TopBanner />
      <main
        class="page"
        ref={element => {
          main = element;
        }}
      >
        <Show when={nav.settings()} fallback={<Tabs />}>
          {page => <Settings page={page()} />}
        </Show>
      </main>
      <TabBar />
      <Show when={nav.logDate()}>{date => <LogSheet date={date()} />}</Show>
      <Show when={nav.sighting()}>{open => <SightingSheet {...open()} />}</Show>
      <Show when={nav.catchUp()}>{dates => <CatchUpSheet dates={dates()} />}</Show>
      <Show when={nav.guide()}>{key => <GuideSheet focus={key()} />}</Show>
      <AppSyncDialogs />
      <Toast />
    </div>
  );
}
