import { fireEvent, screen, waitFor, within } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import type { Observation } from '../../../types/crms';
import { addDays, getTodayStr } from '../../../utils/dateUtils';
import { Shell } from '../../app/Shell';
import { takeLogDraft } from '../../state/logDraft';
import { storeObservations } from '../../test/data';
import { renderWithApp } from '../../test/render';

const today = getTodayStr();
const ago = (n: number) => addDays(today, -n);
const day = (n: number, fields: Partial<Observation>) => ({ id: `d${n}`, date: ago(n), ...fields });
const start = day(12, { bleeding: 'H', isCycleStart: true });
const dry = { stretch: '0', frequency: 'AD' } as const;

const open = (dates: string[], list: Partial<Observation>[] = [start, day(11, dry)]) => {
  storeObservations(list);
  const { app } = renderWithApp(() => <Shell />);
  app.nav.openCatchUp(dates);
  flush();
  return { app, sheet: within(screen.getByRole('dialog')) };
};
const click = (button: HTMLElement) => {
  fireEvent.click(button);
  flush();
};
type Sheet = ReturnType<typeof open>['sheet'];
const press = (sheet: Sheet, name: string | RegExp) => click(sheet.getByRole('button', { name }));
const codeOn = (app: ReturnType<typeof open>['app'], date: string) =>
  app.data.observations().find(o => o.date === date)?.codeString;

describe('CatchUpSheet', () => {
  it('warns when a typed code contradicts itself, and still saves', () => {
    const { app, sheet } = open([ago(1)]);
    const input = sheet.getByRole('textbox', { name: 'Or type the code' });
    fireEvent.input(input, { target: { value: '4lx1' } });
    flush();
    expect(
      sheet.getByText('4 means without lubrication, but L means lubricative. Did you mean 10SL?')
    ).toBeInTheDocument();
    press(sheet, 'Save');
    expect(codeOn(app, ago(1))).toBe('4LX1');
  });

  it('goes through the days, confirms the Peak Day and undoes all', async () => {
    const peak = day(4, { stretch: '10', modifiers: ['K'], frequency: 'X1' });
    const { app, sheet } = open([ago(3), ago(2), ago(1)], [start, day(11, dry), peak]);
    expect(sheet.getByText('Day 1 of 3')).toBeInTheDocument();
    expect(sheet.getByText('Cycle 1 · Day 10')).toBeInTheDocument();
    expect(sheet.getByRole('heading', { level: 3 })).toHaveFocus();
    expect(sheet.getByText('Pick a code, or leave the day empty')).toBeInTheDocument();
    expect(sheet.getByRole('button', { name: 'Save and next' })).toBeDisabled();

    press(sheet, /^0AD/);
    expect(sheet.getByText('0AD will show as: Count 1')).toBeInTheDocument();
    press(sheet, /^0AD/);
    expect(sheet.getByRole('button', { name: 'Save and next' })).toBeDisabled();
    for (const name of ['Save and next', 'Save and next', 'Save']) {
      press(sheet, /^0AD/);
      press(sheet, name);
    }
    const done = await waitFor(() => sheet.getByRole('heading', { name: 'All caught up' }));
    await waitFor(() => expect(done).toHaveFocus());
    expect(sheet.getByText('3 days logged')).toBeInTheDocument();
    expect(sheet.getByText(/^Peak Day .* is now confirmed$/)).toBeInTheDocument();
    expect(codeOn(app, ago(1))).toBe('0AD');

    press(sheet, 'Undo all');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(app.data.observations()).toHaveLength(3);
  });

  it('asks for the stretch when a typed code has only the appearance', () => {
    const { sheet } = open([ago(1)]);
    const input = sheet.getByRole('textbox', { name: 'Or type the code' });
    fireEvent.input(input, { target: { value: 'cx1' } });
    flush();
    expect(sheet.getByText(/^Add how it stretched or felt/)).toBeInTheDocument();
    expect(sheet.getByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.input(input, { target: { value: '6cx1' } });
    flush();
    expect(sheet.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it('leaves a day empty, and comes back to a day from the week', () => {
    const { app, sheet } = open([ago(3), ago(2)]);
    const weekday = (n: number) =>
      sheet
        .getAllByRole('button')
        .filter(b => b.classList.contains('catch-day'))
        .at(-1 - n) as HTMLElement;
    click(weekday(2));
    expect(sheet.getByText('Day 2 of 2')).toBeInTheDocument();
    press(sheet, 'Leave empty');
    expect(sheet.getByText('Day 1 of 2')).toBeInTheDocument();
    click(weekday(2));
    press(sheet, 'Leave empty');
    press(sheet, 'Leave empty');
    expect(sheet.getByRole('heading', { name: 'Done' })).toBeInTheDocument();
    expect(sheet.getByText('2 days left empty')).toBeInTheDocument();
    expect(sheet.queryByText(/is now confirmed/)).toBeNull();
    expect([...app.sightings.leftEmpty()].sort()).toEqual([ago(3), ago(2)]);
    press(sheet, 'Done');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('counts a day once when it changes from empty to logged', () => {
    const { sheet } = open([ago(3), ago(2)]);
    press(sheet, 'Leave empty');
    click(sheet.getAllByRole('button').find(b => /Not logged|empty/.test(b.textContent)) as never);
    press(sheet, /^0AD/);
    press(sheet, /^Save/);
    if (screen.queryByRole('button', { name: 'Leave empty' })) press(sheet, 'Leave empty');
    expect(sheet.getByText('1 day logged, 1 day left empty')).toBeInTheDocument();
  });

  it('opens the daily reminder from the last page', () => {
    const { app, sheet } = open([ago(1)]);
    press(sheet, 'Leave empty');
    press(sheet, /^Set a daily reminder/);
    expect(app.nav.catchUp()).toBeNull();
    expect(app.nav.settings()).toBe('reminders');
  });

  it('keeps the saved days when it closes early, with an undo', () => {
    const { app, sheet } = open([ago(3), ago(2)]);
    press(sheet, /^0AD/);
    press(sheet, 'Save and next');
    press(sheet, 'Close');
    expect(app.nav.toast()?.text).toBe('1 day logged');
    click(screen.getByRole('button', { name: 'Undo' }));
    expect(codeOn(app, ago(3))).toBeUndefined();
  });

  it('closes without a message when nothing is saved', () => {
    const { app, sheet } = open([ago(3)]);
    press(sheet, 'Close');
    expect(app.nav.toast()).toBeNull();
  });

  it('reads a typed code and describes the day with the chips', () => {
    const { app, sheet } = open([ago(3)], [day(4, { bleeding: 'H', isCycleStart: true })]);
    fireEvent.input(sheet.getByRole('textbox', { name: 'Or type the code' }), {
      target: { value: '8C zz' },
    });
    flush();
    expect(sheet.getByText(/ZZ/i)).toBeInTheDocument();
    press(sheet, 'Describe what you saw instead');
    press(sheet, /^10 2.5/);
    press(sheet, /^C Cloudy,/);
    press(sheet, /^K Clear,/);
    press(sheet, /^X2 /);
    press(sheet, /^VL /);
    press(sheet, 'Save');
    expect(codeOn(app, ago(3))).toBe('VL 10KX2');
  });

  it('asks if a bleeding starts a cycle before it saves', () => {
    const { app, sheet } = open([ago(3)], [start, day(11, dry), day(10, dry)]);
    press(sheet, /^H/);
    press(sheet, 'Save');
    expect(sheet.getByRole('alert')).toBeInTheDocument();
    expect(sheet.getByRole('group', { name: 'Is this your period?' })).toHaveFocus();
    press(sheet, /^Yes/);
    press(sheet, 'Save');
    expect(app.data.observations().find(o => o.date === ago(3))?.isCycleStart).toBe(true);
  });

  it('suggests the code of the sightings', () => {
    const { app, sheet } = open([ago(1)]);
    app.sightings.put(ago(1), { time: '08:00', stretch: '0', modifiers: [] }, null);
    app.sightings.put(ago(1), { time: '18:00', stretch: '10', modifiers: ['K'] }, null);
    flush();
    press(sheet, /^10KX1.*From your 2 sightings/);
    press(sheet, 'Save');
    expect(codeOn(app, ago(1))).toBe('10KX1');
    expect(app.sightings.kept(ago(1))).toBe('10KX1');
    press(sheet, 'Undo all');
    expect(app.sightings.kept(ago(1))).toBeUndefined();
  });

  it('keeps the day in work when the app locks', () => {
    let lock: () => void = () => undefined;
    storeObservations([start, day(11, dry)]);
    const { app } = renderWithApp(() => <Shell />);
    vi.spyOn(app.lock, 'onLock').mockImplementation(listener => {
      lock = listener;
      return () => undefined;
    });
    app.nav.openCatchUp([ago(1)]);
    flush();
    lock();
    expect(takeLogDraft()).toBeNull();
    press(within(screen.getByRole('dialog')), /^0AD/);
    lock();
    expect(takeLogDraft()).toMatchObject({ date: ago(1), codeString: '0AD' });
  });
});
