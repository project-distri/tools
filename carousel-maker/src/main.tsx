/**
 * @module main
 *
 * Role in app pipeline:
 *   Browser entry point for the Carousel Studio Vite + React application.
 *   Mounts the root `<App />` component into the host HTML document's `#root` container
 *   and imports the global Tailwind v4 / design-token stylesheet.
 *
 * Inputs / Outputs:
 *   - Reads `document.getElementById('root')` from `index.html`.
 *   - Side effect: renders the React 18/19 tree and activates global CSS variables in `index.css`.
 *
 * Critical Invariants & Gotchas:
 *   - Uses non-null assertion `!` on `#root`, assuming `index.html` always declares `<div id="root">`.
 *   - Wrapped in `<StrictMode>`, which intentionally double-invokes effects and state initializers
 *     in development mode; all `App.tsx` hydration/persistence effects must remain idempotent and
 *     handle async cancellation cleanly.
 */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
// Load Tailwind v4 layers and semantic light/dark CSS custom properties before mounting.
import './index.css';

// Mount the studio tree into the static root element; StrictMode catches unsafe effect lifecycles in dev.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
