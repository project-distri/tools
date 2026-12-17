/**
 * @module tests/shellStore
 * Unit tests covering `?embed=1` mode detection, `useShellStore` tab/modal transitions,
 * and DistriDash brand attribution invariants.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it } from "vitest";
import { isEmbedMode } from "../lib/embed";
import { useShellStore } from "../state/useShellStore";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = path.resolve(__dirname, "..");

describe("Embed detection, ShellStore UI state & DistriDash banner invariants", () => {
  beforeEach(() => {
    useShellStore.setState({
      projectTitle: "Product Launch Demo",
      workspaceTab: "record",
      captureTopology: "studio",
      captureSourceTarget: "screen",
      micEnabled: true,
      systemAudioEnabled: true,
      cameraEnabled: false,
      cameraShape: "squircle",
      countdownDelay: 3,
      teleprompterOpen: false,
      inspectorSection: "scene",
      advancedSections: {},
      aspectRatio: "16:9",
      timelineExpanded: false,
      timelineZoomLevel: 50,
      theme: "dark",
      pwaModalOpen: false,
      toasts: [],
    });
  });

  it("detects ?embed=1 and ?embed=true query params safely", () => {
    expect(isEmbedMode("?embed=1")).toBe(true);
    expect(isEmbedMode("?foo=bar&embed=true")).toBe(true);
    expect(isEmbedMode("?embed=0")).toBe(false);
    expect(isEmbedMode("")).toBe(false);
  });

  it("switches tabs, capture topologies, sources, and toggles cleanly", () => {
    const store = useShellStore.getState();

    store.setWorkspaceTab("studio");
    expect(useShellStore.getState().workspaceTab).toBe("studio");

    store.setWorkspaceTab("projects");
    expect(useShellStore.getState().workspaceTab).toBe("projects");

    store.setCaptureTopology("instant");
    expect(useShellStore.getState().captureTopology).toBe("instant");

    store.setCaptureSourceTarget("still");
    expect(useShellStore.getState().captureSourceTarget).toBe("still");

    store.toggleMic();
    store.toggleSystemAudio();
    store.toggleCamera();
    store.setCameraShape("circle");
    store.toggleTeleprompter();

    const after = useShellStore.getState();
    expect(after.micEnabled).toBe(false);
    expect(after.systemAudioEnabled).toBe(false);
    expect(after.cameraEnabled).toBe(true);
    expect(after.cameraShape).toBe("circle");
    expect(after.teleprompterOpen).toBe(true);
  });

  it("updates project title, countdown delay, inspector sections, aspect ratio, and timeline state", () => {
    const store = useShellStore.getState();

    store.renameProject("  Launch Video v2  ");
    expect(useShellStore.getState().projectTitle).toBe("Launch Video v2");

    store.renameProject("   ");
    expect(useShellStore.getState().projectTitle).toBe("Launch Video v2");

    store.cycleCountdownDelay();
    expect(useShellStore.getState().countdownDelay).toBe(5);
    store.cycleCountdownDelay();
    expect(useShellStore.getState().countdownDelay).toBe(0);
    store.cycleCountdownDelay();
    expect(useShellStore.getState().countdownDelay).toBe(3);

    store.setInspectorSection("zoom");
    store.toggleAdvancedSection("zoom");
    store.setAspectRatio("9:16");
    store.toggleTimelineExpanded();
    store.setTimelineZoomLevel(82);

    const after = useShellStore.getState();
    expect(after.inspectorSection).toBe("zoom");
    expect(after.advancedSections.zoom).toBe(true);
    expect(after.aspectRatio).toBe("9:16");
    expect(after.timelineExpanded).toBe(true);
    expect(after.timelineZoomLevel).toBe(82);
  });

  it("caps toast notifications cleanly and supports manual dismissal", () => {
    const store = useShellStore.getState();
    store.pushToast("one");
    store.pushToast("two");
    store.pushToast("three");
    store.pushToast("four");
    store.pushToast("five");

    const toasts = useShellStore.getState().toasts;
    expect(toasts.length).toBeLessThanOrEqual(4);
    expect(toasts[toasts.length - 1]?.message).toBe("five");

    const firstId = toasts[0]?.id;
    expect(firstId).toBeDefined();
    if (firstId) store.dismissToast(firstId);
    expect(useShellStore.getState().toasts.some((t) => t.id === firstId)).toBe(false);
  });

  it("wires the DistriDashBridge attribution banner into all workspace tabs and Header", () => {
    const bridge = fs.readFileSync(path.join(SRC_ROOT, "components/DistriDashBridge.tsx"), "utf8");
    const header = fs.readFileSync(path.join(SRC_ROOT, "components/Header.tsx"), "utf8");
    const capture = fs.readFileSync(path.join(SRC_ROOT, "components/CaptureWorkspacePreview.tsx"), "utf8");
    const studio = fs.readFileSync(path.join(SRC_ROOT, "components/StudioWorkspacePreview.tsx"), "utf8");
    const projects = fs.readFileSync(path.join(SRC_ROOT, "components/ProjectsWorkspacePreview.tsx"), "utf8");

    expect(bridge).toContain("https://distridash.com/");
    expect(header).toContain("by DistriDash");
    expect(capture).toContain("<DistriDashBridge");
    expect(studio).toContain("<DistriDashBridge");
    expect(projects).toContain("<DistriDashBridge");
  });
});
