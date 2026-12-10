import { describe, expect, it } from 'vitest';
import { isEditableElement, KEYBOARD_SHORTCUTS } from '../shortcuts';

describe('shortcuts guardrails', () => {
  it('defines essential studio shortcuts', () => {
    const keys = KEYBOARD_SHORTCUTS.map((s) => s.keys);
    expect(keys).toContain('⌘V / Ctrl+V');
    expect(keys).toContain('⌘C / Ctrl+C');
    expect(keys).toContain('⌘S / Ctrl+S');
  });

  it('safely handles null target without throwing', () => {
    expect(isEditableElement(null)).toBe(false);
  });
});
