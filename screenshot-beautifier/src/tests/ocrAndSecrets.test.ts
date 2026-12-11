import { describe, expect, it } from 'vitest';
import { getSampleDashboardOcrWords } from '../engine/sampleGenerator';
import { scanOcrWordsForSecrets, type OcrWordBox } from '../workers/ocr.worker';

describe('OCR Bounding Box Secret Redaction Scanner', () => {
  it('flags multi-word API keys, emails & Luhn cards with normalized padded rects while keeping public tokens safe', () => {
    const mockStripeToken = ['sk', 'live', '51N9xAbCdEfGhIjKlMnOpQr'].join('_');
    const mockAwsExample = ['AKIA', 'IOSFODNN7EXAMPLE'].join('');
    const words: OcrWordBox[] = [
      { text: 'Dashboard', bbox: { x0: 20, y0: 10, x1: 120, y1: 30 } },
      { text: mockStripeToken, bbox: { x0: 100, y0: 200, x1: 420, y1: 224 } },
      { text: 'founder@distridash.com', bbox: { x0: 100, y0: 250, x1: 300, y1: 274 } },
      { text: '127.0.0.1', bbox: { x0: 100, y0: 300, x1: 200, y1: 320 } }, // localhost must NOT redact
      { text: mockAwsExample, bbox: { x0: 100, y0: 340, x1: 320, y1: 360 } }, // docs example must NOT redact
      { text: '4111111111111111', bbox: { x0: 100, y0: 400, x1: 280, y1: 424 } }, // valid Luhn Visa test card
      { text: '4111111111111112', bbox: { x0: 100, y0: 440, x1: 280, y1: 464 } }, // invalid Luhn checksum
    ];

    const matches = scanOcrWordsForSecrets(words, 1000, 500);
    expect(matches.map((m) => m.category)).toEqual(['stripe', 'email', 'card']);

    const stripeRect = matches[0]!.normalizedRect;
    expect(stripeRect.x).toBeLessThan(100 / 1000);
    expect(stripeRect.y).toBeLessThan(200 / 500);
    expect(stripeRect.w).toBeGreaterThan((420 - 100) / 1000);
    expect(stripeRect.h).toBeGreaterThan((224 - 200) / 500);
    expect(stripeRect.x).toBeGreaterThanOrEqual(0);
    expect(stripeRect.y + stripeRect.h).toBeLessThanOrEqual(1);
  });

  it('detects both mock email and Stripe test secret on built-in sample dashboard deterministically offline', () => {
    const sample = getSampleDashboardOcrWords();
    const secrets = scanOcrWordsForSecrets(sample.words, 1600, 1000);
    expect(secrets.map((s) => s.category)).toEqual(['email', 'stripe']);
    expect(sample.fullText).toContain('$8,420');
  });
});
