import type { JSX } from '@solidjs/web';
import { Icon } from './Icon';

/** A title between a button to go back and a button to go on. */
export function PrevNext(props: {
  class: string;
  previous: string;
  next: string;
  isFirst?: boolean;
  isLast: boolean;
  /** Goes one step back (-1) or on (1). */
  onMove: (by: -1 | 1) => void;
  children: JSX.Element;
}) {
  const button = (by: -1 | 1, label: () => string, disabled: () => boolean) => (
    <button
      type="button"
      class="icon-button"
      aria-label={label()}
      disabled={disabled()}
      onClick={() => props.onMove(by)}
    >
      <Icon name={by === -1 ? 'left' : 'right'} />
    </button>
  );
  return (
    <div class={props.class}>
      {button(
        -1,
        () => props.previous,
        () => props.isFirst === true
      )}
      {props.children}
      {button(
        1,
        () => props.next,
        () => props.isLast
      )}
    </div>
  );
}
