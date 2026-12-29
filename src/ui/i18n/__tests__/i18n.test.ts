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

  it('writes the forms of a date in the chosen language', () => {
    localStorage.setItem(STORAGE_LANGUAGE_KEY, 'en');
    const i18n = createRoot(() => createI18n());
    const forms = () =>
      [i18n.short, i18n.shortDay, i18n.longDay, i18n.longDate].map(f => f('2026-09-30'));
    expect(forms()).toEqual([
      'Sep 30',
      'Wed, Sep 30',
      'Wednesday, September 30',
      'September 30, 2026',
    ]);
    i18n.setLanguage('fr');
    flush();
    expect(forms()).toEqual([
      '30 sept.',
      'mer. 30 sept.',
      'mercredi 30 septembre',
      '30 septembre 2026',
    ]);
  });

  it('does not fail for an impossible stored date', () => {
    const i18n = createRoot(() => createI18n());
    expect(i18n.short('2026-13-45')).toBe('Invalid Date');
  });
});
