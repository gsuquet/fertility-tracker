import { fireEvent, screen, within } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { addDays, getTodayStr } from '../../../utils/dateUtils';
import * as storage from '../../../utils/storage';
import { Shell } from '../../app/Shell';
import { renderWithApp } from '../../test/render';

const today = getTodayStr();
const yesterday = addDays(today, -1);

const open = (date = today, id: number | null = null, seen: string[] = []) => {
  const { app } = renderWithApp(() => <Shell />);
  for (const time of seen) {
    app.sightings.put(date, { time, stretch: '10', modifiers: ['K', 'L'] }, null);
  }
  flush();
  app.nav.openSighting(date, id);
  flush();
  return { app, sheet: within(screen.getByRole('dialog')) };
};
const click = (button: HTMLElement) => {
  fireEvent.click(button);
  flush();
};

describe('SightingSheet', () => {
  it('warns when the parts of a sighting contradict each other, and still adds it', () => {
    const { app, sheet } = open();
    click(sheet.getByRole('button', { name: /^0 Dry/ }));
    click(sheet.getByRole('button', { name: /^C Cloudy,/ }));
    expect(sheet.getAllByText('0 means dry, but C describes mucus. Check the code.')).toHaveLength(
      2
    );
    click(sheet.getByRole('button', { name: 'Add' }));
    expect(app.sightings.on(today)).toMatchObject([{ stretch: '0', modifiers: ['C'] }]);
  });

  it('adds a sighting now, once something is picked', () => {
    const { app, sheet } = open();
    const add = sheet.getByRole('button', { name: 'Add' });
    expect(add).toBeDisabled();
    expect(sheet.getByText('Pick what you saw this time')).toBeInTheDocument();
    for (const name of [/^L Lubricative/, /^K Clear/, /^C Cloudy,/, /^C Cloudy,/, /^10 2.5/]) {
      click(sheet.getByRole('button', { name }));
    }
    click(sheet.getByRole('button', { name: /^VL / }));
    expect(sheet.getByText('VL 10KL')).toBeInTheDocument();
    click(sheet.getByRole('button', { name: /^VL / }));
    click(add);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(app.sightings.on(today)).toMatchObject([{ stretch: '10', modifiers: ['K', 'L'] }]);
    expect(app.sightings.on(today)[0]?.time).toMatch(/^\d{2}:\d{2}$/);
    expect(app.data.observations()).toEqual([]);
  });

  it('asks for the stretch when only the appearance is picked', () => {
    const { sheet } = open();
    click(sheet.getByRole('button', { name: /^R Red/ }));
    expect(sheet.getByRole('alert')).toHaveTextContent(/^Add how it stretched or felt/);
    expect(sheet.getByRole('button', { name: 'Add' })).toBeDisabled();
    click(sheet.getByRole('button', { name: /^6 0.5/ }));
    expect(sheet.queryByRole('alert')).toBeNull();
    expect(sheet.getByRole('button', { name: 'Add' })).toBeEnabled();
  });

  it('turns a chip off, and closes without a change', () => {
    const { app, sheet } = open(yesterday);
    expect(sheet.getByLabelText('Seen at')).toHaveValue('12:00');
    click(sheet.getByRole('button', { name: /^0 Dry/ }));
    click(sheet.getByRole('button', { name: /^0 Dry/ }));
    expect(sheet.getByRole('button', { name: 'Add' })).toBeDisabled();
    click(sheet.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(app.sightings.dates()).toEqual([]);
  });

  it('closes with Escape', () => {
    open();
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
    flush();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('repeats the last sighting', () => {
    const { app, sheet } = open(today, null, ['06:30']);
    click(sheet.getByRole('button', { name: /^Same as 6:30/ }));
    click(sheet.getByRole('button', { name: 'Add' }));
    expect(app.sightings.on(today).map(s => s.stretch)).toEqual(['10', '10']);
  });

  it('changes a sighting, and an empty time keeps the last one', () => {
    const { app, sheet } = open(today, 1, ['06:30']);
    expect(sheet.getByRole('heading', { name: 'Change the sighting' })).toBeInTheDocument();
    expect(sheet.queryByRole('button', { name: /^Same as/ })).toBeNull();
    const time = sheet.getByLabelText('Seen at');
    fireEvent.input(time, { target: { value: '07:45' } });
    fireEvent.input(time, { target: { value: '' } });
    flush();
    click(sheet.getByRole('button', { name: 'Save' }));
    expect(app.sightings.on(today)).toMatchObject([{ id: 1, time: '07:45' }]);
  });

  it('removes a sighting with an undo', () => {
    const { app, sheet } = open(today, 1, ['06:30']);
    click(sheet.getByRole('button', { name: 'Remove this sighting' }));
    expect(app.sightings.on(today)).toEqual([]);
    click(screen.getByRole('button', { name: 'Undo' }));
    expect(app.sightings.on(today)).toHaveLength(1);
  });

  it('tells when the browser could not store the sighting', () => {
    const { app, sheet } = open();
    click(sheet.getByRole('button', { name: /^0 Dry/ }));
    vi.spyOn(storage, 'writeStorage').mockReturnValueOnce(false);
    click(sheet.getByRole('button', { name: 'Add' }));
    expect(app.nav.toast()?.text).toMatch(/could not store this sighting/);
  });
});
