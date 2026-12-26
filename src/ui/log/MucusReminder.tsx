import { Show } from 'solid-js';
import { lacksMucusRecord } from '../../domain/stampCalculator';
import { haptic } from '../../utils/haptics';
import { useApp } from '../app/context';
import type { LogForm } from './logForm';

/** Reminds to record the mucus, or that there was none, on a light day. The day can be saved without. */
export function MucusReminder(props: { form: LogForm }) {
  const { i18n } = useApp();
  const t = () => i18n.dict().log.mucusReminder;
  return (
    <Show when={lacksMucusRecord(props.form.fields())}>
      <section class="card log-after" aria-labelledby="log-mucus-title">
        <strong id="log-mucus-title">{t().title}</strong>
        <span>{t().text}</span>
        <button
          type="button"
          class="button-secondary"
          onClick={() => {
            haptic('light');
            props.form.pick({ stretch: '0', frequency: 'AD' });
          }}
        >
          {t().none}
        </button>
      </section>
    </Show>
  );
}
