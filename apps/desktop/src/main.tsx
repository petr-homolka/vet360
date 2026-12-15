import React from 'react';
import ReactDOM from 'react-dom/client';
import 'leaflet/dist/leaflet.css';
import '@vet360/ui/tokens.css';
import { registerVet360ServiceWorker } from '@vet360/offline-sync';
import { App } from './App.js';

if ((import.meta as any).env?.PROD) {
  void registerVet360ServiceWorker();
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
