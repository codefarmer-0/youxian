import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles/theme.css';
import { App } from './App';
import { isNativeCapacitorApp } from './services/serverConfig';

if ('serviceWorker' in navigator && import.meta.env.PROD && !isNativeCapacitorApp()) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
