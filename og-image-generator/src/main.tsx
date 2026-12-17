/**
 * @module main
 * @description Client entrypoint that mounts the React 19 application into `#root`
 * under `StrictMode` and loads global Tailwind CSS v4 styles.
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// `#root` is statically guaranteed by `index.html`.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
