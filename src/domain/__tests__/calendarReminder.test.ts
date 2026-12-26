import { googleCalendarUrl, reminderFile, tellsHealth } from '../calendarReminder';

const reminder = { time: '23:58', title: 'Evening note', start: '2026-12-31' };

describe('reminderFile', () => {
  const file = (title = reminder.title) =>
    reminderFile({ ...reminder, title }, new Date('2026-12-26T10:11:12.345Z'), 'some-id');

  it('repeats each day at a local time, with an alert', () => {
    const lines = file().split('\r\n');
    expect(lines).toEqual(
      expect.arrayContaining([
        'UID:some-id',
        'DTSTAMP:20261226T101112Z',
        'DTSTART:20261231T235800',
        'DTEND:20270101T000300',
        'RRULE:FREQ=DAILY',
        'SUMMARY:Evening note',
        'TRIGGER:PT0M',
      ])
    );
    expect(lines.at(-1)).toBe('');
    expect(file()).not.toMatch(/fertil|crms|http/i);
  });

  it('escapes the title and keeps it on one line', () => {
    expect(file('a, b; c\\d\ne')).toContain('SUMMARY:a\\, b\\; c\\\\d e\r\n');
  });

  it('folds a line after 75 bytes, never inside a letter', () => {
    const title = 'é'.repeat(60);
    const text = file(title);
    for (const line of text.split('\r\n')) {
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    }
    expect(text.replaceAll('\r\n ', '')).toContain(`SUMMARY:${title}`);
  });
});

it('fills in Google Calendar with the time and the title only', () => {
  const url = new URL(googleCalendarUrl(reminder));
  expect(url.origin + url.pathname).toBe('https://calendar.google.com/calendar/render');
  expect(Object.fromEntries(url.searchParams)).toEqual({
    action: 'TEMPLATE',
    text: 'Evening note',
    dates: '20261231T235800/20270101T000300',
    recur: 'RRULE:FREQ=DAILY',
  });
});

it.each([
  ['Evening note', false],
  ['Note du soir', false],
  ['Cycle chart', true],
  ['Glaire du soir', true],
  ['Peak day?', true],
  ['Speak to Sam', false],
])('tells if "%s" says something about health', (title, expected) => {
  expect(tellsHealth(title)).toBe(expected);
});
