import { createSignal, untrack } from 'solid-js';
import type { Dictionary } from '../i18n/i18n';
import { runViewTransition } from './transition';
import type { Observation } from '../../types/crms';
import { getTodayStr } from '../../utils/dateUtils';

export type Tab = 'today' | 'chart' | 'calendar' | 'insights';
export const TABS: readonly Tab[] = ['today', 'chart', 'calendar', 'insights'];

export type SettingsPage = 'home' | keyof Dictionary['settings']['pages'];

/** The page of a hash such as `#chart`. `#analytics` is the name of 1.x. Else Today. */
export const parseTabHash = (hash: string): Tab =>
  hash === '#analytics' ? 'insights' : (TABS.find(tab => `#${tab}` === hash) ?? 'today');
/** A stamp of the guide: R, G, W, P, L, Y or E, or `all` for the whole guide. */
export type StampKey = 'R' | 'G' | 'W' | 'P' | 'L' | 'Y' | 'E';
export type GuideKey = StampKey | 'all';

export interface Toast {
  text: string;
  undo?: (() => void) | undefined;
}

export type Nav = ReturnType<typeof createNav>;

/** Where the person is in the app: the page, the selected day and the open sheets. */
export function createNav() {
  const [tab, setTab] = createSignal<Tab>(parseTabHash(window.location.hash));
  const [selected, setSelected] = createSignal(getTodayStr());
  const [logDate, setLogDate] = createSignal<string | null>(null);
  const [logDraft, setLogDraft] = createSignal<Observation | null>(null);
  const [sighting, setSighting] = createSignal<{ date: string; id: number | null } | null>(null);
  const [catchUp, setCatchUp] = createSignal<string[] | null>(null);
  const [guide, setGuide] = createSignal<GuideKey | null>(null);
  const [settings, setSettings] = createSignal<SettingsPage | null>(null);
  const [toast, setToast] = createSignal<Toast | null>(null);
  const [launched, setLaunched] = createSignal<{ text: string } | null>(null);
  return {
    tab,
    selected,
    logDate,
    /** The day that the form starts with, when it is not the saved day. */
    logDraft,
    /** The open sighting: a new one has no id. */
    sighting,
    /** The days without a code that the open sheet goes through. */
    catchUp,
    guide,
    settings,
    toast,
    /** A backup file opened with the app, for the restore page. */
    launched,
    openRestore(text: string) {
      setLaunched({ text });
      setSettings('restore');
    },
    takeLaunched: () => setLaunched(null),
    /** Opens a page: it slides in the page order unless `animate` is false. */
    go(next: Tab, animate = true) {
      setSettings(null);
      setGuide(null);
      const from = untrack(tab);
      if (next === from) return;
      const update = () => setTab(next);
      if (!animate) update();
      else runViewTransition(update, TABS.indexOf(next) > TABS.indexOf(from) ? 'forward' : 'back');
    },
    select: (date: string) => setSelected(date),
    openLog(date: string, draft: Observation | null = null) {
      setLogDraft(draft);
      setLogDate(date);
    },
    closeLog: () => setLogDate(null),
    openSighting: (date: string, id: number | null = null) => setSighting({ date, id }),
    closeSighting: () => setSighting(null),
    openCatchUp: (dates: string[]) => setCatchUp(dates),
    closeCatchUp: () => setCatchUp(null),
    openGuide: (key: GuideKey) => setGuide(key),
    closeGuide: () => setGuide(null),
    openSettings: (page: SettingsPage = 'home') => setSettings(page),
    closeSettings: () => setSettings(null),
    showToast: (text: string, undo?: () => void) => setToast({ text, undo }),
    hideToast: () => setToast(null),
  };
}
