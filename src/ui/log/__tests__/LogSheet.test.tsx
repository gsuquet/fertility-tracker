import { fireEvent, screen, within } from '@solidjs/testing-library';
import userEvent from '@testing-library/user-event';
import { flush } from 'solid-js';
import { addDays, getTodayStr } from '../../../utils/dateUtils';
import { Shell } from '../../app/Shell';
import { storeObservations } from '../../test/data';
import { renderWithApp } from '../../test/render';

const today = getTodayStr();
const yesterday = addDays(today, -1);

const openLog = (date = today) => {
  const result = renderWithApp(() => <Shell />);
  result.app.nav.openLog(date);
  flush();
  const sheet = within(screen.getByRole('dialog'));
  return { ...result, sheet };
};
const day = (app: ReturnType<typeof openLog>['app'], date = today) =>
  app.data.observations().find(o => o.date === date);

describe('LogSheet', () => {
  it('warns when the parts of a code contradict each other, and still saves', async () => {
    const { app, sheet } = openLog();
    const input = sheet.getByRole('textbox', { name: 'Type the code' });
    await userEvent.type(input, '0kx1');
    const warning = '0 means dry, but K describes mucus. Check the code.';
    expect(sheet.getAllByText(warning)).toHaveLength(2);
    expect(input).toHaveAccessibleDescription(expect.stringContaining(warning));
    await userEvent.click(sheet.getByRole('button', { name: /^K Clear/ }));
    expect(sheet.queryByText(warning)).toBeNull();
    await userEvent.click(sheet.getByRole('button', { name: /^K Clear/ }));
    await userEvent.click(sheet.getByRole('button', { name: 'Save' }));
    flush();
    expect(day(app)?.codeString).toBe('0KX1');
  });

  it('logs a day from the chips and shows how it will look', async () => {
    const { app, sheet } = openLog();
    expect(sheet.getByRole('heading', { name: /^Log / })).toBeInTheDocument();
    expect(sheet.getByText('No code yet')).toBeInTheDocument();
    expect(sheet.getByText('Choose what you observed below')).toBeInTheDocument();

    await userEvent.click(
      sheet.getByRole('button', { name: '10 2.5 cm+, stretches 2.5 cm or more' })
    );
    await userEvent.click(sheet.getByRole('button', { name: 'K Clear, clear' }));
    await userEvent.click(
      sheet.getByRole('button', { name: 'L Lubricative, lubricative (slippery)' })
    );
    await userEvent.click(sheet.getByRole('button', { name: 'AD All day, seen all day' }));
    await userEvent.click(sheet.getByRole('button', { name: 'X1 Once, seen once' }));
    await userEvent.click(sheet.getByRole('button', { name: 'RAP Right pain, right-side pain' }));
    await userEvent.click(sheet.getByRole('switch', { name: /^Intercourse/ }));
    expect(sheet.getByRole('textbox', { name: 'Type the code' })).toHaveValue('10KLX1 I RAP');
    expect(sheet.getByText('This day will show: Possible Peak')).toBeInTheDocument();
    expect(sheet.getByText('seen once')).toBeInTheDocument();
    expect(sheet.getByText('intercourse')).toBeInTheDocument();

    await userEvent.click(sheet.getByRole('button', { name: 'Save' }));
    flush();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(day(app)?.codeString).toBe('10KLX1 I RAP');
    expect(app.nav.toast()?.text).toMatch(/^Saved /);

    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    flush();
    expect(day(app)).toBeUndefined();
    expect(app.nav.toast()).toBeNull();
  });

  it('turns chips off and reads a typed code', async () => {
    const { sheet } = openLog();
    const input = sheet.getByRole('textbox', { name: 'Type the code' });
    await userEvent.type(input, '10 kl x1 ad');
    expect(sheet.getByText('Read as 10KLAD')).toBeInTheDocument();
    for (const name of [/^10 /, /^K /, /^AD /]) {
      expect(sheet.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true');
    }
    await userEvent.click(sheet.getByRole('button', { name: /^K / }));
    await userEvent.click(sheet.getByRole('button', { name: /^10 / }));
    await userEvent.click(sheet.getByRole('button', { name: /^AD / }));
    expect(input).toHaveValue('-L');
    await userEvent.click(sheet.getByRole('button', { name: /^L Lubricative/ }));
    expect(input).toHaveValue('');

    await userEvent.type(input, 'zz');
    expect(
      sheet.getByText('No code recognised yet. Try for example 10KLAD or 0AD.')
    ).toBeInTheDocument();
  });

  it('asks for the stretch before it saves an appearance alone', async () => {
    const { app, sheet } = openLog();
    await userEvent.type(sheet.getByRole('textbox', { name: 'Type the code' }), 'rx1');
    expect(sheet.getByText('Code not complete')).toHaveAttribute('data-phase', 'none');
    expect(sheet.getByRole('alert')).toHaveTextContent(/^Add how it stretched or felt/);
    await userEvent.click(sheet.getByRole('button', { name: 'Save' }));
    flush();
    expect(day(app)).toBeUndefined();
    expect(sheet.getByRole('group', { name: 'Mucus: stretch and feel' })).toHaveFocus();
    await userEvent.click(sheet.getByRole('button', { name: /^2 Damp/ }));
    expect(sheet.queryByRole('alert')).toBeNull();
    expect(sheet.getByText('This day will show: Unusual bleeding')).toBeInTheDocument();
    await userEvent.click(sheet.getByRole('button', { name: 'Save' }));
    flush();
    expect(day(app)?.codeString).toBe('2RX1');
  });

  it('reminds to record the mucus on a light day, and still saves without it', async () => {
    storeObservations([{ id: 'h', date: yesterday, bleeding: 'H', isCycleStart: true }]);
    const { app, sheet } = openLog();
    const input = sheet.getByRole('textbox', { name: 'Type the code' });
    await userEvent.type(input, 'h');
    expect(sheet.queryByText('Did you see mucus too?')).toBeNull();
    await userEvent.clear(input);
    await userEvent.type(input, 'vl');
    expect(sheet.getByText('Did you see mucus too?')).toBeInTheDocument();
    await userEvent.click(sheet.getByRole('button', { name: 'No mucus, add 0AD' }));
    expect(input).toHaveValue('VL 0AD');
    expect(sheet.queryByText('Did you see mucus too?')).toBeNull();
    await userEvent.clear(input);
    await userEvent.type(input, 'l');
    await userEvent.click(sheet.getByRole('button', { name: 'Save' }));
    flush();
    expect(day(app)?.codeString).toBe('L');
  });

  it('tells which part of a typed code it cannot read', async () => {
    const { sheet } = openLog();
    const input = sheet.getByRole('textbox', { name: 'Type the code' });
    await userEvent.type(input, 'vl0ad');
    expect(sheet.getByText('VL 0AD')).toBeInTheDocument();
    expect(sheet.queryByText(/^Not read/)).toBeNull();
    await userEvent.clear(input);
    await userEvent.type(input, '10klz x7');
    expect(sheet.getByText('Not read: Z, X7. Check the code before you save.')).toBeInTheDocument();
  });

  it('picks yesterday and the codes used most', async () => {
    storeObservations([
      { id: 'a', date: addDays(today, -4), stretch: '0', frequency: 'AD' },
      { id: 'b', date: addDays(today, -3), stretch: '0', frequency: 'AD' },
      { id: 'c', date: addDays(today, -2), stretch: '2', frequency: 'X1', intercourse: true },
      { id: 'd', date: yesterday, stretch: '2', frequency: 'X1' },
    ]);
    const { app, sheet } = openLog();
    const picks = sheet.getAllByRole('button', { name: /^Use / });
    expect(picks.map(p => p.getAttribute('aria-label'))).toEqual([
      'Use 2X1, yesterday',
      'Use 0AD, 2 times',
    ]);
    await userEvent.click(picks[1] as HTMLElement);
    await userEvent.click(sheet.getByRole('button', { name: 'Save' }));
    flush();
    expect(day(app)?.codeString).toBe('0AD');
  });

  it('offers five picks at most, from the days with a code', () => {
    const codes = ['0', '2', '4', '6', '8', '10'] as const;
    storeObservations([
      ...codes.map((stretch, i) => ({ id: `s${i}`, date: addDays(today, -20 + i), stretch })),
      { id: 'n', date: addDays(today, -5), notes: 'only notes' },
    ]);
    const { sheet } = openLog();
    expect(sheet.getAllByRole('button', { name: /^Use / })).toHaveLength(5);
  });

  it('asks if a bleeding starts a new cycle before it saves', async () => {
    storeObservations([{ id: 'a', date: addDays(today, -10), stretch: '0' }]);
    const { app, sheet } = openLog();
    await userEvent.click(sheet.getByRole('button', { name: /^H Heavy/ }));
    await userEvent.click(sheet.getByRole('button', { name: /^H Heavy/ }));
    expect(sheet.queryByRole('group', { name: /period/ })).toBeNull();
    await userEvent.click(sheet.getByRole('button', { name: /^H Heavy/ }));
    const question = sheet.getByRole('group', { name: 'Is this your period?' });
    await userEvent.click(sheet.getByRole('button', { name: 'Save' }));
    expect(within(question).getByRole('alert')).toHaveTextContent('Answer this to save');
    expect(question).toHaveFocus();
    expect(day(app)).toBeUndefined();

    await userEvent.click(within(question).getByRole('button', { name: /^No, or I am not sure/ }));
    expect(within(question).queryByRole('alert')).toBeNull();
    await userEvent.click(within(question).getByRole('button', { name: /^Yes, my period/ }));
    await userEvent.keyboard('{Control>}s{/Control}');
    flush();
    expect(day(app)?.isCycleStart).toBe(true);
    expect(app.data.cycles()).toHaveLength(2);
  });

  it('counts three days after a bleeding that is not the period', async () => {
    storeObservations([
      { id: 'a', date: addDays(today, -4), stretch: '0' },
      { id: 'b', date: yesterday, stretch: '0' },
    ]);
    const { app, sheet } = openLog(addDays(today, -2));
    await userEvent.click(sheet.getByRole('button', { name: /^VL / }));
    expect(sheet.queryByRole('region', { name: 'The days after' })).toBeNull();
    await userEvent.click(sheet.getByRole('button', { name: /^No, or I am not sure/ }));
    expect(sheet.getByText('This day will show: Unusual bleeding')).toBeInTheDocument();
    const after = within(sheet.getByRole('region', { name: 'The days after' }));
    expect(after.getAllByRole('img').map(stamp => stamp.getAttribute('aria-label'))).toEqual([
      'Red stamp, bleeding',
      'Light green stamp with baby, count of three, day 1',
      'Light green stamp with baby, count of three, day 2',
      'Light green stamp with baby, count of three, day 3',
    ]);
    expect(after.getByText('Today')).toBeInTheDocument();
    await userEvent.click(sheet.getByRole('button', { name: 'Save' }));
    flush();
    expect(day(app, addDays(today, -2))?.isCycleStart).toBe(false);
    expect(app.data.cycles()).toHaveLength(1);
    expect(day(app, yesterday)?.stamp).toBe('LIGHT_GREEN_BABY_1');
  });

  it('asks each day of an unusual bleeding if the period started', async () => {
    storeObservations([
      { id: 'a', date: addDays(today, -2), stretch: '0' },
      { id: 'b', date: yesterday, bleeding: 'VL', isCycleStart: false },
    ]);
    const { app, sheet } = openLog();
    await userEvent.click(sheet.getByRole('button', { name: /^M / }));
    const question = within(sheet.getByRole('group', { name: 'Has your period started?' }));
    await userEvent.click(question.getByRole('button', { name: /^Yes, it started/ }));
    await userEvent.click(sheet.getByRole('button', { name: 'Save' }));
    flush();
    expect(app.data.cycles()).toHaveLength(2);
  });

  it('marks an unusual day inside a period, and takes the mark off', async () => {
    storeObservations([{ id: 'a', date: yesterday, bleeding: 'H' }]);
    const { app, sheet } = openLog();
    await userEvent.click(sheet.getByRole('button', { name: /^H Heavy/ }));
    const mark = sheet.getByRole('switch', { name: /^Unusual for me/ });
    await userEvent.click(mark);
    expect(mark).toHaveAttribute('aria-checked', 'true');
    expect(sheet.getByRole('region', { name: 'The days after' })).toBeInTheDocument();
    await userEvent.click(mark);
    expect(mark).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(sheet.getByRole('button', { name: 'Save' }));
    flush();
    expect(day(app)?.isCycleStart).toBeUndefined();
  });

  it('marks the Peak Day and keeps notes', async () => {
    storeObservations([{ id: 'a', date: yesterday, stretch: '10', modifiers: ['K'] }]);
    const { app, sheet } = openLog(yesterday);
    expect(sheet.getByRole('heading', { name: /^Edit / })).toBeInTheDocument();
    expect(sheet.getByText(/^Cycle 1 · Day 1$/)).toBeInTheDocument();
    await userEvent.click(sheet.getByRole('switch', { name: /^Mark as Peak Day/ }));
    expect(sheet.getByText('you marked Peak Day')).toBeInTheDocument();
    expect(sheet.getByText('This day will show: Peak Day')).toBeInTheDocument();
    await userEvent.type(sheet.getByRole('textbox', { name: 'Notes' }), 'Clear');
    await userEvent.click(sheet.getByRole('button', { name: /^What does this stamp mean/ }));
    expect(app.nav.guide()).toBe('P');
    await userEvent.click(sheet.getByRole('button', { name: 'Save' }));
    flush();
    expect(day(app, yesterday)).toMatchObject({ isManualPeak: true, notes: 'Clear', id: 'a' });
    expect(app.nav.selected()).toBe(yesterday);
  });

  it('shows the count of three in the preview', async () => {
    storeObservations([
      { id: 'a', date: addDays(today, -2), stretch: '10', modifiers: ['K'] },
      { id: 'b', date: yesterday, stretch: '0' },
    ]);
    const { sheet } = openLog();
    await userEvent.click(sheet.getByRole('button', { name: /^0 Dry/ }));
    expect(sheet.getByText('This day will show: Count 2')).toBeInTheDocument();
  });

  it('closes at once with no change, and asks before it drops a change', async () => {
    const { app, sheet } = openLog();
    await userEvent.click(sheet.getByRole('button', { name: 'Cancel' }));
    expect(app.nav.logDate()).toBeNull();

    app.nav.openLog(today);
    flush();
    const again = within(screen.getByRole('dialog'));
    await userEvent.click(again.getByRole('button', { name: /^0 Dry/ }));
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
    flush();
    const confirm = screen.getByRole('alertdialog', { name: 'Discard your changes?' });
    await userEvent.keyboard('{Control>}s{/Control}');
    expect(day(app)).toBeUndefined();
    await userEvent.click(within(confirm).getByRole('button', { name: 'Keep editing' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await userEvent.click(again.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(app.nav.logDate()).toBeNull();
    expect(day(app)).toBeUndefined();
  });

  it('deletes a day after a question, with Undo', async () => {
    storeObservations([{ id: 'a', date: today, stretch: '0' }]);
    const { app, sheet } = openLog();
    await userEvent.click(sheet.getByRole('button', { name: 'Delete this observation' }));
    const confirm = within(screen.getByRole('alertdialog', { name: 'Delete this observation?' }));
    await userEvent.click(confirm.getByRole('button', { name: 'Cancel' }));
    expect(day(app)).toBeDefined();
    await userEvent.click(sheet.getByRole('button', { name: 'Delete this observation' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    flush();
    expect(day(app)).toBeUndefined();
    expect(app.nav.toast()?.text).toMatch(/^Deleted /);
    app.nav.toast()?.undo?.();
    flush();
    expect(day(app)).toBeDefined();
  });

  it('undoes only the saved day when a sync brought a day from another device', async () => {
    const { app, sheet } = openLog();
    await userEvent.type(sheet.getByRole('textbox', { name: 'Type the code' }), '10kx1');
    await userEvent.click(sheet.getByRole('button', { name: 'Save' }));
    flush();
    expect(day(app)).toBeDefined();
    app.data.applySyncedObservations([
      { date: yesterday, stretch: '0' },
      ...app.data.observations(),
    ]);
    flush();
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    flush();
    expect(app.data.observations().map(o => o.date)).toEqual([yesterday]);
  });

  it('closes when the backdrop is tapped', async () => {
    const { app } = openLog();
    await userEvent.click(screen.getByRole('dialog'));
    expect(app.nav.logDate()).toBeNull();
  });
});
