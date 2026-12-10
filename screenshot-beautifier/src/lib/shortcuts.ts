export interface ShortcutDescriptor {
  keys: string;
  description: string;
}

export const KEYBOARD_SHORTCUTS: ShortcutDescriptor[] = [
  { keys: '⌘V / Ctrl+V', description: 'Paste screenshot anywhere in studio' },
  { keys: '⌘C / Ctrl+C', description: 'Copy beautified PNG to clipboard' },
  { keys: '⌘S / Ctrl+S', description: 'Download active format & scale' },
  { keys: 'V / A / B', description: 'Switch tool: Select, Arrow, Blur' },
  { keys: 'S', description: 'Shuffle curated gradient preset' },
  { keys: '⌘Z / ⌘⇧Z', description: 'Undo / Redo up to 30 steps' },
  { keys: 'Backspace / Del', description: 'Delete selected arrow or blur' },
  { keys: 'Arrow Keys', description: 'Nudge selected item (Shift = 10px)' },
  { keys: 'Esc', description: 'Deselect / exit crop / close modal' },
  { keys: '?', description: 'Toggle shortcuts reference' },
];

export function isEditableElement(target: EventTarget | null): boolean {
  if (!target || typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    const input = target as HTMLInputElement;
    if (tag === 'input' && input.type === 'range') {
      return false;
    }
    return true;
  }
  if (target.isContentEditable) {
    return true;
  }
  return false;
}
