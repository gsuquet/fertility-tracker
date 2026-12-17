import { createSignal } from 'solid-js';
import { getTodayStr } from '../../utils/dateUtils';

export type Tab = 'today' | 'chart' | 'calendar' | 'insights';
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
  const [tab, setTab] = createSignal<Tab>('today');
  const [selected, setSelected] = createSignal(getTodayStr());
  const [logDate, setLogDate] = createSignal<string | null>(null);
  const [guide, setGuide] = createSignal<GuideKey | null>(null);
  const [settings, setSettings] = createSignal<string | null>(null);
  const [toast, setToast] = createSignal<Toast | null>(null);
  const [launched, setLaunched] = createSignal<{ text: string } | null>(null);
  return {
    tab,
    selected,
    logDate,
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
    go(next: Tab) {
      setSettings(null);
      setGuide(null);
      setTab(next);
    },
    select: (date: string) => setSelected(date),
    openLog: (date: string) => setLogDate(date),
    closeLog: () => setLogDate(null),
    openGuide: (key: GuideKey) => setGuide(key),
    closeGuide: () => setGuide(null),
    openSettings: (page = 'home') => setSettings(page),
    closeSettings: () => setSettings(null),
    showToast: (text: string, undo?: () => void) => setToast({ text, undo }),
    hideToast: () => setToast(null),
  };
}
