/**
 * @file main.tsx
 * @module main
 * React 19 entry point mounting `<App />` inside `#root` with global Tailwind CSS styles.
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
