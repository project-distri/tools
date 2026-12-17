/**
 * @module main
 *
 * Client entrypoint mounting `<App />` inside React `StrictMode` and loading the
 * Tailwind + Crisp Zinc token & studio component stylesheet bundle (`index.css`).
 */
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { App } from "./App";

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <App />
    </StrictMode>
  );
}
