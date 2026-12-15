/**
 * @file Left-Rail Multi-Screen Composition Inspector (`ScreensTray.tsx`)
 *
 * Role in DistriDash Screenshot Beautifier:
 *   Hosts the multi-screen group configuration UI inside `LeftRailContent` when a
 *   multi-screen arrangement is active: layout selector cards (Side by Side, Overlap,
 *   Hero + 2, Cascade, Fan Out, Showcase Grid), variable screen-count stepper, dynamic
 *   layout parameters (spacing/overlap/angle), batch upload, and per-slot swap/clear actions.
 *
 * Architectural Pipeline Position:
 *   Queries layout definitions and resolved parameters from `engine/scene/layouts`
 *   (`activeLayout`, `resolveParams`) and slot slices from `engine/scene/slots`
 *   (`screenCount`, `shownScreens`), delegating mutations to `useStudioStore`.
 *
 * Invariants:
 *   - Subscribes to `assetsVersion` (`void assetsVersion`) so per-slot asset dimensions
 *     refresh immediately after asynchronous `fillGroupSlot` / `importFiles` decoding.
 *   - Renders variable screen-count controls only when `def.max > def.min`.
 *
 * Primary Exports:
 *   - `ScreensTray`: Multi-screen composition inspector component.
 */
import { ArrowLeftRight, ImagePlus, LayoutGrid, Trash2, Upload } from "lucide-react";
import { useRef } from "react";
import { ACTIVE_LAYOUT_ID_LIST, LAYOUT_DESCRIPTORS, SLOT_LIMIT_HINT } from "./screensMeta";
import { activeLayout, resolveParams } from "../../engine/scene/layouts";
import { screenCount, shownScreens } from "../../engine/scene/slots";
import type { LayoutId } from "../../engine/scene/types";
import { getEngineAssetResolver } from "../../state/assets";
import { useStudioStore } from "../../state/store";
import { CandySlider } from "../ui/Controls";

/**
 * Left-rail inspector panel for managing multi-screen layouts, parameters, and slots.
 */
export function ScreensTray() {
  const scene = useStudioStore((s) => s.scene);
  const assetsVersion = useStudioStore((s) => s.assetsVersion);
  const setGroupLayout = useStudioStore((s) => s.setGroupLayout);
  const setGroupCount = useStudioStore((s) => s.setGroupCount);
  const setGroupParam = useStudioStore((s) => s.setGroupParam);
  const fillGroupSlot = useStudioStore((s) => s.fillGroupSlot);
  const swapGroupSlots = useStudioStore((s) => s.swapGroupSlots);
  const clearGroupSlot = useStudioStore((s) => s.clearGroupSlot);
  const importFiles = useStudioStore((s) => s.importFiles);

  const slotInputRef = useRef<HTMLInputElement>(null);
  const batchInputRef = useRef<HTMLInputElement>(null);
  const targetSlotRef = useRef<number>(0);

  const def = activeLayout(scene);
  const activeId: LayoutId = def?.id ?? "side-by-side";
  const count = screenCount(scene);
  const screens = shownScreens(scene);
  const params = def ? resolveParams(def, scene.layout) : null;
  const assets = getEngineAssetResolver();
  // Read assetsVersion so slot dimensions re-render once image assets finish decoding
  void assetsVersion;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-zinc-500 uppercase dark:text-zinc-400">
          <LayoutGrid className="h-3.5 w-3.5 text-indigo-500" />
          Multi-Screen Layout
        </div>
        <button
          type="button"
          onClick={() => batchInputRef.current?.click()}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 hover:text-indigo-500 dark:text-indigo-400"
        >
          <Upload className="h-3 w-3" />
          Add Screens
        </button>
        <input
          ref={batchInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            const list = e.target.files ? Array.from(e.target.files) : [];
            if (list.length) void importFiles(list);
            e.target.value = "";
          }}
        />
      </div>

      {/* Arrangement Cards */}
      <div className="grid grid-cols-2 gap-1.5">
        {ACTIVE_LAYOUT_ID_LIST.map((id) => {
          const meta = LAYOUT_DESCRIPTORS[id];
          const isOn = activeId === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setGroupLayout(id)}
              className={`flex flex-col items-start rounded-xl border px-2.5 py-2 text-left transition ${
                isOn
                  ? "border-indigo-500 bg-indigo-50/60 text-indigo-900 ring-1 ring-indigo-500/25 dark:border-indigo-600 dark:bg-indigo-950/35 dark:text-indigo-200"
                  : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
              }`}
            >
              <span className="text-xs font-semibold">{meta.label}</span>
              <span className="text-[10px] opacity-75">{meta.hint}</span>
            </button>
          );
        })}
      </div>

      {/* Screen Count Switcher when variable */}
      {def && def.max > def.min && (
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
            Screens ({def.min}–{def.max})
          </span>
          <div className="flex items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-50 p-0.5 dark:border-zinc-800 dark:bg-zinc-900">
            {Array.from({ length: def.max - def.min + 1 }, (_, i) => def.min + i).map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setGroupCount(n)}
                className={`min-w-[28px] rounded-md px-2 py-0.5 text-xs font-semibold transition ${
                  count === n
                    ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-50"
                    : "text-zinc-500 hover:text-zinc-800 dark:text-zinc-400"
                }`}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Dynamic Layout Parameters */}
      {def && params && def.params.length > 0 && (
        <div className="space-y-2.5 rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-2.5 dark:border-zinc-800 dark:bg-zinc-900/50">
          {def.params.map((p) => (
            <CandySlider
              key={p.key}
              label={p.label}
              value={params[p.key] ?? p.default}
              min={p.min}
              max={p.max}
              step={p.step}
              unit={p.unit}
              onChange={(v) => setGroupParam(p.key, v)}
            />
          ))}
        </div>
      )}

      {/* Individual Screen Slots */}
      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
            Screen Slots
          </span>
          <span className="text-[10px] text-zinc-400">{SLOT_LIMIT_HINT}</span>
        </div>

        <input
          ref={slotInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void fillGroupSlot(targetSlotRef.current, file);
            e.target.value = "";
          }}
        />

        <div className="space-y-1.5">
          {screens.map((slot, idx) => {
            const asset = slot.assetId ? assets.get(slot.assetId) : undefined;
            return (
              <div
                key={idx}
                className="flex items-center gap-2 rounded-xl border border-zinc-200 bg-white px-2.5 py-1.5 dark:border-zinc-800 dark:bg-zinc-900"
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-zinc-100 text-[11px] font-bold text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                  {idx + 1}
                </span>

                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-medium text-zinc-800 dark:text-zinc-200">
                    {slot.name || (asset ? `Screen ${idx + 1}` : `Empty screen ${idx + 1}`)}
                  </div>
                  <div className="text-[10px] text-zinc-400">
                    {asset ? `${asset.width} × ${asset.height}` : "Click Replace or stage +"}
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  {idx > 0 && (
                    <button
                      type="button"
                      title={`Swap screen ${idx} and ${idx + 1}`}
                      onClick={() => swapGroupSlots(idx - 1, idx)}
                      className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                    >
                      <ArrowLeftRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      targetSlotRef.current = idx;
                      slotInputRef.current?.click();
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2 py-1 text-[10px] font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    <ImagePlus className="h-3 w-3" />
                    {asset ? "Swap" : "Add"}
                  </button>
                  {asset && (
                    <button
                      type="button"
                      title={`Clear screen ${idx + 1}`}
                      onClick={() => clearGroupSlot(idx)}
                      className="rounded-lg p-1 text-zinc-400 hover:text-indigo-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
