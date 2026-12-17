import { fireEvent, screen, within } from '@solidjs/testing-library';
import userEvent from '@testing-library/user-event';
import { flush } from 'solid-js';
import { Shell } from '../../app/Shell';
import { renderWithApp } from '../../test/render';

describe('GuideSheet', () => {
  it('opens on one stamp and moves to another', async () => {
    const { app } = renderWithApp(() => <Shell />);
    app.nav.openGuide('P');
    flush();
    const guide = within(screen.getByRole('dialog', { name: 'Stamps and codes' }));
    expect(guide.getByRole('heading', { name: 'Peak Day (P)' })).toBeInTheDocument();
    expect(guide.getByText('10KLAD (the last such day)')).toBeInTheDocument();

    await userEvent.click(
      guide.getByRole('button', { name: 'Dashed outline: No observation, or no code' })
    );
    expect(guide.getByRole('heading', { name: 'Dashed outline' })).toBeInTheDocument();
    expect(guide.queryByText('Example codes:')).toBeNull();
    expect(guide.getByText('stretches 2.5 cm or more')).toBeInTheDocument();

    await userEvent.click(guide.getByRole('button', { name: 'Done' }));
    expect(app.nav.guide()).toBeNull();
  });

  it('shows the whole guide with no stamp first', () => {
    const { app } = renderWithApp(() => <Shell />);
    app.nav.openGuide('all');
    flush();
    const guide = within(screen.getByRole('dialog'));
    expect(guide.queryByRole('heading', { level: 3, name: 'Red stamp' })).toBeNull();
    expect(guide.getAllByRole('button', { pressed: false })).toHaveLength(7);
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
    flush();
    expect(app.nav.guide()).toBeNull();
  });
});
