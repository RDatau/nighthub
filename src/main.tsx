import {StrictMode, lazy, Suspense} from 'react';
import {createRoot} from 'react-dom/client';
import { Buffer } from 'buffer';

// Ensure window.fetch has both a getter and setter to prevent "Cannot set property fetch of #<Window> which has only a getter"
if (typeof window !== 'undefined' && typeof window.fetch === 'function') {
  try {
    let _fetch = window.fetch;
    const desc = Object.getOwnPropertyDescriptor(window, 'fetch');
    if (!desc || desc.set === undefined) {
      Object.defineProperty(window, 'fetch', {
        get() {
          return _fetch;
        },
        set(val) {
          _fetch = val;
        },
        configurable: true,
        enumerable: true,
      });
    }
  } catch (_) {}
}

window.Buffer = window.Buffer || Buffer;
import './index.css';

const App = lazy(() => import('./App.tsx'));
const SearchEngineMenu = lazy(() => import('./components/SearchEngineMenu.tsx').then(m => ({ default: m.SearchEngineMenu })));
const SearchSuggestionsDropdown = lazy(() => import('./components/SearchSuggestionsDropdown.tsx').then(m => ({ default: m.SearchSuggestionsDropdown })));
const PasswordsMenu = lazy(() => import('./components/PasswordsMenu.tsx').then(m => ({ default: m.PasswordsMenu })));
const PasswordPromptMenu = lazy(() => import('./components/PasswordPromptMenu.tsx').then(m => ({ default: m.PasswordPromptMenu })));
const FindInPage = lazy(() => import('./components/FindInPage.tsx').then(m => ({ default: m.FindInPage })));
const WebContextMenu = lazy(() => import('./components/WebContextMenu.tsx').then(m => ({ default: m.WebContextMenu })));

const params = new URLSearchParams(window.location.search);
const view = params.get('view');

let rootElement = <App />;
if (view === 'search-menu') {
  rootElement = <SearchEngineMenu />;
} else if (view === 'search-suggestions') {
  rootElement = <SearchSuggestionsDropdown />;
} else if (view === 'passwords-menu') {
  rootElement = <PasswordsMenu />;
} else if (view === 'password-prompt') {
  rootElement = <PasswordPromptMenu />;
} else if (view === 'find-in-page') {
  rootElement = <FindInPage />;
} else if (view === 'web-context-menu') {
  rootElement = <WebContextMenu />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense fallback={null}>
      {rootElement}
    </Suspense>
  </StrictMode>,
);
