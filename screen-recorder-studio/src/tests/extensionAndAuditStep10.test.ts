/**
 * @module tests/extensionAndAuditStep10
 * Unit tests validating MV3 companion extension origin allowlists, cursor/DOM mask bridge
 * parsing, and offline bundle / E2E asset presence checks.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  convertExtensionMasksToMaskRegions,
  isAllowedCompanionOrigin,
  parseCompanionTelemetryMessage,
} from "../capture/extensionBridge";

const EXT_DIR = path.resolve(__dirname, "../../companion-extension");
const E2E_DIR = path.resolve(__dirname, "../../e2e");

describe("Step 10: Optional MV3 Companion Extension, Bridge Security & Launch Hardening", () => {
  it("ships a valid zero-server MV3 manifest with minimum Chrome 116 and PNG icons", () => {
    const manifestPath = path.join(EXT_DIR, "manifest.json");
    expect(fs.existsSync(manifestPath)).toBe(true);

    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
      manifest_version: number;
      minimum_chrome_version: string;
      background?: { service_worker?: string };
      content_scripts?: Array<{ js?: string[] }>;
      web_accessible_resources?: Array<{ resources?: string[] }>;
      icons?: Record<string, string>;
      action?: { default_popup?: string };
      content_security_policy?: unknown;
    };

    expect(manifest.manifest_version).toBe(3);
    expect(Number(manifest.minimum_chrome_version)).toBeGreaterThanOrEqual(116);
    expect(manifest.background?.service_worker).toBe("service-worker.js");
    expect(fs.existsSync(path.join(EXT_DIR, manifest.background!.service_worker!))).toBe(true);

    // Every declared content script & web-accessible module must exist cleanly on disk
    for (const cs of manifest.content_scripts ?? []) {
      for (const rel of cs.js ?? []) {
        expect(fs.existsSync(path.join(EXT_DIR, rel))).toBe(true);
      }
    }
    expect(fs.existsSync(path.join(EXT_DIR, "content/overlay.js"))).toBe(true);
    expect(fs.existsSync(path.join(EXT_DIR, manifest.action!.default_popup!))).toBe(true);
    expect(fs.existsSync(path.join(EXT_DIR, "popup.js"))).toBe(true);

    // Verify valid PNG magic signature on every MV3 icon size
    for (const iconRel of Object.values(manifest.icons ?? {})) {
      const iconPath = path.join(EXT_DIR, iconRel);
      expect(fs.existsSync(iconPath)).toBe(true);
      const header = fs.readFileSync(iconPath).subarray(0, 4);
      expect([...header]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    }

    // Zero remote third-party scripts referenced in extension HTML/JS
    const popupHtml = fs.readFileSync(path.join(EXT_DIR, "popup.html"), "utf8");
    expect(popupHtml).not.toMatch(/https?:\/\/.*<script/i);
  });

  it("enforces origin checks & Zod validation on Companion Extension telemetry messages", () => {
    expect(isAllowedCompanionOrigin("https://distridash.com", "https://distridash.com")).toBe(true);
    expect(isAllowedCompanionOrigin("http://localhost:5173", "http://localhost:5173")).toBe(true);
    expect(isAllowedCompanionOrigin("https://evil.example", "https://distridash.com")).toBe(false);

    const validMsg = {
      source: "distridash-companion-extension",
      version: 1,
      type: "telemetry-bundle",
      payload: {
        cursorSamples: [
          { tMs: 120, x: 0.42, y: 0.61, type: "down", button: "left", shape: "pointer" },
        ],
        maskRects: [{ x: 0.1, y: 0.2, w: 0.35, h: 0.12 }],
        sentAt: Date.now(),
      },
    };

    expect(
      parseCompanionTelemetryMessage(validMsg, "https://evil.example", "https://distridash.com")
    ).toBeNull();

    const parsed = parseCompanionTelemetryMessage(
      validMsg,
      "https://distridash.com",
      "https://distridash.com"
    );
    expect(parsed).not.toBeNull();
    expect(parsed?.payload.cursorSamples).toHaveLength(1);

    const convertedMasks = convertExtensionMasksToMaskRegions(parsed!.payload.maskRects, 8000);
    expect(convertedMasks).toHaveLength(1);
    expect(convertedMasks[0]!.mode).toBe("blur");
    expect(convertedMasks[0]!.endMs).toBe(8000);
    expect(convertedMasks[0]!.quad[0]).toEqual({ x: 0.1, y: 0.2 });
    expect(convertedMasks[0]!.quad[2]!.x).toBeCloseTo(0.45, 5);
    expect(convertedMasks[0]!.quad[2]!.y).toBeCloseTo(0.32, 5);
  });

  it("includes self-contained Playwright E2E configuration & test specs", () => {
    expect(fs.existsSync(path.join(E2E_DIR, "playwright.config.ts"))).toBe(true);
    const spec = fs.readFileSync(path.join(E2E_DIR, "studio.spec.ts"), "utf8");
    expect(spec).toContain("manifest.webmanifest");
    expect(spec).toContain("2 * 1024 * 1024");
  });
});
