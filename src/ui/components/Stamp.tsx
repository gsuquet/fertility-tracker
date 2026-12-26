import { Show } from 'solid-js';
import type { PeakMark } from '../../domain/cycleDays';
import { useApp } from '../app/context';
import { stampLook, stampName } from './stamp';
import type { StampKind } from './stamp';
import './stamp.css';

interface StampProps {
  kind: StampKind;
  size: number;
  /** The P mark, with an outline while the Peak Day is `open`. */
  peak?: PeakMark | undefined;
  intercourse?: boolean | undefined;
  /** Hidden from screen readers, when the text next to it says the same. */
  decorative?: boolean;
}

const BABY =
  'M12 3.7a3.7 3.7 0 1 1 0 7.4a3.7 3.7 0 0 1 0-7.4zM5.8 20.6c0-5.2 2.6-8.4 6.2-8.4s6.2 3.2 6.2 8.4z';
const DROP = 'M12 3.5c2.8 3.6 5.4 6.7 5.4 9.9a5.4 5.4 0 0 1-10.8 0c0-3.2 2.6-6.3 5.4-9.9z';

/** One stamp drawing for every size: same corner ratio and the same marks. */
export function Stamp(props: StampProps) {
  const { i18n } = useApp();
  const look = () => stampLook(props.kind);
  const badge = () => Math.max(13, Math.min(22, Math.floor(props.size * 0.42)));
  return (
    <span
      class={['stamp', `stamp-${look().key}`, { 'stamp-peak': !!props.peak }]}
      role="img"
      aria-hidden={props.decorative ? 'true' : undefined}
      aria-label={
        props.decorative
          ? undefined
          : stampName(i18n.dict(), props.kind, { peak: props.peak, intercourse: props.intercourse })
      }
      style={{
        width: `${props.size}px`,
        height: `${props.size}px`,
        'border-radius': `${Math.max(5, Math.round(props.size * 0.26))}px`,
        '--badge': `${badge()}px`,
        '--badge-font': `${Math.max(9, badge() - 4)}px`,
        '--count-font': `${Math.max(9, Math.floor(props.size * 0.4))}px`,
      }}
    >
      <Show when={look().drop}>
        <svg class="stamp-drop" viewBox="0 0 24 24" aria-hidden="true">
          <path d={DROP} />
        </svg>
      </Show>
      <Show when={look().baby}>
        <svg
          class={['stamp-baby', { 'stamp-baby-small': !!look().count }]}
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path d={BABY} />
        </svg>
      </Show>
      <Show when={look().count}>
        <span class="stamp-count" aria-hidden="true" data-t={String(look().count)} />
      </Show>
      <Show when={props.peak}>
        <span
          class={['stamp-badge stamp-badge-p', { 'stamp-badge-open': props.peak === 'open' }]}
          aria-hidden="true"
          data-t="P"
        />
      </Show>
      <Show when={props.intercourse}>
        <span class="stamp-badge stamp-badge-i" aria-hidden="true" data-t="I" />
      </Show>
    </span>
  );
}
