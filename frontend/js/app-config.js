// Shared App Runtime Configuration (Web, PWA, & Native Capacitor APK)
(function () {
  const DEFAULT_CLOUD_ORIGIN = 'https://vednidan-healthcare.onrender.com';
  const STORAGE_KEY = 'vednidan_app_server_url';
  const BACKEND_PORT = 5000;

  function normalizeOrigin(raw) {
    const val = String(raw || '').trim().replace(/\/+$/, '');
    if (!val) return '';
    if (!/^https?:\/\//i.test(val)) return 'https://' + val;
    return val;
  }

  function isCapacitorNative() {
    try {
      if (window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function') {
        return !!window.Capacitor.isNativePlatform();
      }
      const p = window.location.protocol;
      return p === 'capacitor:' || p === 'ionic:' || p === 'file:';
    } catch (e) {
      return false;
    }
  }

  function isStandaloneAppMode() {
    try {
      return (
        isCapacitorNative() ||
        window.matchMedia('(display-mode: standalone)').matches ||
        window.navigator.standalone === true
      );
    } catch (e) {
      return false;
    }
  }

  // Allow override via ?server=... query parameter for easy APK testing
  try {
    const params = new URLSearchParams(window.location.search);
    const paramServer = params.get('server');
    if (paramServer) {
      localStorage.setItem(STORAGE_KEY, normalizeOrigin(paramServer));
    }
  } catch (e) {}

  let savedOrigin = '';
  try {
    savedOrigin = normalizeOrigin(localStorage.getItem(STORAGE_KEY) || '');
  } catch (e) {}

  const currentPort = window.location.port;
  const currentProtocol = window.location.protocol;
  const isDevLiveServer = currentProtocol.startsWith('http') && (currentPort === '5500' || currentPort === '5501');

  let apiOrigin = '';
  let apiBase = '/api';

  if (isCapacitorNative()) {
    apiOrigin = savedOrigin || DEFAULT_CLOUD_ORIGIN;
    apiBase = apiOrigin + '/api';
  } else if (isDevLiveServer) {
    apiOrigin = `http://localhost:${BACKEND_PORT}`;
    apiBase = `${apiOrigin}/api`;
  } else if (savedOrigin && savedOrigin !== window.location.origin) {
    // Only use savedOrigin override if user explicitly tested a remote server
    apiOrigin = savedOrigin;
    apiBase = `${apiOrigin}/api`;
  } else {
    apiOrigin = window.location.origin;
    apiBase = '/api';
  }

  window.API_BASE = apiBase;
  window.VEDNIDAN_API_ORIGIN = apiOrigin;

  window.VedNidanRuntime = {
    DEFAULT_CLOUD_ORIGIN,
    isNative: isCapacitorNative,
    isStandalone: isStandaloneAppMode,
    getApiBase: () => window.API_BASE,
    getServerUrl: () => savedOrigin || DEFAULT_CLOUD_ORIGIN,
    setServerUrl(url) {
      const clean = normalizeOrigin(url);
      if (!clean) {
        localStorage.removeItem(STORAGE_KEY);
      } else {
        localStorage.setItem(STORAGE_KEY, clean);
      }
      return clean || DEFAULT_CLOUD_ORIGIN;
    },
    clearServerUrl() {
      localStorage.removeItem(STORAGE_KEY);
    },
    resolveAssetUrl(relPath) {
      const p = String(relPath || '').trim();
      if (!p) return p;
      if (/^https?:\/\//i.test(p) || p.startsWith('data:') || p.startsWith('blob:')) return p;
      if (p.startsWith('/uploads/') && isCapacitorNative()) {
        return (savedOrigin || DEFAULT_CLOUD_ORIGIN) + p;
      }
      return p;
    }
  };

  if (isStandaloneAppMode()) {
    document.documentElement.classList.add('vednidan-app-mode');
  }

  // Register Service Worker on web/HTTPS/localhost origins for PWA installability
  if (!isCapacitorNative() && 'serviceWorker' in navigator && (currentProtocol === 'https:' || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch((err) => {
        console.warn('[VedNidan PWA] Service worker registration skipped:', err && err.message ? err.message : err);
      });
    });
  }
})();
