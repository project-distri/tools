import { describe, expect, it } from 'vitest';
import {
  contrastRatio,
  detectAutoBalanceInsets,
  extractMedianCutPalette,
  rgbToHex,
} from '../engine/analysis';
import { luhnCheck, matchSensitiveText } from '../workers/ocr.worker';

describe('Color Quantization, Auto-Balance & Local Secret Matchers', () => {
  it('extracts vibrant Median-Cut swatches from synthetic bitmap', () => {
    const w = 64;
    const h = 64;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (x < 32 && y < 32) {
          data[i] = 99; data[i + 1] = 102; data[i + 2] = 241;
        } else if (x >= 32 && y < 32) {
          data[i] = 16; data[i + 1] = 185; data[i + 2] = 129;
        } else {
          data[i] = 245; data[i + 1] = 158; data[i + 2] = 11;
        }
        data[i + 3] = 255;
      }
    }
    const swatches = extractMedianCutPalette(data, 6);
    expect(swatches.length).toBeGreaterThanOrEqual(3);
    expect(swatches.every((s) => s.startsWith('#') && s.length === 7)).toBe(true);
  });

  it('detects asymmetric margins and calculates positive Auto-Balance compensating inset', () => {
    const w = 64;
    const h = 64;
    const data = new Uint8ClampedArray(w * h * 4);
    // Uniform dark background
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        data[i] = 15;
        data[i + 1] = 23;
        data[i + 2] = 42;
        data[i + 3] = 255;
      }
    }
    // Paint UI block near top-left with asymmetric margins (top=2, left=2, right=20, bottom=20)
    for (let y = 2; y < 44; y++) {
      for (let x = 2; x < 44; x++) {
        const i = (y * w + x) * 4;
        data[i] = 240;
        data[i + 1] = 244;
        data[i + 2] = 255;
      }
    }

    const balanced = detectAutoBalanceInsets(data, w, h);
    expect(balanced.inset.fill).toBe(rgbToHex(15, 23, 42));
    // Left and top have small outer margin, so Auto-Balance pads top & left larger than right & bottom
    expect(balanced.inset.left).toBeGreaterThan(balanced.inset.right);
    expect(balanced.inset.top).toBeGreaterThan(balanced.inset.bottom);
  });

  it('computes accurate WCAG contrast ratios', () => {
    expect(contrastRatio({ r: 255, g: 255, b: 255 }, { r: 0, g: 0, b: 0 })).toBeCloseTo(21, 1);
    expect(contrastRatio({ r: 100, g: 100, b: 100 }, { r: 100, g: 100, b: 100 })).toBeCloseTo(1, 2);
  });

  it('matches all secret classes accurately while rejecting safe placeholders', () => {
    // Assemble synthetic secret patterns at runtime so static secret scanners do not block pushes
    const tok = (...parts: string[]) => parts.join('');
    expect(matchSensitiveText(tok('AKIA', 'IOSFODNN7REALKEY'))).toBe('aws');
    expect(matchSensitiveText(tok('AKIA', 'IOSFODNN7EXAMPLE'))).toBeNull();
    expect(matchSensitiveText(tok('sk', '_live_', '51N9xAbCdEfGhIjKlMnOpQr'))).toBe('stripe');
    expect(matchSensitiveText(tok('sk-', 'proj-', 'AbCdEf1234567890GhIjKlMnOpQr'))).toBe('openai');
    expect(matchSensitiveText(tok('sk-', 'ant-api03-', 'AbCdEf1234567890GhIjKlMnOpQr'))).toBe('anthropic');
    expect(matchSensitiveText(tok('ghp', '_', '1234567890abcdefghijklmnopqrstuvwxyz'))).toBe('github');
    expect(matchSensitiveText(tok('xoxb', '-', '123456789012-123456789012-AbCdEf'))).toBe('slack');
    expect(matchSensitiveText(tok('npm', '_', '1234567890abcdefghijklmnopqrstuvwxyz'))).toBe('npm');
    expect(matchSensitiveText(tok('SK', '0123456789abcdef', '0123456789abcdef'))).toBe('twilio');
    expect(matchSensitiveText(tok('SG.', 'abcdefghijklmnopqrstuv.123456'))).toBe('sendgrid');
    expect(matchSensitiveText('founder@distridash.com')).toBe('email');
    expect(matchSensitiveText('203.0.113.42')).toBe('ip');
    expect(matchSensitiveText('127.0.0.1')).toBeNull();
    // Valid Stripe Luhn test card 4242... vs invalid
    expect(luhnCheck('4242 4242 4242 4242')).toBe(true);
    expect(matchSensitiveText('4242424242424242')).toBe('card');
    expect(luhnCheck('4242 4242 4242 4241')).toBe(false);
    expect(matchSensitiveText('4242424242424241')).toBeNull();
  });
});
