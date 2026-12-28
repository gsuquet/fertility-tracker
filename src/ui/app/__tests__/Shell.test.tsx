import { screen, within } from '@solidjs/testing-library';
import userEvent from '@testing-library/user-event';
import { addDays, getTodayStr } from '../../../utils/dateUtils';
import { renderWithApp } from '../../test/render';
import { Shell } from '../Shell';

const today = getTodayStr();

describe('Shell', () => {
  it('moves between days and back to today', async () => {
    const { app } = renderWithApp(() => <Shell />);
    const header = within(screen.getByRole('banner'));
    const next = screen.getByRole('button', { name: 'Next day' });
    expect(next).toBeDisabled();
    expect(header.queryByRole('button', { name: 'Today' })).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Previous day' }));
    await userEvent.click(screen.getByRole('button', { name: 'Previous day' }));
    expect(app.nav.selected()).toBe(addDays(today, -2));
    await userEvent.click(next);
    expect(app.nav.selected()).toBe(addDays(today, -1));

    await userEvent.click(header.getByRole('button', { name: /, back to today$/ }));
    expect(app.nav.selected()).toBe(today);
    expect(header.queryByRole('button', { name: /back to today/ })).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Previous day' }));
    await userEvent.click(header.getByRole('button', { name: 'Today' }));
    expect(app.nav.selected()).toBe(today);
  });

  it('opens the guide and the settings', async () => {
    const { app } = renderWithApp(() => <Shell />);
    await userEvent.click(screen.getByRole('button', { name: 'Guide to stamps and codes' }));
    expect(app.nav.guide()).toBe('all');
    await userEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(app.nav.settings()).toBe('home');
  });

  it('changes page with the tab bar', async () => {
    renderWithApp(() => <Shell />);
    const pages = screen.getByRole('navigation', { name: 'Pages' });
    const chart = screen.getByRole('button', { name: 'Chart' });
    expect(pages).toContainElement(chart);
    expect(within(pages).getByRole('button', { name: 'Today' })).toHaveAttribute(
      'aria-current',
      'page'
    );
    await userEvent.click(chart);
    expect(chart).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('heading', { level: 1, name: 'Chart' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Previous day' })).toBeNull();
  });
});
