import { Show, createSignal, onSettled } from 'solid-js';
import { takeInviteFragment } from '../../utils/inviteUrl';
import { Welcome } from '../app/Welcome';
import { useApp } from '../app/context';
import { Confirm } from '../components/Dialog';
import { JoinDialog } from './flows';

/** The join of an invitation link opened in the app, then the welcome, and the question before a sync deletes days. */
export function AppSyncDialogs() {
  const { i18n, sync } = useApp();
  const s = () => i18n.dict().sync;
  const [fragment, setFragment] = createSignal(takeInviteFragment());
  onSettled(() => {
    // A link opened in a tab of the app changes only the fragment
    const onHashChange = () => {
      const next = takeInviteFragment();
      if (next) setFragment(next);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  });
  return (
    <>
      <Show when={fragment()} fallback={<Welcome />}>
        {link => <JoinDialog fragment={link()} onClose={() => setFragment(null)} />}
      </Show>
      <Show when={sync.question()}>
        {question => (
          <Confirm
            title={s().group}
            body={i18n.plural(s().confirmDeletions, question().count)}
            ok={s().confirmDeletionsOk}
            cancel={i18n.dict().app.cancel}
            danger
            onOk={() => question().answer(true)}
            onCancel={() => question().answer(false)}
          />
        )}
      </Show>
    </>
  );
}
