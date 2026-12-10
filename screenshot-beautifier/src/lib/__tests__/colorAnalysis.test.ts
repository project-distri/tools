import { describe, expect, it } from 'vitest';
import { analyzePixelData, buildPresetFromPalette } from '../colorAnalysis';

describe('colorAnalysis helpers', () => {
  it('detects dark frame theme from dark top pixel strips', () => {
    const width = 20;
    const height = 20;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < data.length; i += 4) {
      data[i] = 20;
      data[i + 1] = 24;
      data[i + 2] = 42;
      data[i + 3] = 255;
    }

    const analysis = analyzePixelData(data, width, height);
    expect(analysis.detectedTheme).toBe('dark');
    expect(analysis.edgeColor).toBe('#14182A');
  });

  it('detects light frame theme and generates distinct match-shot gradient stops', () => {
    const width = 20;
    const height = 20;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        if (y < 4 || x < 2 || x >= width - 2 || y >= height - 2) {
          data[idx] = 248;
          data[idx + 1] = 250;
          data[idx + 2] = 252;
        } else if (x < 10) {
          data[idx] = 99;
          data[idx + 1] = 102;
          data[idx + 2] = 241;
        } else {
          data[idx] = 16;
          data[idx + 1] = 185;
          data[idx + 2] = 129;
        }
        data[idx + 3] = 255;
      }
    }

    const analysis = analyzePixelData(data, width, height);
    expect(analysis.detectedTheme).toBe('light');

    const preset = buildPresetFromPalette(analysis);
    expect(preset.meshBlobs).toHaveLength(4);
    expect(preset.name).toBe('Matched to Shot');
  });
});
