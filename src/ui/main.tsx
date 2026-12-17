import './styles/tokens.css';
import './components/buttons.css';
import { render } from '@solidjs/web';
import { registerServiceWorker } from '../pwa/registerServiceWorker';
import { App } from './app/App';

const root = document.getElementById('root') as HTMLElement;

// The build drops this branch and the gallery with it
if (import.meta.env.DEV && window.location.hash === '#gallery') {
  void import('./gallery/Gallery').then(({ Gallery }) =>
    render(() => <App view={() => <Gallery />} />, root)
  );
} else {
  render(() => <App />, root);
}

void registerServiceWorker();
