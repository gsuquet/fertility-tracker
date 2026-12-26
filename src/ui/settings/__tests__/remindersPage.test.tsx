import { fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { saveFile } from '../../../utils/exportUtils';
import { Shell } from '../../app/Shell';
import { renderWithApp } from '../../test/render';

vi.mock('../../../utils/exportUtils', async original => ({
  ...(await original<object>()),
  saveFile: vi.fn(async () => 'downloaded'),
}));

const open = () => {
  const view = renderWithApp(() => <Shell />);
  view.app.nav.openSettings('reminders');
  flush();
  return view;
};
const type = (label: string, value: string) => {
  fireEvent.input(screen.getByLabelText(label), { target: { value } });
  flush();
};
const create = () =>
  fireEvent.click(screen.getByRole('button', { name: 'Create the calendar event' }));

describe('the daily reminder', () => {
  it('saves a calendar file, and offers to make it again', async () => {
    open();
    type('Every day at', '20:15');
    type('Every day at', '');
    create();
    await waitFor(() => expect(screen.getByText('One more step')).toBeInTheDocument());
    const [blob, name] = vi.mocked(saveFile).mock.lastCall as [Blob, string];
    expect([name, blob.type]).toEqual(['reminder.ics', 'text/calendar']);
    const text = await blob.text();
    expect(text).toContain('SUMMARY:Evening note');
    expect(text).toMatch(/DTSTART:\d{8}T201500/);
    fireEvent.click(screen.getByRole('button', { name: 'Create it again' }));
    flush();
    expect(screen.queryByText('One more step')).toBeNull();
  });

  it('stays on the form when the share sheet closes, and tells when it fails', async () => {
    open();
    vi.mocked(saveFile).mockResolvedValueOnce('cancelled');
    create();
    await Promise.resolve();
    flush();
    expect(screen.queryByText('One more step')).toBeNull();
    vi.mocked(saveFile).mockResolvedValueOnce('failed');
    create();
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('could not be saved'));
  });

  it('warns about a title that tells something about health', () => {
    open();
    type('Title', 'Cycle chart');
    expect(screen.getByText(/^This title says something about your health/)).toBeInTheDocument();
    type('Title', '');
    expect(screen.queryByText(/^This title says something about your health/)).toBeNull();
    expect(screen.getByText('Evening note')).toBeInTheDocument();
  });

  it('opens Google Calendar only when the person chooses it', async () => {
    open();
    fireEvent.click(screen.getByRole('radio', { name: /^Google Calendar/ }));
    flush();
    const link = screen.getByRole('link', { name: 'Open Google Calendar' });
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(link).toHaveAttribute('href', expect.stringContaining('text=Evening+note'));
    link.addEventListener('click', event => event.preventDefault());
    fireEvent.click(link);
    flush();
    expect(screen.getByText(/^Tap Save in Google Calendar/)).toBeInTheDocument();
  });
});
