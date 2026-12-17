/**
 * @module vite-plugins/swPrecache
 *
 * Type declarations for the build-time Service Worker precache manifest Vite plugin.
 */
import type { Plugin } from "vite";

/** Vite plugin injecting hashed shell assets into `dist/sw.js` on build completion. */
export function injectSwPrecacheManifest(): Plugin;
