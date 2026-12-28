import type { JSX } from '@solidjs/web';
import { AppContext, createApp } from './context';
import { Shell } from './Shell';

/** The app services around the pages, or around another view such as the gallery. */
export function App(props: { view?: () => JSX.Element }) {
  return <AppContext value={createApp()}>{props.view ? props.view() : <Shell />}</AppContext>;
}
