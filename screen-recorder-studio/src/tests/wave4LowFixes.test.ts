/**
 * @module tests/wave4LowFixes
 * Regression suite verifying Wave 4 [LOW] bug fixes:
 * spool MIME-matched filenames, finite auto-zoom depth & split windows around manual zooms,
 * preset matching, blur-committed notes, AI cache clear toast, gap video pause, crop toolbar
 * wrapping, PlayheadRuler responsive axis/ARIA, TactileSwitch disabled support, and scrollbars.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_AUTO_ZOOM_DEPTH, generateAutoZoomRegions } from "../physics/autoZoom";
import { MemoryProjectBackend, promoteSpoolToProject } from "../storage/projectPersistence";

describe("Wave 4 LOW Bug Fixes Regression Suite", () => {
  it("preserves .mp4 extension when promoteSpoolToProject recovers video/mp4 spools", async () => {
    const backend = new MemoryProjectBackend();
    const mp4Spool = {
      sessionId: "abcdef123456",
      mimeType: "video/mp4",
      totalBytes: 1024,
      chunkCount: 1,
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_010_000,
      blob: new Blob([new Uint8Array([0, 0, 0, 24])], { type: "video/mp4" }),
    };

    const project = await promoteSpoolToProject(mp4Spool, backend);
    expect(project.assets[0]?.name).toBe("recovered-abcdef12.mp4");
    expect(project.assets[0]?.mimeType).toBe("video/mp4");
  });

  it("sanitizes NaN auto-zoom depth and splits wide click windows around interior manual zooms", () => {
    const clicks = [
      { tMs: 1200, x: 0.25, y: 0.35, type: "down" as const, button: "left" as const, shape: "pointer" as const },
      { tMs: 2800, x: 0.3, y: 0.4, type: "down" as const, button: "left" as const, shape: "pointer" as const },
      { tMs: 6200, x: 0.7, y: 0.65, type: "down" as const, button: "left" as const, shape: "pointer" as const },
      { tMs: 7800, x: 0.75, y: 0.7, type: "down" as const, button: "left" as const, shape: "pointer" as const },
    ];

    const zooms = generateAutoZoomRegions({
      cursorSamples: clicks,
      totalDurationMs: 12_000,
      depth: Number.NaN,
      existingZooms: [
        {
          id: "manual_mid",
          startMs: 4200,
          endMs: 5200,
          depth: 2.2,
          focus: { cx: 0.5, cy: 0.5 },
          mode: "manual",
          focusSpace: "source",
        },
      ],
    });

    expect(zooms.length).toBe(2);
    expect(zooms[0]!.depth).toBe(DEFAULT_AUTO_ZOOM_DEPTH);
    expect(zooms[0]!.endMs).toBeLessThanOrEqual(4200);
    expect(zooms[1]!.startMs).toBeGreaterThanOrEqual(5200);
    expect(zooms[1]!.endMs).toBeGreaterThan(7000);
  });

  it("fixes minor UI, ARIA, responsive toolbar, switch disabled prop, and scrollbar polish items", () => {
    const root = path.resolve(__dirname, "..");

    const canvasInspector = fs.readFileSync(path.join(root, "components/CanvasInspector.tsx"), "utf8");
    expect(canvasInspector).toContain("appearance.backgroundValue === p.backgroundValue");
    expect(canvasInspector).toContain("appearance.shadowIntensity === p.shadowIntensity");

    const notesDrawer = fs.readFileSync(path.join(root, "components/NotesDrawer.tsx"), "utf8");
    expect(notesDrawer).toContain("onBlur={commitIfChanged}");

    const projectsPreview = fs.readFileSync(path.join(root, "components/ProjectsWorkspacePreview.tsx"), "utf8");
    expect(projectsPreview).toContain("Cleared cached offline AI & WASM models.");

    const stageView = fs.readFileSync(path.join(root, "components/StageCompositorView.tsx"), "utf8");
    expect(stageView).toContain("if (clips.length > 0 && !mapping.inClip)");

    const cropOverlay = fs.readFileSync(path.join(root, "components/StageCropOverlay.tsx"), "utf8");
    expect(cropOverlay).toContain("max-w-[calc(100%-16px)]");
    expect(cropOverlay).toContain("flex-wrap");

    const ruler = fs.readFileSync(path.join(root, "components/timeline/PlayheadRuler.tsx"), "utf8");
    expect(ruler).toContain("aria-valuenow={");
    expect(ruler).toContain("widthPx");

    const controls = fs.readFileSync(path.join(root, "components/ui/StudioControls.tsx"), "utf8");
    expect(controls).toContain("disabled?: boolean;");

    const css = fs.readFileSync(path.join(root, "styles/studio.css"), "utf8");
    expect(css).toContain("scrollbar-width: thin;");
    expect(css).not.toContain("display: none;\n  width: 0;\n  height: 0;");
  });
});
