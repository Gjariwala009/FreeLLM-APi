// Built to build/preload.cjs (CommonJS — the reliable preload format).
// Runs in the renderer before any page script: seeds the dashboard session
// token into localStorage so AuthGate's very first /api/auth/status call is
// authenticated. Both token seeding and IPC bridge exposure are strictly gated
// on the exact local dashboard origin (`http://127.0.0.1:<port>`), and the
// token arrives via synchronous IPC rather than process.argv so it never leaks
// into OS process command-line listings.
import { contextBridge, ipcRenderer } from 'electron';

const TOKEN_KEY = 'freellmapi_dashboard_token';
const portArg = process.argv.find((a) => a.startsWith('--freeapi-port='));
const expectedPort = portArg ? portArg.slice('--freeapi-port='.length) : '';
const expectedOrigin = expectedPort ? `http://127.0.0.1:${expectedPort}` : '';

function isTrustedOrigin(): boolean {
  try {
    return Boolean(expectedOrigin) && window.location.origin === expectedOrigin;
  } catch {
    return false;
  }
}

if (isTrustedOrigin()) {
  try {
    const token = ipcRenderer.sendSync('freeapi:bootstrap-session');
    if (typeof token === 'string' && token) {
      window.localStorage.setItem(TOKEN_KEY, token);
    }
  } catch {
    // localStorage or IPC unavailable — AuthGate will request via __FREEAPI_SESSION__.
  }

  // Lets the client adapt its chrome (drag region, traffic-light padding,
  // no Sign out) when running inside the desktop shell.
  contextBridge.exposeInMainWorld('__FREEAPI_DESKTOP__', true);
  contextBridge.exposeInMainWorld('__FREEAPI_PLATFORM__', process.platform);

  // Fresh session recovery for the hidden machine account.
  contextBridge.exposeInMainWorld('__FREEAPI_SESSION__', () => ipcRenderer.invoke('freeapi:session-token'));

  if (process.platform === 'darwin' || process.platform === 'win32') {
    contextBridge.exposeInMainWorld('__FREEAPI_AGENT_SETUP__', {
      details: (id: string) => ipcRenderer.invoke('freeapi:agent-details', id),
      connect: (id: string) => ipcRenderer.invoke('freeapi:agent-connect', id),
      launch: (id: string) => ipcRenderer.invoke('freeapi:agent-launch', id),
    });
    contextBridge.exposeInMainWorld('__FREEAPI_LOGIN_ITEM__', {
      get: () => ipcRenderer.invoke('freeapi:get-login-item'),
      set: (open: boolean) => ipcRenderer.invoke('freeapi:set-login-item', open),
    });
  }

  const versionArg = process.argv.find((a) => a.startsWith('--freeapi-version='));
  contextBridge.exposeInMainWorld(
    '__FREEAPI_VERSION__',
    versionArg ? versionArg.slice('--freeapi-version='.length) : null,
  );

  contextBridge.exposeInMainWorld('__FREEAPI_UPDATER__', {
    state: () => ipcRenderer.invoke('freeapi:update-state'),
    check: () => ipcRenderer.invoke('freeapi:update-check'),
    download: () => ipcRenderer.invoke('freeapi:update-download'),
    install: () => ipcRenderer.invoke('freeapi:update-install'),
    subscribe: (listener: (state: unknown) => void) => {
      const handler = (_event: unknown, state: unknown) => listener(state);
      ipcRenderer.on('freeapi:update-state', handler);
      return () => { ipcRenderer.removeListener('freeapi:update-state', handler); };
    },
  });

  function applyDesktopClass() {
    document.documentElement?.classList.add('desktop');
    if (process.platform === 'darwin') {
      document.documentElement?.classList.add('desktop-mac');
    }
  }
  try {
    applyDesktopClass();
  } catch {
    // Document not ready — DOMContentLoaded below covers it.
  }

  function reportTheme() {
    ipcRenderer.send('freeapi:theme-changed', {
      resolved: document.documentElement.classList.contains('dark') ? 'dark' : 'light',
      choice: document.documentElement.dataset.themeChoice,
    });
  }

  function reportLocale() {
    const lang = document.documentElement.lang;
    if (lang) ipcRenderer.send('freeapi:locale-changed', lang);
  }
  window.addEventListener('DOMContentLoaded', () => {
    applyDesktopClass();
    reportTheme();
    reportLocale();
    new MutationObserver(() => {
      reportTheme();
      reportLocale();
    }).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'lang', 'data-theme-choice'],
    });
  });
}
