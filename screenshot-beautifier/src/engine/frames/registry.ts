/**
 * Vector Frame Registry & Self-Registration Bootstrap
 *
 * Role in DistriDash Screenshot Beautifier:
 * Maintains the runtime lookup maps pairing vector {@link FrameSpec} presets with their
 * {@link FrameKind} layout/render implementations, while enforcing the reserved `"none"`
 * unframed sentinel ID.
 *
 * Architectural pipeline position:
 * Queried by the layout engine (`computeCardGeometry` in `layout/layout.ts`), the card
 * compositor (`drawCard` in `render/card.ts`), and editor frame-picker UI components.
 * Note that photorealistic PNG hardware mockups (`hw:<id>`) are handled separately by
 * `src/engine/frames/hardware.ts`.
 *
 * Data flow & invariants:
 * - On module evaluation, all built-in {@link BUILTIN_KINDS} and {@link BUILTIN_FRAMES}
 *   are registered automatically so synchronous layout and Web Worker renders require no
 *   explicit initialization step.
 * - `"none"` is strictly reserved to indicate an unframed card and resolves to `null`.
 *
 * Primary exports:
 * {@link registerFrameKind}, {@link registerFrame}, {@link getFrameSpec},
 * {@link ResolvedFrame}, {@link resolveFrame}, {@link listFrames}.
 */
import { BUILTIN_KINDS } from "./kinds";
import { BUILTIN_FRAMES } from "./specs";
import type { FrameKind, FrameSpec } from "./types";

const kinds = new Map<string, FrameKind>();
const specs = new Map<string, FrameSpec>();

/**
 * Register a vector frame family renderer (`window`, `browser`, `device`, `laptop`, `canvas`).
 *
 * @param kind Frame kind implementation keyed by `kind.kind`.
 */
export function registerFrameKind<S extends FrameSpec>(kind: FrameKind<S>): void {
  kinds.set(kind.kind, kind as unknown as FrameKind);
}

/**
 * Register a concrete vector frame preset specification.
 *
 * @param spec Frame specification to store under `spec.id`.
 * @throws {Error} When `spec.id === "none"`, which is reserved for frameless cards.
 */
export function registerFrame(spec: FrameSpec): void {
  if (spec.id === "none") throw new Error('"none" is reserved');
  specs.set(spec.id, spec);
}

/**
 * Look up a registered vector frame specification by ID without resolving its {@link FrameKind}.
 *
 * @param id Frame preset identifier (e.g., `"macos"`, `"browser"`, `"phone"`).
 * @returns Matching {@link FrameSpec}, or `undefined` if not registered.
 */
export function getFrameSpec(id: string): FrameSpec | undefined {
  return specs.get(id);
}

/** Pair of a registered {@link FrameSpec} and its matching {@link FrameKind} renderer. */
export interface ResolvedFrame {
  /** Concrete dimensions, flags, and theme tokens for the requested frame ID. */
  spec: FrameSpec;
  /** Behavioral layout and Canvas 2D drawing implementation for `spec.kind`. */
  kind: FrameKind;
}

/**
 * Resolve a vector frame preset ID into both its {@link FrameSpec} and {@link FrameKind}.
 * Returns `null` for `"none"`, unknown IDs, or hardware mockup IDs (`hw:*`).
 *
 * @param id Frame identifier from `scene.card.frame.id`.
 * @returns Resolved `{ spec, kind }` pair, or `null` when frameless or unregistered.
 */
export function resolveFrame(id: string): ResolvedFrame | null {
  if (id === "none") return null;
  const spec = specs.get(id);
  if (!spec) return null;
  const kind = kinds.get(spec.kind);
  if (!kind) return null;
  return { spec, kind };
}

/**
 * Return lightweight metadata for all registered vector frames in registration order.
 *
 * @returns Array of `{ id, label, kind }` descriptors for UI pickers.
 */
export function listFrames(): { id: string; label: string; kind: FrameSpec["kind"] }[] {
  return [...specs.values()].map((s) => ({ id: s.id, label: s.label, kind: s.kind }));
}

// Auto-register built-in frame kinds and presets on module load so workers and tests
// can call `resolveFrame` synchronously without an explicit init step.
for (const k of BUILTIN_KINDS) registerFrameKind(k as FrameKind<never>);
for (const s of BUILTIN_FRAMES) registerFrame(s);
