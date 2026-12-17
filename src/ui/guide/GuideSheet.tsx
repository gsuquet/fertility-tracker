import { For, Show, createSignal } from 'solid-js';
import { BLEEDING_CODES, FREQUENCY_CODES, STRETCH_CODES, SYMPTOM_CODES } from '../../types/crms';
import { useApp } from '../app/context';
import { Dialog } from '../components/Dialog';
import { Stamp } from '../components/Stamp';
import type { StampKind } from '../components/stamp';
import type { GuideKey } from '../state/nav';
import './guide.css';

type StampKey = Exclude<GuideKey, 'all'>;
const KEYS: StampKey[] = ['R', 'G', 'W', 'P', 'L', 'Y', 'E'];
const KINDS: Record<StampKey, StampKind> = {
  R: 'RED',
  G: 'DARK_GREEN',
  W: 'WHITE_BABY',
  P: 'WHITE_BABY',
  L: 'LIGHT_GREEN_BABY_2',
  Y: 'YELLOW',
  E: 'empty',
};
const MODIFIERS = ['C', 'K', 'C/K', 'L', 'G', 'P', 'Y', 'B'] as const;
const GROUPS = [
  ['bleeding', BLEEDING_CODES],
  ['stretch', STRETCH_CODES],
  ['modifiers', MODIFIERS],
  ['frequency', FREQUENCY_CODES],
  ['symptoms', SYMPTOM_CODES],
] as const;

/** What each stamp means and how to read a code. Opens on one stamp, or on the whole guide. */
export function GuideSheet(props: { focus: GuideKey }) {
  const { i18n, nav } = useApp();
  const t = () => i18n.dict().guide;
  const log = () => i18n.dict().log;
  const [focus, setFocus] = createSignal<GuideKey>(() => props.focus);
  const focused = () => {
    const key = focus();
    return key === 'all' ? null : key;
  };

  return (
    <Dialog labelledBy="guide-title" onClose={() => nav.closeGuide()} class="sheet guide-sheet">
      <header class="sheet-head">
        <h2 id="guide-title">{t().title}</h2>
        <button type="button" class="button-primary" onClick={() => nav.closeGuide()}>
          {t().done}
        </button>
      </header>
      <div class="sheet-body">
        <Show when={focused()}>
          {key => (
            <section class="card guide-focus">
              <div class="guide-focus-head">
                <Stamp kind={KINDS[key()]} size={60} peak={key() === 'P'} decorative />
                <div>
                  <h3>{t().stamps[key()].title}</h3>
                  <span>{t().stamps[key()].short}</span>
                </div>
              </div>
              <p>{t().stamps[key()].text}</p>
              <p class="guide-rule">
                <strong>{t().rule}</strong> {t().stamps[key()].rule}
              </p>
              <Show when={t().stamps[key()].ex}>
                <p class="guide-ex">
                  {t().examples} <span class="mono">{t().stamps[key()].ex}</span>
                </p>
              </Show>
            </section>
          )}
        </Show>
        <section class="guide-list">
          <h3>{t().all}</h3>
          <For each={KEYS}>
            {key => (
              <button
                type="button"
                class="guide-item"
                aria-pressed={focus() === key ? 'true' : 'false'}
                aria-label={i18n.format(t().pick, {
                  title: t().stamps[key].title,
                  short: t().stamps[key].short,
                })}
                onClick={() => setFocus(key)}
              >
                <Stamp kind={KINDS[key]} size={30} peak={key === 'P'} decorative />
                <span>
                  <strong>{t().stamps[key].title}</strong>
                  <span>{t().stamps[key].short}</span>
                </span>
              </button>
            )}
          </For>
        </section>
        <section class="card guide-reading">
          <h3>{t().readingTitle}</h3>
          <p>{t().reading}</p>
          <p>
            <span class="mono">{t().readingExample}</span> {t().readingParts}
          </p>
        </section>
        <For each={GROUPS}>
          {([group, codes]) => (
            <section class="guide-group">
              <h3>{log().groups[group].title}</h3>
              <p>{log().groups[group].hint}</p>
              <dl class="card">
                <For each={codes as readonly string[]}>
                  {code => (
                    <div>
                      <dt class="mono">{code}</dt>
                      <dd>{(log().meanings[group] as Record<string, string>)[code]}</dd>
                    </div>
                  )}
                </For>
              </dl>
            </section>
          )}
        </For>
        <section class="guide-group">
          <h3>{t().marks.title}</h3>
          <p>{t().marks.hint}</p>
          <dl class="card">
            <div>
              <dt class="mono">I</dt>
              <dd>{log().meanings.I}</dd>
            </div>
            <div>
              <dt class="mono">P</dt>
              <dd>{log().meanings.P}</dd>
            </div>
          </dl>
        </section>
        <p class="guide-footer">{t().footer}</p>
      </div>
    </Dialog>
  );
}
