/**
 * @module tests/pwaUtils
 * Unit tests covering Progressive Web App standalone detection, browser install hints,
 * byte formatting, and Service Worker asset cache classification.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import {
  classifyCacheAsset,
  detectInstallHint,
  formatBytes,
  isStandalonePwa,
} from "../pwa/pwaUtils";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TOOL_ROOT = path.resolve(__dirname, "../..");

describe("PWA cache classification and asset invariants", () => {
  const ORIGIN = "https://distridash.com";

  it("routes heavy AI/WASM assets to cache-first model storage", () => {
    expect(classifyCacheAsset("https://distridash.com/tools/screen-recorder-studio/assets/demuxer.wasm", ORIGIN)).toBe("model-cache-first");
    expect(classifyCacheAsset("https://distridash.com/tools/screen-recorder-studio/models/selfie_segmentation.onnx", ORIGIN)).toBe("model-cache-first");
    expect(classifyCacheAsset("https://huggingface.co/kyutai/pocket-tts/resolve/main/model.safetensors", ORIGIN)).toBe("model-cache-first");
    expect(classifyCacheAsset("https://distridash.com/models/moonshine/encoder.bin?v=1", ORIGIN)).toBe("model-cache-first");
  });

  it("bypasses Vite dev HMR paths and non-HTTP URLs", () => {
    expect(classifyCacheAsset("https://distridash.com/@vite/client", ORIGIN)).toBe("bypass");
    expect(classifyCacheAsset("https://distridash.com/@react-refresh", ORIGIN)).toBe("bypass");
    expect(classifyCacheAsset("https://distridash.com/src/main.tsx", ORIGIN)).toBe("bypass");
    expect(classifyCacheAsset("https://distridash.com/node_modules/.vite/deps/react.js", ORIGIN)).toBe("bypass");
    expect(classifyCacheAsset("chrome-extension://abcdef/popup.html", ORIGIN)).toBe("bypass");
  });

  it("separates same-origin navigations, bundled shell assets, and cross-origin traffic", () => {
    expect(classifyCacheAsset("https://distridash.com/tools/screen-recorder-studio/", ORIGIN, true)).toBe("shell-navigate");
    expect(classifyCacheAsset("https://distridash.com/tools/screen-recorder-studio/assets/index.js", ORIGIN, false)).toBe("shell-swr");
    expect(classifyCacheAsset("https://example.com/analytics.js", ORIGIN, false)).toBe("external-passthrough");
  });

  it("detects standalone PWA mode across Chromium WCO and iOS navigator.standalone", () => {
    expect(isStandalonePwa(undefined)).toBe(false);

    const standaloneWin = {
      matchMedia: vi.fn((q: string) => ({ matches: q.includes("standalone") })),
      navigator: {},
    } as unknown as Window;
    expect(isStandalonePwa(standaloneWin)).toBe(true);

    const wcoWin = {
      matchMedia: vi.fn((q: string) => ({ matches: q.includes("window-controls-overlay") })),
      navigator: {},
    } as unknown as Window;
    expect(isStandalonePwa(wcoWin)).toBe(true);

    const iosWin = {
      matchMedia: vi.fn(() => ({ matches: false })),
      navigator: { standalone: true },
    } as unknown as Window;
    expect(isStandalonePwa(iosWin)).toBe(true);
  });

  it("selects accurate install guidance hints", () => {
    expect(detectInstallHint(true, true)).toBe("standalone");
    expect(detectInstallHint(true, false)).toBe("chromium-prompt-ready");
    expect(typeof detectInstallHint(false, false)).toBe("string");
  });

  it("formats storage sizes cleanly", () => {
    expect(formatBytes(0)).toBe("0 MB");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1024 * 64)).toBe("64 KB");
    expect(formatBytes(1024 * 1024 * 25)).toBe("25 MB");
    expect(formatBytes(1024 * 1024 * 1024 * 2.5)).toBe("2.5 GB");
  });

  it("ships a valid standalone manifest.webmanifest and every referenced icon on disk", () => {
    const manifestPath = path.join(TOOL_ROOT, "public", "manifest.webmanifest");
    const raw = fs.readFileSync(manifestPath, "utf8");
    const manifest = JSON.parse(raw) as {
      start_url: string;
      scope: string;
      display: string;
      icons: { src: string; sizes: string; type: string }[];
    };

    expect(manifest.start_url).toBe("./");
    expect(manifest.scope).toBe("./");
    expect(manifest.display).toBe("standalone");
    expect(manifest.icons.length).toBeGreaterThanOrEqual(3);

    for (const icon of manifest.icons) {
      const iconPath = path.join(TOOL_ROOT, "public", icon.src.replace(/^\.\//, ""));
      expect(fs.existsSync(iconPath), `Missing icon file: ${iconPath}`).toBe(true);
      expect(fs.statSync(iconPath).size).toBeGreaterThan(200);
    }

    expect(fs.existsSync(path.join(TOOL_ROOT, "public", "sw.js"))).toBe(true);
  });
});
