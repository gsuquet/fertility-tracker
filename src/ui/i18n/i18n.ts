import { createEffect, createMemo, createSignal } from 'solid-js';
import { formatMessage } from '../../i18n/format';
import { readStorage, writeStorage } from '../../utils/storage';
import { STORAGE_LANGUAGE_KEY } from '../../utils/storageKeys';
import { en } from './en';
import { fr } from './fr';

export type Language = 'en' | 'fr';
type Strings<T> = { [K in keyof T]: T[K] extends string ? string : Strings<T[K]> };
export type Dictionary = Strings<typeof en>;
export interface Plural {
  one: string;
  other: string;
}

const dictionaries: Record<Language, Dictionary> = { en, fr };

const initialLanguage = (): Language => {
  const saved = readStorage(STORAGE_LANGUAGE_KEY);
  if (saved === 'en' || saved === 'fr') return saved;
  return navigator.language.toLowerCase().startsWith('fr') ? 'fr' : 'en';
};

const dateFormats = new Map<string, Intl.DateTimeFormat>();

/**
 * One formatter for each language and form: it is slow to make, and a chart writes hundreds of
 * dates. In UTC, because the browser can change its time zone while the page is open.
 */
const dateFormat = (locale: string, options: Intl.DateTimeFormatOptions) => {
  const key = `${locale} ${JSON.stringify(options)}`;
  const format =
    dateFormats.get(key) ?? new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' });
  dateFormats.set(key, format);
  return format;
};

export type I18n = ReturnType<typeof createI18n>;

/** The language of the pages, saved with the key and the values of 1.x. */
export function createI18n() {
  const [language, setLanguage] = createSignal<Language>(initialLanguage());
  const dict = createMemo(() => dictionaries[language()]);
  const locale = () => dict().locale;
  createEffect(language, value => {
    document.documentElement.lang = value;
  });
  const day = (iso: string, options: Intl.DateTimeFormatOptions) => {
    const noon = new Date(`${iso}T12:00:00Z`);
    // An impossible stored date: format() throws for it
    return Number.isNaN(noon.getTime()) ? String(noon) : dateFormat(locale(), options).format(noon);
  };
  return {
    language,
    dict,
    locale,
    setLanguage(next: Language) {
      writeStorage(STORAGE_LANGUAGE_KEY, next);
      setLanguage(next);
    },
    /** A text with its `{name}` values. */
    format: formatMessage,
    /** The singular or the plural of a text with `{n}`, by the rules of the language. */
    plural(entry: Plural, n: number, values: Record<string, string | number> = {}) {
      const form = new Intl.PluralRules(locale()).select(n) === 'one' ? entry.one : entry.other;
      return formatMessage(form, { n: new Intl.NumberFormat(locale()).format(n), ...values });
    },
    /** A time in the words of the language, from `HH:MM`. */
    time: (time: string) =>
      new Date(`2000-01-01T${time}:00`).toLocaleTimeString(locale(), {
        hour: 'numeric',
        minute: '2-digit',
      }),
    /** The items as one text: "a, b and c". */
    list: (items: string[]) => new Intl.ListFormat(locale()).format(items),
    /** A number with one decimal, such as `9.0`. */
    decimal(n: number) {
      return new Intl.NumberFormat(locale(), {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }).format(n);
    },
    /** A day and its month, for example "Sep 30". */
    short: (iso: string) => day(iso, { day: 'numeric', month: 'short' }),
    /** For example "Wed, Sep 30". */
    shortDay: (iso: string) => day(iso, { weekday: 'short', day: 'numeric', month: 'short' }),
    /** For example "Wednesday, September 30". */
    longDay: (iso: string) => day(iso, { weekday: 'long', day: 'numeric', month: 'long' }),
    /** For example "September 30, 2026". */
    longDate: (iso: string) => day(iso, { day: 'numeric', month: 'long', year: 'numeric' }),
    /** A date in the words of the language, from `YYYY-MM-DD`. */
    date: day,
  };
}
