import './styles/tokens.css';
import './components/buttons.css';
import { render } from '@solidjs/web';
import { App } from './app/App';

render(() => <App />, document.getElementById('root') as HTMLElement);
