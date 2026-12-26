import { fireEvent, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { addDays, getTodayStr } from '../../../utils/dateUtils';
import { STORAGE_UNUSUAL_NEWS_SEEN_KEY } from '../../../utils/storageKeys';
import { storeObservations } from '../../test/data';
import { renderWithApp } from '../../test/render';
import { Today } from '../Today';

const ago = (n: number) => addDays(getTodayStr(), -n);
const title = 'The count after unusual bleeding';
const seen = () => localStorage.getItem(STORAGE_UNUSUAL_NEWS_SEEN_KEY);
const click = (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }));
  flush();
};
const open = () => renderWithApp(() => <Today />).app;
const storeUnusual = () =>
  storeObservations([
    { id: 'a', date: ago(5), stretch: '0' },
    { id: 'b', date: ago(4), bleeding: 'VL', isCycleStart: false },
    { id: 'c', date: ago(3), stretch: '0' },
    { id: 'd', date: ago(2), stretch: '0' },
  ]);

describe('UnusualBleedingNews', () => {
  it('says it once, and opens the first of the days', () => {
    storeUnusual();
    const app = open();
    expect(screen.getByRole('region', { name: title })).toHaveTextContent('2 days of your chart');
    click('See the latest one');
    expect(app.nav.selected()).toBe(ago(3));
    app.nav.select(getTodayStr());
    flush();
    expect(screen.queryByRole('region', { name: title })).toBeNull();
    expect(seen()).toBe('true');
  });

  it('closes with OK', () => {
    storeUnusual();
    open();
    click('OK');
    expect(screen.queryByRole('region', { name: title })).toBeNull();
  });

  it('never shows on a chart that had no such day', () => {
    open();
    expect(screen.queryByRole('region', { name: title })).toBeNull();
    expect(seen()).toBe('true');
  });
});
