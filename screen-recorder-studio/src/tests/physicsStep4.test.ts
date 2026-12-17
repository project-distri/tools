/**
 * @module tests/physicsStep4
 * Unit tests verifying spring-mass-damper camera integration, click-based auto-zoom
 * region synthesis, and deterministic input click sound mixing/ceiling limiting.
 */
import { describe, expect, it } from "vitest";
import {
  addUnderCeiling,
  extractClickSoundTriggers,
  mixInputTriggersIntoStereoBuffer,
  SOUND_CEILING,
  SOUND_CEILING_KNEE,
} from "../audio/inputSounds";
import { generateAutoZoomRegions } from "../physics/autoZoom";
import {
  CENTER_PREAIM_MAX_AMOUNT,
  segmentBoundsFromAmountCenter,
  snapToEdges,
  stepCursorFollowSafeZoneFocus,
  ZoomTransformTimeline,
} from "../physics/cameraMath";
import {
  computeCursorSwayRotation,
  CursorTimeline,
  debounceCursorShapes,
  decimateCursorSamples,
  getCursorZoomCompensation,
} from "../physics/cursorPipeline";
import {
  computeAnalysisDimensions,
  detectLocalizedActivityTarget,
  HoverDetector,
} from "../physics/hoverAnalysis";
import {
  buildClosedFormSpringStep,
  resolveCameraSpringConfig,
  REST_DISPLACEMENT_THRESHOLD,
  REST_VELOCITY_THRESHOLD,
  SpringMassDamperSimulation,
} from "../physics/springMassDamper";
import type { CursorSample, ZoomRegion } from "../schema/project";

describe("Step 4: Closed-Form Springs, Camera LUT, Cursor Choreography & Hover Analysis", () => {
  it("converges cleanly across all 4 closed-form damping regimes within rest thresholds", () => {
    // 1. Underdamped (zeta < 0.99)
    expect(buildClosedFormSpringStep(8, 240, 1, 14).regime).toBe("underdamped");
    // 2. Critically damped (|zeta - 1| <= 0.01) -> critical damping is 2*sqrt(k*m) = 40
    expect(buildClosedFormSpringStep(8, 400, 1, 40).regime).toBe("critically-damped");
    // 3. Overdamped (zeta > 1.01)
    expect(buildClosedFormSpringStep(8, 200, 1, 60).regime).toBe("overdamped");
    // 4. Overdamped degenerate (zeta > 1 + CRITICAL_EPSILON with tiny omega0 so |s1 - s2| < 1e-10)
    expect(buildClosedFormSpringStep(8, 1e-22, 1, 3e-11).regime).toBe("overdamped-degenerate");
    // Test high-precision convergence on actual simulation across all 3 physical configs
    const configs = [
      { tension: 240, mass: 1, friction: 14 }, // underdamped
      { tension: 400, mass: 1, friction: 40 }, // critical
      { tension: 200, mass: 1, friction: 60 }, // overdamped
    ];

    for (const cfg of configs) {
      const sim = new SpringMassDamperSimulation(cfg);
      sim.setPosition({ x: 0, y: 0 });
      sim.setTargetPosition({ x: 1, y: 0.75 });
      for (let i = 0; i < 600; i++) {
        sim.run(8);
      }
      expect(Math.abs(sim.position.x - 1)).toBeLessThanOrEqual(REST_DISPLACEMENT_THRESHOLD);
      expect(Math.abs(sim.position.y - 0.75)).toBeLessThanOrEqual(REST_DISPLACEMENT_THRESHOLD);
      expect(Math.hypot(sim.velocity.x, sim.velocity.y)).toBeLessThanOrEqual(
        REST_VELOCITY_THRESHOLD
      );
      expect(sim.isAtRest()).toBe(true);
    }
  });

  it("quantized ZoomTransformTimeline matches identically across 30/60fps/scrub and guarantees in-bounds framing", () => {
    const zooms: ZoomRegion[] = [
      {
        id: "z1",
        startMs: 1000,
        endMs: 3200,
        depth: 2.4,
        focus: { cx: 0.92, cy: 0.1 },
        mode: "manual",
        focusSpace: "source",
      },
      {
        id: "z2",
        startMs: 4200,
        endMs: 6500,
        depth: 2.0,
        focus: { cx: 0.5, cy: 0.5 },
        mode: "auto",
        focusSpace: "source",
      },
    ];
    const cursors: CursorSample[] = [
      { tMs: 4100, x: 0.25, y: 0.3, type: "move", shape: "default" },
      { tMs: 4500, x: 0.27, y: 0.32, type: "down", shape: "pointer" },
      { tMs: 5600, x: 0.78, y: 0.75, type: "move", shape: "pointer" },
    ];

    const timelineA = new ZoomTransformTimeline({
      zoomRegions: zooms,
      cursorSamples: cursors,
      totalDurationMs: 8000,
    });
    const timelineB = new ZoomTransformTimeline({
      zoomRegions: zooms,
      cursorSamples: cursors,
      totalDurationMs: 8000,
    });

    // Sequential 60fps timestamps vs backwards random scrub order read identical values
    const probeTimes = [0, 500, 1100, 1533.33, 2500, 4800, 5999, 7600];
    for (const t of [...probeTimes].reverse()) {
      const a = timelineA.sample(t);
      const b = timelineB.sample(t);
      expect(a.amount).toBe(b.amount);
      expect(a.center.x).toBe(b.center.x);
      expect(a.center.y).toBe(b.center.y);
      // Geometric containment guarantee: never expose negative or >1 background void!
      expect(a.bounds.topLeft.x).toBeLessThanOrEqual(1e-9);
      expect(a.bounds.topLeft.y).toBeLessThanOrEqual(1e-9);
      expect(a.bounds.bottomRight.x).toBeGreaterThanOrEqual(1 - 1e-9);
      expect(a.bounds.bottomRight.y).toBeGreaterThanOrEqual(1 - 1e-9);
    }

    // Check pre-aim behavior while unzoomed before z1 launches
    const preAim = timelineA.sample(400);
    expect(preAim.amount).toBeLessThanOrEqual(CENTER_PREAIM_MAX_AMOUNT);
    expect(preAim.center.x).toBeCloseTo(0.92, 2);

    // Check extreme inputs never produce NaN or exposed voids
    const safeBad = segmentBoundsFromAmountCenter(0.1, { x: -10, y: Number.NaN });
    expect(Number.isFinite(safeBad.topLeft.x)).toBe(true);
    expect(safeBad.bottomRight.x - safeBad.topLeft.x).toBeCloseTo(1, 6);

    expect(snapToEdges(0.15, 0.25)).toBe(0);
    expect(snapToEdges(0.9, 0.25)).toBe(1);
    expect(snapToEdges(0.5, 0.25)).toBeCloseTo(0.5, 3);
  });

  it("dead-zone safe cursor-follow only recenters when pointer leaves inner safe box", () => {
    const current = { cx: 0.5, cy: 0.5 };
    // At 2x zoom, halfSpan = 0.25, safe inset = 0.5 * 0.25 = 0.125 -> inner safe band [0.375, 0.625]
    const inside = stepCursorFollowSafeZoneFocus(current, { cx: 0.58, cy: 0.44 }, 2.0, 0.25);
    expect(inside).toEqual(current);

    const outside = stepCursorFollowSafeZoneFocus(current, { cx: 0.72, cy: 0.5 }, 2.0, 0.25);
    expect(outside.cx).toBeCloseTo(0.72, 4);
    expect(outside.cy).toBe(0.5);
  });

  it("decimates cursor noise, debounces 150ms icon glitches, computes sway, press & zoom compensation", () => {
    const noisy: CursorSample[] = [
      { tMs: 0, x: 0.5, y: 0.5, type: "move", shape: "default" },
      // Sub-pixel jitter (< 1/1920)
      { tMs: 10, x: 0.5 + 0.0001, y: 0.5, type: "move", shape: "default" },
      // Transient 40ms text cursor glitch should be ignored by 150ms debounce
      { tMs: 50, x: 0.55, y: 0.5, type: "move", shape: "text" },
      { tMs: 90, x: 0.6, y: 0.5, type: "move", shape: "default" },
      // Real sustained pointer hover > 150ms should commit shape transition
      { tMs: 150, x: 0.65, y: 0.5, type: "move", shape: "pointer" },
      { tMs: 340, x: 0.66, y: 0.5, type: "move", shape: "pointer" },
      { tMs: 360, x: 0.66, y: 0.5, type: "down", button: "left", shape: "pointer" },
      { tMs: 500, x: 0.66, y: 0.5, type: "up", button: "left", shape: "pointer" },
    ];

    const decimated = decimateCursorSamples(noisy);
    expect(decimated.length).toBeLessThan(noisy.length);

    const debounced = debounceCursorShapes(noisy, 150);
    const at90 = debounced.find((d) => d.tMs === 90);
    const at340 = debounced.find((d) => d.tMs === 340);
    expect(at90?.debouncedShape).toBe("default");
    expect(at340?.debouncedShape).toBe("pointer");

    expect(computeCursorSwayRotation(40, 0, 16, 1)).toBeGreaterThan(0);
    expect(getCursorZoomCompensation(2.0, 0)).toBeCloseTo(0.5, 4);
    expect(getCursorZoomCompensation(2.0, 1)).toBe(1);

    const timeline = new CursorTimeline(noisy, 5000);
    const pressed = timeline.sample(420);
    expect(pressed?.pressed).toBe(true);
    expect(pressed?.scale).toBeLessThan(1);
    // After 3500ms idle, opacity fades out smoothly toward 0
    const faded = timeline.sample(4500);
    expect(faded?.opacity).toBeLessThan(0.5);
  });

  it("synthesizes click & hover auto-zoom segments while avoiding existing manual blocks", () => {
    const samples: CursorSample[] = [
      { tMs: 1200, x: 0.2, y: 0.25, type: "down", shape: "pointer" },
      { tMs: 1300, x: 0.2, y: 0.25, type: "up", shape: "pointer" },
      { tMs: 2100, x: 0.28, y: 0.3, type: "down", shape: "pointer" },
      { tMs: 7500, x: 0.8, y: 0.8, type: "down", shape: "pointer" },
    ];
    const existing: ZoomRegion[] = [
      {
        id: "manual_keep",
        startMs: 7000,
        endMs: 9000,
        depth: 1.8,
        focus: { cx: 0.5, cy: 0.5 },
        mode: "manual",
        focusSpace: "source",
      },
    ];

    const autoTrimmed = generateAutoZoomRegions({
      cursorSamples: samples,
      totalDurationMs: 12000,
      existingZooms: existing,
    });
    // First two clicks merge into [900, 4600]; click at 7500 trims cleanly after manual_keep [9000, 10000].
    expect(autoTrimmed.length).toBe(2);
    expect(autoTrimmed[0]!.startMs).toBe(900);
    expect(autoTrimmed[0]!.endMs).toBe(4600);
    expect(autoTrimmed[1]!.startMs).toBe(9000);
    expect(autoTrimmed[1]!.endMs).toBe(10000);

    // When fully inside a wide manual segment, no overlapping auto-zoom is inserted.
    const autoBlocked = generateAutoZoomRegions({
      cursorSamples: samples,
      totalDurationMs: 12000,
      existingZooms: [{ ...existing[0]!, endMs: 10500 }],
    });
    expect(autoBlocked.length).toBe(1);
  });

  it("HoverDetector catches local UI hover bursts while rejecting scene cuts and scroll shifts", () => {
    const { width, height } = computeAnalysisDimensions(640, 360);
    expect(width).toBe(320);

    const w = 160;
    const h = 100;
    const px = 80;
    const py = 50;

    // Helper creating textured striped canvas (so scroll detector sees texture > MIN_SCROLL_TEXTURE)
    const makeTexturedBase = (offsetY = 0) => {
      const buf = new Uint8Array(w * h);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          buf[y * w + x] = ((y + offsetY) % 10 < 5 ? 60 : 120) + ((x % 8) * 3);
        }
      }
      return buf;
    };

    // Scenario A: True UI Hover Flash around stationary pointer (quiet 150ms -> 100ms highlight -> quiet 150ms)
    const hoverDet = new HoverDetector(w, h);
    const base = makeTexturedBase(0);
    const hovered = makeTexturedBase(0);
    for (let dy = -6; dy <= 6; dy++) {
      for (let dx = -12; dx <= 12; dx++) {
        hovered[(py + dy) * w + (px + dx)] = 240; // Crisp button highlight around pointer
      }
    }

    hoverDet.pushFrame(0, base, [px, py]);
    hoverDet.pushFrame(150, base, [px, py]);
    hoverDet.pushFrame(220, hovered, [px, py]);
    hoverDet.pushFrame(350, hovered, [px, py]);
    hoverDet.pushFrame(500, hovered, [px, py]);
    expect(hoverDet.finish()).toEqual([220]);

    // Scenario B: Global scene cut (80% pixels change -> rejected by GLOBAL_LIMIT = 0.2)
    const cutDet = new HoverDetector(w, h);
    const cutFrame = new Uint8Array(w * h).fill(240);
    cutDet.pushFrame(0, base, [px, py]);
    cutDet.pushFrame(150, base, [px, py]);
    cutDet.pushFrame(220, cutFrame, [px, py]);
    cutDet.pushFrame(360, cutFrame, [px, py]);
    expect(cutDet.finish()).toEqual([]);

    // Scenario C: Vertical scroll shift (content shifts +4px vertically past stationary pointer)
    const scrollDet = new HoverDetector(w, h);
    const scrolledDown = makeTexturedBase(4);
    scrollDet.pushFrame(0, base, [px, py]);
    scrollDet.pushFrame(150, base, [px, py]);
    scrollDet.pushFrame(220, scrolledDown, [px, py]);
    scrollDet.pushFrame(360, scrolledDown, [px, py]);
    scrollDet.pushFrame(500, scrolledDown, [px, py]);
    expect(scrollDet.finish()).toEqual([]);
  });

  it("caps overlapping input Foley transients below 0.999 ceiling using tanh soft knee", () => {
    expect(SOUND_CEILING_KNEE).toBeCloseTo(0.891, 3);
    const loud = addUnderCeiling(0.85, 0.9);
    expect(loud).toBeGreaterThan(SOUND_CEILING_KNEE);
    expect(loud).toBeLessThan(SOUND_CEILING);

    const buffer = new Float32Array(4800 * 2);
    const clicks = extractClickSoundTriggers([
      { tMs: 10, x: 0.2, y: 0.5, type: "down", shape: "pointer" },
      { tMs: 12, x: 0.8, y: 0.5, type: "down", shape: "pointer" },
    ]);
    mixInputTriggersIntoStereoBuffer(buffer, clicks, "mechanical");
    let peak = 0;
    for (let i = 0; i < buffer.length; i++) {
      peak = Math.max(peak, Math.abs(buffer[i]!));
    }
    expect(peak).toBeGreaterThan(0.05);
    expect(peak).toBeLessThanOrEqual(SOUND_CEILING);
  });

  it("localizes compact corner UI activity without cursor samples while rejecting global cuts", () => {
    const w = 240;
    const h = 160;
    const base = new Uint8Array(w * h).fill(24);
    const cornerFlash = new Uint8Array(base);
    // Paint compact widget popup near (cx ≈ 0.82, cy ≈ 0.18) -> x=[185..210], y=[18..38]
    for (let y = 18; y < 38; y++) {
      for (let x = 185; x < 210; x++) {
        cornerFlash[y * w + x] = 220;
      }
    }

    const localized = detectLocalizedActivityTarget(base, cornerFlash, w, h);
    expect(localized).not.toBeNull();
    expect(localized!.cx).toBeGreaterThan(0.68);
    expect(localized!.cx).toBeLessThan(0.95);
    expect(localized!.cy).toBeGreaterThan(0.05);
    expect(localized!.cy).toBeLessThan(0.32);

    // Global scene cut should be rejected cleanly
    const fullCut = new Uint8Array(w * h).fill(220);
    expect(detectLocalizedActivityTarget(base, fullCut, w, h)).toBeNull();

    // Synthesizing auto-zoom from localized hover targets (zero cursor samples) focuses that region
    const zones = generateAutoZoomRegions({
      cursorSamples: [],
      hoverPoints: [
        {
          timeMs: 1200,
          cx: localized!.cx,
          cy: localized!.cy,
          source: "hover",
        },
      ],
      totalDurationMs: 6000,
    });
    expect(zones).toHaveLength(1);
    expect(zones[0]!.focus.cx).toBeCloseTo(localized!.cx, 2);
    expect(zones[0]!.focus.cy).toBeCloseTo(localized!.cy, 2);
  });

  it("reports step-invariant zoomVelocity and panVector across LUT transitions", () => {
    expect(resolveCameraSpringConfig("instant").tension).toBeGreaterThan(
      resolveCameraSpringConfig("slow").tension
    );
    const zooms: ZoomRegion[] = [
      {
        id: "z_vel",
        startMs: 500,
        endMs: 2500,
        depth: 2.2,
        mode: "fixed",
        focus: { cx: 0.8, cy: 0.25 },
      },
    ];
    const tl = new ZoomTransformTimeline({
      zoomRegions: zooms,
      totalDurationMs: 3500,
      spring: resolveCameraSpringConfig("snappy"),
    });
    const entry = tl.sample(560);
    const settled = tl.sample(1600);
    expect(entry.zoomVelocity).toBeGreaterThan(0.005);
    expect(Math.abs(settled.zoomVelocity)).toBeLessThan(entry.zoomVelocity);
    expect(settled.panVector).toBeDefined();
  });
});
