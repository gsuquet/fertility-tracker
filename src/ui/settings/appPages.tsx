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
      <section class="card about-app">
        <div class="about-name">
          <span class="about-logo" aria-hidden="true">
            <Icon name="sprout" size={34} stroke={1.8} />
          </span>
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
        </div>
        <UpdateCheck />
      </section>
      <section class="settings-group">
        <h2>{t().whatsNew}</h2>
        <ul class="card about-notes">
          <For each={t().releaseNotes}>
            {note => (
              <li>
                <Icon name="check" size={18} stroke={2.2} />
                <span>{note}</span>
              </li>
            )}
          </For>
        </ul>
      </section>
      <section class="settings-group">
        <h2>{t().goodToKnow}</h2>
        <div class="card settings-box">
          <p class="about-limits">
            <span class="settings-row-icon" aria-hidden="true">
              <Icon name="info" size={18} stroke={1.8} />
            </span>
            <span>{t().disclaimer}</span>
          </p>
          <a class="settings-row about-source" href="https://github.com/gsuquet/fertility-tracker">
            <span class="settings-row-icon" aria-hidden="true">
              <Icon name="code" size={18} stroke={1.8} />
            </span>
            <span class="settings-row-label">{t().source}</span>
            <Icon name="external" size={16} />
          </a>
        </div>
      </section>
    </>
  );
}
