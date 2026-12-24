import { fireEvent, screen } from '@solidjs/testing-library';
import userEvent from '@testing-library/user-event';
import { flush } from 'solid-js';
import { decryptBackup } from '../../../domain/encryptedBackup';
import { serializeObservations } from '../../../domain/storageFormat';
import type { Observation } from '../../../types/crms';
import { addDays, getTodayStr } from '../../../utils/dateUtils';
import { Shell } from '../../app/Shell';
import { storeObservations } from '../../test/data';
import { renderWithApp } from '../../test/render';

vi.mock('../../../domain/encryptedBackup', async original => ({
  ...(await original<object>()),
  parseEncryptedBackup: (text: string) => (text === 'LOCKED' ? { locked: true } : null),
  decryptBackup: vi.fn(),
}));

const today = getTodayStr();
const at = (n: number) => addDays(today, n);
const day = (date: string, extra: Partial<Observation> = {}) =>
  ({
    id: `f_${date}`,
    date,
    bleeding: 'H',
    modifiers: [],
    symptoms: [],
    cycleDay: 1,
    ...extra,
  }) as unknown as Observation;
const fileText = serializeObservations([day(at(-3)), day(at(-2)), day(at(-1))]);

const openRestore = () => {
  // Without the sync code, the device counts as a device that does not sync
  const view = renderWithApp(
    () => <Shell />,
    {},
    () => Promise.reject(new Error('offline'))
  );
  view.app.nav.openSettings('restore');
  flush();
  return view;
};
const pick = async (text: string, label = 'Choose a file') => {
  const input = screen.getByLabelText(label);
  fireEvent.change(input, { target: { files: [new File([text], 'b.ftbackup')] } });
  await new Promise(resolve => setTimeout(resolve, 20));
  flush();
};

describe('RestorePage', () => {
  beforeEach(() => {
    vi.mocked(decryptBackup).mockReset();
  });

  it('says when a file is not a backup, and does nothing without a file', async () => {
    openRestore();
    fireEvent.change(screen.getByLabelText('Choose a file'), { target: { files: [] } });
    flush();
    expect(screen.getByRole('alert')).toHaveTextContent('');
    await pick('not a backup');
    expect(screen.getByRole('alert')).toHaveTextContent('This file is not a backup of this app.');
  });

  it('replaces an empty chart with the file, with undo', async () => {
    const { app } = openRestore();
    await pick(fileText);
    expect(screen.getByText(/^3 observations, from /)).toBeInTheDocument();
    expect(screen.queryByRole('radio')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Restore' }));
    flush();
    expect(app.data.observations()).toHaveLength(3);
    expect(app.nav.settings()).toBeNull();
    expect(app.nav.tab()).toBe('today');
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    flush();
    expect(app.data.observations()).toHaveLength(0);
  });

  it('adds the file to the chart, or replaces the chart', async () => {
    storeObservations([day(at(-1), { id: 'mine1' }), day(at(-10), { id: 'mine2' })]);
    const { app } = openRestore();
    await pick(fileText);
    expect(screen.getByRole('radio', { name: /Add to my chart/ })).toBeChecked();
    expect(screen.getByText('New days: 2. Days replaced by the file: 1.')).toBeInTheDocument();
    expect(
      screen.getByText('Your chart (2 observations) is replaced by the file.')
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Restore' }));
    flush();
    expect(app.data.observations()).toHaveLength(4);

    app.nav.openSettings('restore');
    flush();
    await pick(fileText);
    await userEvent.click(screen.getByRole('radio', { name: /Replace my chart/ }));
    flush();
    await userEvent.click(screen.getByRole('button', { name: 'Restore' }));
    await vi.waitFor(() => {
      flush();
      expect(app.data.observations()).toHaveLength(3);
    });
  });

  it('tells about an empty file and the records it could not read', async () => {
    openRestore();
    await pick('[]');
    expect(screen.getByText('This file has no observations.')).toBeInTheDocument();
    await pick(JSON.stringify([day(at(-1)), { date: 'nope' }]), 'Choose another file');
    expect(screen.getByText(/1 record of the file could not be read/)).toBeInTheDocument();
  });

  it('opens a file with its password', async () => {
    let answer!: (text: string | null) => void;
    vi.mocked(decryptBackup).mockImplementation(() => new Promise(r => (answer = r)));
    openRestore();
    await pick('LOCKED');
    expect(screen.getByText('This file is protected with a password.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Password'), 'not this one');
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    flush();
    expect(screen.getByRole('button', { name: 'Opening…' })).toBeDisabled();
    expect(decryptBackup).toHaveBeenCalledWith({ locked: true }, 'not this one');
    answer(null);
    await vi.waitFor(() => {
      flush();
      expect(screen.getByRole('alert')).toHaveTextContent('Wrong password.');
    });
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    answer(fileText);
    await vi.waitFor(() => {
      flush();
      expect(screen.getByText(/^3 observations/)).toBeInTheDocument();
    });
  });
});
