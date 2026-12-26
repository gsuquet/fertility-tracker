/** The daily reminder: a repeating event that the person puts in their own calendar. */
export interface Reminder {
  /** HH:MM, in the time of the device. */
  time: string;
  title: string;
  /** The first day, YYYY-MM-DD. */
  start: string;
}

const MINUTES = 5;

/**
 * Words that tell a reader of the lock screen what the app is for, in English and in French.
 */
const HEALTH_WORDS =
  /cycle|period|fertil|\bpeak\b|\bpic\b|sommet|mucus|glaire|ovulat|pregnan|grossesse|enceinte|crms|creighton|\bchart|bleed|saign|r[eè]gles|\bbaby|b[eé]b[eé]|\bsex/i;

export const tellsHealth = (title: string): boolean => HEALTH_WORDS.test(title);

const stamp = (date: Date) => date.toISOString().replace(/[-:]|\.\d+/g, '');

/** The start and the end without a time zone: the event stays at this hour when the person travels. */
const localTimes = ({ start, time }: Reminder): [string, string] => {
  const from = new Date(`${start}T${time}:00Z`);
  const to = new Date(from.getTime() + MINUTES * 60_000);
  return [stamp(from).slice(0, -1), stamp(to).slice(0, -1)];
};

const escapeText = (text: string) =>
  text.replace(/[\\;,]/g, char => `\\${char}`).replace(/\s+/g, ' ');

/** RFC 5545: a line has at most 75 bytes. The next part starts with a space. */
const fold = (line: string): string => {
  const encoder = new TextEncoder();
  let out = '';
  let bytes = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (bytes + size > 75) {
      out += '\r\n ';
      bytes = 1;
    }
    out += char;
    bytes += size;
  }
  return out;
};

/** The calendar file of the reminder. Nothing in it names the app. */
export function reminderFile(reminder: Reminder, now: Date, uid: string): string {
  const [from, to] = localTimes(reminder);
  const title = escapeText(reminder.title);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Daily reminder//EN',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${from}`,
    `DTEND:${to}`,
    'RRULE:FREQ=DAILY',
    `SUMMARY:${title}`,
    'TRANSP:TRANSPARENT',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${title}`,
    'TRIGGER:PT0M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map(line => `${fold(line)}\r\n`).join('');
}

/** The page of Google Calendar with the event filled in. Google gets the time and the title only. */
export function googleCalendarUrl(reminder: Reminder): string {
  const query = new URLSearchParams({
    action: 'TEMPLATE',
    text: reminder.title,
    dates: localTimes(reminder).join('/'),
    recur: 'RRULE:FREQ=DAILY',
  });
  return `https://calendar.google.com/calendar/render?${query}`;
}
