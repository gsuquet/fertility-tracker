import { createRoot, flush } from 'solid-js';
import { getTodayStr } from '../../../utils/dateUtils';
import { createNav } from '../nav';

describe('createNav', () => {
  it('opens and closes the sheets, and leaves them when the page changes', () => {
    const nav = createRoot(() => createNav());
    expect(nav.tab()).toBe('today');
    expect(nav.selected()).toBe(getTodayStr());

    nav.openLog('2026-01-02');
    nav.openGuide('R');
    nav.openSettings();
    nav.select('2026-01-01');
    flush();
    expect([nav.logDate(), nav.guide(), nav.settings(), nav.selected()]).toEqual([
      '2026-01-02',
      'R',
      'home',
      '2026-01-01',
    ]);

    nav.closeLog();
    nav.closeGuide();
    nav.openSettings('backup');
    flush();
    expect([nav.logDate(), nav.guide(), nav.settings()]).toEqual([null, null, 'backup']);
    nav.closeSettings();
    flush();
    expect(nav.settings()).toBeNull();

    nav.openGuide('all');
    nav.openSettings();
    nav.go('chart');
    flush();
    expect([nav.tab(), nav.guide(), nav.settings()]).toEqual(['chart', null, null]);
  });

  it('shows and hides a toast with its undo', () => {
    const nav = createRoot(() => createNav());
    const undo = vi.fn();
    nav.showToast('Saved', undo);
    flush();
    expect(nav.toast()).toEqual({ text: 'Saved', undo });
    nav.hideToast();
    flush();
    expect(nav.toast()).toBeNull();
  });
});
