/**
 * Metadata descriptors for Left-Rail Multi-Screen Tray (keeps screens list UI concise).
 */
import type { LayoutId } from "../../engine/scene/types";

export const ACTIVE_LAYOUT_ID_LIST: readonly Exclude<LayoutId, "single">[] = [
  "side-by-side",
  "overlap",
  "hero",
  "cascade",
  "fan",
  "grid",
];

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

export const SLOT_LIMIT_HINT = "Drag cards on stage to swap";
