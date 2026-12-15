/**
 * @module main
 * Browser entrypoint mounting the Static QR & Photo QR Studio React application.
 * Imports Tailwind CSS tokens and wraps `<App />` in React `<StrictMode>`.
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
