import { For } from 'solid-js';
import { getAppVersion, getBuildDate } from '../../domain/appVersion';
import { UpdateCheck } from './devicePages';
import { useApp } from '../app/context';
import { Icon } from '../components/Icon';
import type { Language } from '../i18n/i18n';
import type { ThemeChoice } from '../state/theme';
import { Choices } from './rows';

export function LanguagePage() {
  const { i18n } = useApp();
  const t = () => i18n.dict().settings;
  return (
    <>
      <Choices<Language>
        name="language"
        label={t().pages.language}
        options={[
          { value: 'en', label: t().languages.en },
          { value: 'fr', label: t().languages.fr },
        ]}
        value={i18n.language()}
        onChange={value => i18n.setLanguage(value)}
      />
      <p class="settings-note">{t().languageNote}</p>
    </>
  );
}

export function ThemePage() {
  const { i18n, theme } = useApp();
  const t = () => i18n.dict().settings;
  return (
    <>
      <Choices<ThemeChoice>
        name="theme"
        label={t().pages.theme}
        options={[
          { value: 'system', label: t().themes.system },
          { value: 'light', label: t().themes.light },
          { value: 'dark', label: t().themes.dark },
        ]}
        value={theme.choice()}
        onChange={value => theme.choose(value)}
      />
      <p class="settings-note">{t().themeNote}</p>
    </>
  );
}

export function AboutPage() {
  const { i18n } = useApp();
  const t = () => i18n.dict().settings;
  return (
    <>
      <section class="card settings-about">
        <span class="brand" aria-hidden="true">
          <Icon name="sprout" size={18} stroke={2} />
        </span>
        <span>
          <strong>{i18n.dict().app.name}</strong>
          <span>
            {i18n.format(t().version, {
              version: getAppVersion(),
              date: i18n.date(getBuildDate().slice(0, 10), {
                day: 'numeric',
                month: 'short',
                year: 'numeric',
              }),
            })}
          </span>
        </span>
      </section>
      <UpdateCheck />
      <h2 class="settings-heading">{t().whatsNew}</h2>
      <ul class="card settings-notes-list">
        <For each={t().releaseNotes}>{note => <li>{note}</li>}</For>
      </ul>
      <p class="card settings-disclaimer">{t().disclaimer}</p>
      <a class="settings-link" href="https://github.com/gsuquet/fertility-tracker">
        {t().source}
      </a>
    </>
  );
}
