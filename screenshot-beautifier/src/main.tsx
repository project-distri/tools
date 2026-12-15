/**
 * Application Entry Point for DistriDash Screenshot Beautifier
 *
 * Mounts the root `<App />` component inside React `StrictMode` on `#root`
 * and imports the Tailwind + CSS token/component stylesheet entry (`./index.css`).
 */
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
