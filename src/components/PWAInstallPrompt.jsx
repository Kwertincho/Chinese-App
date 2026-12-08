import React, { useEffect, useRef, useState } from 'react';
import { Download, X, WifiOff, RefreshCw } from 'lucide-react';

// Module-level PWA install prompt store so beforeinstallprompt survives Title Screen -> App transitions
const pwaInstallStore = {
  deferredPrompt: null,
  isInstalled: false,
  isIOS: false,
  initialized: false,
  listeners: new Set()
};

function notifyPwaInstallListeners() {
  pwaInstallStore.listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // Ignore subscriber errors
    }
  });
}

function initPwaInstallStore() {
  if (pwaInstallStore.initialized || typeof window === 'undefined') return;
  pwaInstallStore.initialized = true;

  pwaInstallStore.isInstalled =
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
    window.navigator['standalone'] === true;

  const userAgent = window.navigator.userAgent.toLowerCase();
  pwaInstallStore.isIOS = /iphone|ipad|ipod/.test(userAgent);

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    pwaInstallStore.deferredPrompt = e;
    notifyPwaInstallListeners();
  });

  window.addEventListener('appinstalled', () => {
    pwaInstallStore.isInstalled = true;
    pwaInstallStore.deferredPrompt = null;
    notifyPwaInstallListeners();
  });
}

if (typeof window !== 'undefined') {
  initPwaInstallStore();
}

export function usePWAInstall() {
  initPwaInstallStore();

  const [, setVersion] = useState(0);

  useEffect(() => {
    const sync = () => setVersion((v) => v + 1);
    pwaInstallStore.listeners.add(sync);
    sync();
    return () => {
      pwaInstallStore.listeners.delete(sync);
    };
  }, []);

  const install = async () => {
    const promptEvent = pwaInstallStore.deferredPrompt;
    if (!promptEvent) return false;
    await promptEvent.prompt();
    const { outcome } = await promptEvent.userChoice;
    if (outcome === 'accepted') {
      pwaInstallStore.isInstalled = true;
      pwaInstallStore.deferredPrompt = null;
      notifyPwaInstallListeners();
      return true;
    }
    return false;
  };

  return {
    isInstallable: Boolean(pwaInstallStore.deferredPrompt),
    isInstalled: pwaInstallStore.isInstalled,
    isIOS: pwaInstallStore.isIOS,
    install
  };
}

export function PWAInstallButton({ compact = true }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        title="Install Mandarin HSK Studio App"
        className={`game-btn-3d rounded-xl bg-gradient-to-r from-rose-500 to-red-600 text-white font-black border border-rose-400/50 flex items-center gap-1 shadow-md ${
          compact ? 'px-2 py-1 text-[10px]' : 'px-3.5 py-2 text-xs'
        }`}
      >
        <Download className="w-3 h-3 shrink-0" />
        <span>Install</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`game-btn-3d rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-amber-300 font-black flex items-center gap-1 ${
            compact ? 'px-2 py-1 text-[10px]' : 'px-3.5 py-2 text-xs'
          }`}
        >
          <Download className="w-3 h-3 shrink-0" />
          <span>Install</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 backdrop-blur-sm p-4">
            <div className="w-full max-w-sm rounded-3xl bg-slate-900 border border-slate-700 p-5 space-y-3 shadow-2xl">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                <h3 className="text-sm font-black text-white">Install on iPhone / iPad</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1.5 rounded-xl bg-slate-800 text-slate-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                1. Tap the <strong>Share</strong> button in your Safari toolbar.<br />
                2. Scroll down and select <strong>Add to Home Screen</strong> to launch Mandarin HSK Studio fullscreen offline.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="game-btn-3d w-full py-2.5 rounded-xl bg-rose-600 text-white font-black text-xs"
              >
                Got It
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}

export function OfflineIndicator() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  if (isOnline) return null;

  return (
    <div className="fixed top-32 left-1/2 -translate-x-1/2 z-40 flex items-center gap-1.5 rounded-full bg-amber-500/95 border border-amber-200 px-3 py-1 text-[11px] font-black text-slate-950 shadow-lg">
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Offline Mode — Study data cached locally</span>
    </div>
  );
}

const UPDATE_CHECK_THROTTLE_MS = 30 * 60 * 1000;
let updateBannerDismissed = false;

export function PWAUpdateBanner() {
  const [waitingWorker, setWaitingWorker] = useState(null);
  const [dismissed, setDismissed] = useState(updateBannerDismissed);
  const hasReloadedRef = useRef(false);
  const lastUpdateCheckRef = useRef(0);
  const regRef = useRef(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

    let isMounted = true;
    let activeReg = null;
    let installingWorkerRef = null;
    let installingStateChangeHandler = null;

    const detachInstallingListener = () => {
      if (installingWorkerRef && installingStateChangeHandler) {
        installingWorkerRef.removeEventListener('statechange', installingStateChangeHandler);
      }
      installingWorkerRef = null;
      installingStateChangeHandler = null;
    };

    const attachInstallingListener = (worker) => {
      detachInstallingListener();
      if (!worker) return;
      installingWorkerRef = worker;
      installingStateChangeHandler = () => {
        if (!isMounted) return;
        if (worker.state === 'installed' && navigator.serviceWorker.controller) {
          setWaitingWorker(worker);
          setDismissed(updateBannerDismissed);
        }
      };
      worker.addEventListener('statechange', installingStateChangeHandler);
      if (worker.state === 'installed' && navigator.serviceWorker.controller) {
        setWaitingWorker(worker);
        setDismissed(updateBannerDismissed);
      }
    };

    const handleUpdateFound = () => {
      if (!activeReg || !isMounted) return;
      attachInstallingListener(activeReg.installing);
    };

    const handleControllerChange = () => {
      if (hasReloadedRef.current) return;
      hasReloadedRef.current = true;
      window.location.reload();
    };

    navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);

    navigator.serviceWorker
      .getRegistration()
      .then((reg) => {
        if (!reg || !isMounted) return;
        activeReg = reg;
        regRef.current = reg;
        lastUpdateCheckRef.current = Date.now();

        if (reg.waiting) {
          setWaitingWorker(reg.waiting);
          setDismissed(updateBannerDismissed);
        }
        if (reg.installing) {
          attachInstallingListener(reg.installing);
        }
        reg.addEventListener('updatefound', handleUpdateFound);
      })
      .catch(() => {
        // Ignore service worker lookup failures in restricted contexts
      });

    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      const reg = regRef.current;
      if (!reg) return;
      const now = Date.now();
      if (now - lastUpdateCheckRef.current < UPDATE_CHECK_THROTTLE_MS) return;
      lastUpdateCheckRef.current = now;
      reg.update().catch(() => {});
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      isMounted = false;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
      if (activeReg) {
        activeReg.removeEventListener('updatefound', handleUpdateFound);
      }
      detachInstallingListener();
    };
  }, []);

  if (!waitingWorker || dismissed) return null;

  const handleReload = () => {
    try {
      waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    } catch {
      if (!hasReloadedRef.current) {
        hasReloadedRef.current = true;
        window.location.reload();
      }
    }
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-40 w-[calc(100%-1.5rem)] max-w-sm rounded-[2px] bg-slate-950/95 border-2 border-amber-400 shadow-[0_4px_0_#020617] px-3 py-2.5 flex items-center justify-between gap-2.5"
    >
      <div className="flex items-center gap-2 min-w-0">
        <RefreshCw className="w-4 h-4 text-amber-400 shrink-0" />
        <span className="font-clarity text-xs font-extrabold text-amber-100 truncate">
          New version available
        </span>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={handleReload}
          className="game-btn-3d px-2.5 py-1 rounded-[2px] bg-emerald-500 hover:bg-emerald-400 border-2 border-emerald-200 text-slate-950 font-pixel-header text-[8px] uppercase tracking-wider"
        >
          Reload
        </button>
        <button
          type="button"
          onClick={() => {
            updateBannerDismissed = true;
            setDismissed(true);
          }}
          aria-label="Dismiss update notification"
          className="p-1 rounded-[2px] bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-300 hover:text-white"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
