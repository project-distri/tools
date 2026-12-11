/**
 * @module main
 * Application entry point for DistriDash Studio (Screenshot Beautifier).
 *
 * Role in app pipeline:
 * - Boots React 19 concurrent root rendering into `#root` inside `index.html`.
 * - Imports `index.css` so Tailwind v4 utility layers and semantic light/dark CSS
 *   custom properties are registered before `<App />` mounts and applies theme attributes.
 *
 * Critical Invariants & Gotchas:
 * - `<StrictMode>` intentionally double-invokes effects and cleanup callbacks in development.
 *   Any stateful side effects in child components (e.g., `useStudioStore.temporal` pause/resume,
 *   IndexedDB hydration, `ResizeObserver`, `requestAnimationFrame` loops, and global `window`
 *   event listeners) MUST return idempotent cleanup functions so StrictMode remounts do not leak
 *   paused undo history or duplicate listeners.
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import './index.css';

// Non-null assertion relies on `<div id="root"></div>` defined in the host `index.html` shell.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
