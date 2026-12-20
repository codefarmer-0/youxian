import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles/theme.css';
import { App } from './App';
import { isNativeCapacitorApp } from './services/serverConfig';

if ('serviceWorker' in navigator && import.meta.env.PROD && !isNativeCapacitorApp()) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').then((registration) => {
      let reloadAfterActivation = false;
      let announcedWaiting: ServiceWorker | null = null;
      const announce = (worker: ServiceWorker | null) => {
        if (!worker || announcedWaiting === worker) return;
        announcedWaiting = worker;
        window.dispatchEvent(new CustomEvent('youxian:sw-update-available', {
          detail: {
            trigger: () => {
              reloadAfterActivation = true;
              worker.postMessage({ type: 'SKIP_WAITING' });
            },
          },
        }));
      };
      if (registration.waiting) announce(registration.waiting);
      registration.addEventListener('updatefound', () => {
        const installing = registration.installing;
        if (!installing) return;
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed' && navigator.serviceWorker.controller) announce(installing);
        });
      });
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!reloadAfterActivation) return;
        reloadAfterActivation = false;
        window.location.reload();
      });
    }).catch(() => {});
  });
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
