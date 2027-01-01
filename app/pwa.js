/*
 * Curio PWA helpers.
 *
 * This file is served as a static asset next to flutter_bootstrap.js. It only
 * adds install, update and connectivity notices. Flutter owns the application
 * and the generated service worker; this script never reloads on its own and
 * never changes application data.
 */
(() => {
  'use strict';

  const INSTALL_DISMISSED_KEY = 'curio.pwa.installDismissedAt';
  const PERSIST_REQUESTED_KEY = 'curio.pwa.persistRequested';
  const INSTALL_DISMISS_FOR_MS = 7 * 24 * 60 * 60 * 1000;
  const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000;

  let deferredInstallPrompt = null;
  let installNotice = null;
  let updateNotice = null;
  let offlineNotice = null;
  let hadServiceWorkerController = false;
  let lastUpdateCheck = 0;

  const isStandalone = () => {
    try {
      return window.matchMedia('(display-mode: standalone)').matches ||
        window.navigator.standalone === true;
    } catch (_) {
      return false;
    }
  };

  const readTimestamp = (key) => {
    try {
      const value = Number.parseInt(localStorage.getItem(key) || '0', 10);
      return Number.isFinite(value) ? value : 0;
    } catch (_) {
      return 0;
    }
  };

  const writeFlag = (key, value) => {
    try {
      localStorage.setItem(key, value);
    } catch (_) {
      // Private browsing or a full quota must not break the app.
    }
  };

  const makeButton = (label, onClick, { primary = false } = {}) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.style.cssText = [
      'appearance:none',
      'border:1px solid ' + (primary ? '#E0B25A' : 'rgba(255,255,255,.22)'),
      'background:' + (primary ? '#E0B25A' : 'rgba(255,255,255,.08)'),
      'color:' + (primary ? '#0F3029' : '#F2F5F0'),
      'font:600 13px/1.1 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif',
      'border-radius:10px',
      'min-height:40px',
      'padding:0 14px',
      'cursor:pointer',
      'white-space:nowrap',
    ].join(';');
    button.addEventListener('click', onClick);
    return button;
  };

  const makeContainer = () => {
    let container = document.getElementById('curio-pwa-notices');
    if (container) return container;
    container = document.createElement('div');
    container.id = 'curio-pwa-notices';
    container.setAttribute('aria-live', 'polite');
    container.setAttribute('aria-atomic', 'false');
    container.style.cssText = [
      'position:fixed',
      'z-index:2147483647',
      'left:auto',
      'right:max(12px, env(safe-area-inset-right))',
      'bottom:max(84px, calc(env(safe-area-inset-bottom) + 84px))',
      'display:flex',
      'flex-direction:column',
      'gap:8px',
      'align-items:flex-end',
      'max-width:min(400px, calc(100vw - 24px))',
      'font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif',
      'pointer-events:none',
    ].join(';');
    document.body.appendChild(container);
    return container;
  };

  const makeNotice = (id) => {
    const notice = document.createElement('div');
    notice.id = id;
    notice.setAttribute('role', 'status');
    notice.style.cssText = [
      'display:flex',
      'align-items:center',
      'gap:10px',
      'box-sizing:border-box',
      'width:100%',
      'min-height:52px',
      'padding:8px 8px 8px 14px',
      'border:1px solid rgba(224,178,90,.38)',
      'border-radius:14px',
      'background:rgba(15,48,41,.97)',
      'color:#F2F5F0',
      'box-shadow:0 10px 30px rgba(15,48,41,.28)',
      'pointer-events:auto',
      'font:13px/1.35 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif',
    ].join(';');
    return notice;
  };

  const remove = (element) => {
    if (element && element.parentNode) element.parentNode.removeChild(element);
  };

  const showInstall = () => {
    if (deferredInstallPrompt == null || isStandalone() || !document.body) return;
    if (installNotice) return;
    const dismissedAt = readTimestamp(INSTALL_DISMISSED_KEY);
    if (dismissedAt && Date.now() - dismissedAt < INSTALL_DISMISS_FOR_MS) return;

    installNotice = makeNotice('curio-pwa-install');
    const label = document.createElement('span');
    label.textContent = 'Install Curio for offline use.';
    label.style.cssText = 'flex:1;min-width:0;';
    const install = makeButton('Install', async () => {
      if (deferredInstallPrompt == null) return;
      const prompt = deferredInstallPrompt;
      deferredInstallPrompt = null;
      try {
        await prompt.prompt();
        await prompt.userChoice;
      } catch (_) {
        // A browser may reject a prompt that is no longer valid. Hide it.
      }
      remove(installNotice);
      installNotice = null;
    }, { primary: true });
    const dismiss = makeButton('Dismiss', () => {
      writeFlag(INSTALL_DISMISSED_KEY, String(Date.now()));
      remove(installNotice);
      installNotice = null;
    });
    dismiss.setAttribute('aria-label', 'Dismiss install suggestion');
    dismiss.style.cssText += ';background:transparent;border-color:transparent;padding:0 8px;color:#C9D6D0;';
    installNotice.append(label, install, dismiss);
    makeContainer().appendChild(installNotice);
  };

  const showUpdate = () => {
    if (updateNotice) return;
    updateNotice = makeNotice('curio-pwa-update');
    const label = document.createElement('span');
    label.textContent = 'A new Curio version is ready.';
    label.style.cssText = 'flex:1;min-width:0;';
    const reload = makeButton('Reload', () => window.location.reload(), { primary: true });
    const later = makeButton('Later', () => {
      remove(updateNotice);
      updateNotice = null;
    });
    later.style.cssText += ';background:transparent;border-color:transparent;padding:0 8px;color:#C9D6D0;';
    updateNotice.append(label, reload, later);
    makeContainer().appendChild(updateNotice);
  };

  const setOffline = (offline) => {
    if (!offline) {
      remove(offlineNotice);
      offlineNotice = null;
      return;
    }
    if (offlineNotice) return;
    offlineNotice = makeNotice('curio-pwa-offline');
    const label = document.createElement('span');
    label.textContent = 'Offline. Your edits stay on this device and sync later.';
    offlineNotice.append(label);
    makeContainer().appendChild(offlineNotice);
  };

  const checkForUpdate = async () => {
    if (!('serviceWorker' in navigator)) return;
    const now = Date.now();
    if (now - lastUpdateCheck < UPDATE_CHECK_INTERVAL_MS) return;
    lastUpdateCheck = now;
    try {
      const registration = await navigator.serviceWorker.getRegistration();
      if (registration) await registration.update();
    } catch (_) {
      // Update checks are best effort. The running app stays usable.
    }
  };

  const requestPersistentStorage = async () => {
    if (!navigator.storage || typeof navigator.storage.persist !== 'function') return;
    if (readTimestamp(PERSIST_REQUESTED_KEY)) return;
    writeFlag(PERSIST_REQUESTED_KEY, String(Date.now()));
    try {
      if (await navigator.storage.persisted()) return;
      await navigator.storage.persist();
    } catch (_) {
      // Persistence is a browser hint, not a requirement for Curio to run.
    }
  };

  if ('serviceWorker' in navigator) {
    hadServiceWorkerController = navigator.serviceWorker.controller != null;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      // A controller at load means a later change is an update. The first
      // controller on a fresh install is not an update and must not prompt.
      if (hadServiceWorkerController) showUpdate();
    });
    const register = () => {
      navigator.serviceWorker
        .register(new URL('curio-sw.js', document.baseURI), {
          scope: new URL('./', document.baseURI).pathname,
        })
        .catch(() => {
          // Offline caching is optional. A failed registration must not stop
          // the application from loading or saving local changes.
        });
    };
    if (document.readyState === 'complete') {
      register();
    } else {
      window.addEventListener('load', register, { once: true });
    }
  }

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    showInstall();
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    remove(installNotice);
    installNotice = null;
  });

  window.addEventListener('online', () => setOffline(false));
  window.addEventListener('offline', () => setOffline(true));
  window.addEventListener('focus', () => {
    setOffline(!navigator.onLine);
    checkForUpdate();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      setOffline(!navigator.onLine);
      checkForUpdate();
    }
  });

  const start = () => {
    setOffline(!navigator.onLine);
    showInstall();
    setTimeout(() => {
      requestPersistentStorage();
      checkForUpdate();
    }, 2500);
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
