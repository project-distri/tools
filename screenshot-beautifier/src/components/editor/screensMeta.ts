/**
 * @file Multi-Screen Layout UI Metadata (`screensMeta.ts`)
 *
 * Role in DistriDash Screenshot Beautifier:
 *   Supplies display ordering, labels, and descriptive hints for multi-screen group
 *   arrangements rendered inside `ScreensTray` when `multi` mode or a group layout is active.
 *
 * Architectural Pipeline Position:
 *   Decouples UI copy from the geometric arrangement math in `engine/layout/group`
 *   and `engine/scene/layouts`, consuming `LayoutId` from `engine/scene/types`.
 *
 * Primary Exports:
 *   - `ACTIVE_LAYOUT_ID_LIST`: Ordered list of multi-screen arrangement IDs.
 *   - `LAYOUT_DESCRIPTORS`: Human-readable titles and short hints per arrangement ID.
 *   - `SLOT_LIMIT_HINT`: Helper caption displayed beside the screen slots list.
 */
import type { LayoutId } from "../../engine/scene/types";

/** Ordered multi-screen layout IDs exposed as selectable arrangement cards in `ScreensTray`. */
export const ACTIVE_LAYOUT_ID_LIST: readonly Exclude<LayoutId, "single">[] = [
  "side-by-side",
  "overlap",
  "hero",
  "cascade",
  "fan",
  "grid",
];

/** Display title and short capability hint for each multi-screen arrangement preset. */
export const LAYOUT_DESCRIPTORS: Record<
  Exclude<LayoutId, "single">,
  { label: string; hint: string }
> = {
  "side-by-side": { label: "Side by Side", hint: "2–3 balanced screens" },
  overlap: { label: "Overlap", hint: "Dual angled windows" },
  hero: { label: "Hero + 2", hint: "Lead screen flanked" },
  cascade: { label: "Cascade", hint: "Diagonal deck stack" },
  fan: { label: "Fan Out", hint: "Angled card spread" },
  grid: { label: "Showcase Grid", hint: "4–6 screen tiles" },
};

/** Helper instruction displayed in the Screen Slots section header. */
export const SLOT_LIMIT_HINT = "Drag cards on stage to swap";
