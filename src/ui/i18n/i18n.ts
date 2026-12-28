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

export type I18n = ReturnType<typeof createI18n>;

/** The language of the pages, saved with the key and the values of 1.x. */
export function createI18n() {
  const [language, setLanguage] = createSignal<Language>(initialLanguage());
  const dict = createMemo(() => dictionaries[language()]);
  const locale = () => dict().locale;
  createEffect(language, value => {
    document.documentElement.lang = value;
  });
  const day = (iso: string, options: Intl.DateTimeFormatOptions) =>
    new Date(`${iso}T12:00:00`).toLocaleDateString(locale(), options);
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
    /** A date in the words of the language, from `YYYY-MM-DD`. */
    date: day,
  };
}
