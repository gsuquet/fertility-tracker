import { For, Match, Show, Switch } from 'solid-js';
import { addDays, getTodayStr } from '../../utils/dateUtils';
import { Icon } from '../components/Icon';
import type { IconName } from '../components/Icon';
import type { Dictionary } from '../i18n/i18n';
import type { Tab } from '../state/nav';
import { Calendar } from '../calendar/Calendar';
import { Chart } from '../chart/Chart';
import { GuideSheet } from '../guide/GuideSheet';
import { Insights } from '../insights/Insights';
import { Settings } from '../settings/Settings';
import { LogSheet } from '../log/LogSheet';
import { Today } from '../today/Today';
import { AppSyncDialogs } from '../sync/AppSyncDialogs';
import { Toast } from './Toast';
import { useApp } from './context';
import './shell.css';

const TABS: Tab[] = ['today', 'chart', 'calendar', 'insights'];

function Header() {
  const { i18n, nav } = useApp();
  const t = () => i18n.dict();
  const isToday = () => nav.selected() === getTodayStr();
  return (
    <header class="app-header">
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
          <div class="date-nav">
            <button
              type="button"
              class="icon-button"
              aria-label={t().today.previous}
              onClick={() => nav.select(addDays(nav.selected(), -1))}
            >
              <Icon name="left" />
            </button>
            <h1 class="date-title" tabindex="-1">
              <button type="button" onClick={() => nav.select(getTodayStr())}>
                {i18n.date(nav.selected(), { weekday: 'short', day: 'numeric', month: 'short' })}
              </button>
            </h1>
            <button
              type="button"
              class="icon-button"
              aria-label={t().today.next}
              disabled={isToday()}
              onClick={() => nav.select(addDays(nav.selected(), 1))}
            >
              <Icon name="right" />
            </button>
          </div>
        </Match>
      </Switch>
      <div class="grow" />
      <Show when={!nav.settings() && nav.tab() === 'today' && !isToday()}>
        <button type="button" class="text-button" onClick={() => nav.select(getTodayStr())}>
          {t().today.jump}
        </button>
      </Show>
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
        class="icon-button"
        aria-label={t().app.settings}
        onClick={() => nav.openSettings()}
      >
        <Icon name="gear" stroke={1.8} />
      </button>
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
            onClick={() => nav.go(tab)}
          >
            <Icon name={tab as IconName} />
            <span>{i18n.dict().app.tabs[tab]}</span>
          </button>
        )}
      </For>
    </nav>
  );
}

export function Shell() {
  const { nav } = useApp();
  return (
    <div class="shell">
      <Header />
      <main class="page">
        <Show
          when={nav.settings()}
          fallback={
            <Switch>
              <Match when={nav.tab() === 'today'}>
                <Today />
              </Match>
              <Match when={nav.tab() === 'chart'}>
                <Chart />
              </Match>
              <Match when={nav.tab() === 'calendar'}>
                <Calendar />
              </Match>
              <Match when={nav.tab() === 'insights'}>
                <Insights />
              </Match>
            </Switch>
          }
        >
          {page => <Settings page={page()} />}
        </Show>
      </main>
      <TabBar />
      <Show when={nav.logDate()}>{date => <LogSheet date={date()} />}</Show>
      <Show when={nav.guide()}>{key => <GuideSheet focus={key()} />}</Show>
      <AppSyncDialogs />
      <Toast />
    </div>
  );
}
