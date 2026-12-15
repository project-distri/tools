import { describe, expect, it } from 'vitest';
import {
  buildAccessibleAltText,
  estimateExportPayload,
} from '../engine/exportPipeline';
import {
  computeHeaderReservedBand,
  computeSubjectLayout,
} from '../engine/geometry';
import {
  resolveHeaderInkColors,
  wrapCanvasTextLines,
} from '../engine/renderer2d';
import { createInitialDocumentState } from '../state/store';

describe('v3 Phase 2: Hero Headlines, Contrast Polarity, Byte Estimator & Alt Text', () => {
  it('reserves header band space cleanly in top, bottom, and split-left modes without overlapping frame', () => {
    const doc = createInitialDocumentState();
    doc.canvas.presetId = 'x-landscape';
    doc.header = {
      enabled: true,
      layout: 'split-left',
      eyebrow: 'NEW LAUNCH',
      headline: 'Revenue Analytics Reimagined',
      subtitle: 'Built for SaaS teams',
      align: 'left',
      fontScale: 1,
      colorMode: 'auto',
    };

    const subject = doc.subjects[0]!;
    const band = computeHeaderReservedBand(doc.header, 1600, 900, false);
    expect(band.leftReserve).toBeGreaterThan(250);
    expect(band.topReserve).toBe(0);

    const layout = computeSubjectLayout(subject, doc, 1);
    expect(layout.canvasWidth).toBe(1600);
    expect(layout.canvasHeight).toBe(900);
    // Mockup frame should begin right of the reserved split-left headline column
    expect(layout.frameX).toBeGreaterThanOrEqual(band.leftReserve);

    // In auto mode, height expands automatically for top headlines
    doc.canvas.presetId = 'auto';
    doc.header.layout = 'top';
    const topAutoLayout = computeSubjectLayout(subject, doc, 1);
    doc.header.enabled = false;
    const baseAutoLayout = computeSubjectLayout(subject, doc, 1);
    expect(topAutoLayout.canvasHeight).toBeGreaterThan(baseAutoLayout.canvasHeight);
    expect(topAutoLayout.frameY).toBeGreaterThan(baseAutoLayout.frameY);
  });

  it('auto-selects light vs dark typography ink from backdrop luminance and wraps lines within budget', () => {
    const darkDoc = createInitialDocumentState();
    darkDoc.background.mode = 'solid';
    darkDoc.background.solidColor = '#09090B';
    darkDoc.header!.enabled = true;
    expect(resolveHeaderInkColors(darkDoc).isLightBackdrop).toBe(false);
    expect(resolveHeaderInkColors(darkDoc).headlineColor).toBe('#FFFFFF');

    const lightDoc = createInitialDocumentState();
    lightDoc.background.mode = 'solid';
    lightDoc.background.solidColor = '#F8FAFC';
    lightDoc.header!.enabled = true;
    expect(resolveHeaderInkColors(lightDoc).isLightBackdrop).toBe(true);
    expect(resolveHeaderInkColors(lightDoc).headlineColor).toBe('#09090B');

    const wrapped = wrapCanvasTextLines((t) => t.length * 10, 'Ship cleaner SaaS visuals fast', 120, 3);
    expect(wrapped.length).toBeGreaterThan(1);
    expect(wrapped.length).toBeLessThanOrEqual(3);
  });

  it('flags oversized 4x PNG payloads against X / YouTube ceilings and stays compact in WebP', () => {
    const pngHeavy = estimateExportPayload({
      canvasWidth: 1600,
      canvasHeight: 900,
      exportPrefs: {
        format: 'png',
        scale: 4,
        quality: 0.92,
        webpLossless: true,
        noAlpha24Bit: false,
        transparentBackground: false,
        targetMaxBytes: 0,
        fastlaneStructure: false,
      },
      backgroundMode: 'mesh',
    });

    expect(pngHeavy.pixelWidth).toBe(6400);
    expect(pngHeavy.estimatedBytes).toBeGreaterThan(5 * 1024 * 1024);
    expect(pngHeavy.guards.find((g) => g.id === 'x')?.status).toBe('over');
    expect(pngHeavy.advice).toBeTruthy();

    const webpLight = estimateExportPayload({
      canvasWidth: 1600,
      canvasHeight: 900,
      exportPrefs: {
        format: 'webp',
        scale: 1,
        quality: 0.85,
        webpLossless: false,
        noAlpha24Bit: false,
        transparentBackground: false,
        targetMaxBytes: 0,
        fastlaneStructure: false,
      },
      backgroundMode: 'mesh',
    });
    expect(webpLight.guards.find((g) => g.id === 'youtube')?.status).toBe('ok');
  });

  it('generates X-compliant <= 1000 char accessible Alt Text from header, frame, and OCR text', () => {
    const longOcr = 'Revenue KPIs +142% MRR '.repeat(80);
    const alt = buildAccessibleAltText({
      header: {
        enabled: true,
        layout: 'top',
        eyebrow: 'Launch',
        headline: 'Zero-Backend Analytics',
        subtitle: 'Instant setup in 2 minutes',
        align: 'center',
        fontScale: 1,
        colorMode: 'auto',
      },
      frameStyle: 'device-iphone-17-pro',
      mode: 'screenshot',
      ocrText: longOcr,
    });

    expect(alt).toContain('Launch — Zero-Backend Analytics');
    expect(alt).toContain('iPhone mockup');
    expect(alt.length).toBeLessThanOrEqual(1000);
  });
});
