import { createRoot, flush } from 'solid-js';
import { STORAGE_LANGUAGE_KEY } from '../../../utils/storageKeys';
import { createI18n } from '../i18n';

describe('createI18n', () => {
  afterEach(() => vi.restoreAllMocks());

  it('starts in the language of the device', () => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('fr-CA');
    expect(createRoot(() => createI18n()).language()).toBe('fr');
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('de-DE');
    expect(createRoot(() => createI18n()).language()).toBe('en');
  });

  it('keeps the language saved by 1.x, and saves a new one', () => {
    localStorage.setItem(STORAGE_LANGUAGE_KEY, 'fr');
    const i18n = createRoot(() => createI18n());
    expect(i18n.dict().app.settings).toBe('Réglages');
    i18n.setLanguage('en');
    flush();
    expect(i18n.dict().app.settings).toBe('Settings');
    expect(localStorage.getItem(STORAGE_LANGUAGE_KEY)).toBe('en');
  });

  it('writes plurals, values and dates', () => {
    const i18n = createRoot(() => createI18n());
    const entry = { one: '{n} day {x}', other: '{n} days {x}' };
    expect(i18n.plural(entry, 1, { x: 'left' })).toBe('1 day left');
    expect(i18n.plural(entry, 1200)).toBe('1,200 days {x}');
    expect(i18n.format('Hi {name}', { name: 'you' })).toBe('Hi you');
    expect(i18n.date('2026-03-04', { day: 'numeric', month: 'long' })).toBe('March 4');
  });
});
