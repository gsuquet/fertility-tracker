import './styles/tokens.css';
import './components/buttons.css';
import { render } from '@solidjs/web';
import { registerServiceWorker } from '../pwa/registerServiceWorker';
import { leaveSignInPath } from '../utils/signIn';
import { openLockedStorage } from '../utils/storage';
import { App } from './app/App';
import { LockScreen } from './lock/LockScreen';
import { readLockRecord } from './state/appLock';

leaveSignInPath();
const root = document.getElementById('root') as HTMLElement;
const record = readLockRecord();

// The build drops this branch and the gallery with it
if (import.meta.env.DEV && window.location.hash === '#gallery') {
  void import('./gallery/Gallery').then(({ Gallery }) =>
    render(() => <App view={() => <Gallery />} />, root)
  );
} else if (record) {
  // The app reads the storage only after the unlock
  const dispose = render(
    () => (
      <LockScreen
        record={record}
        onUnlock={async key => {
          // Another tab turned the lock off or changed it: this key must not encrypt the chart
          if ((await openLockedStorage(key, record)) === 'stale') {
            window.location.reload();
            return;
          }
          dispose();
          render(() => <App />, root);
        }}
      />
    ),
    root
  );
} else {
  render(() => <App />, root);
}

void registerServiceWorker();
