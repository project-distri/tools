/**
 * @module BlueprintModal
 *
 * Role in app pipeline:
 *   Modal selector allowing creators to replace the current slide sequence with proven
 *   multi-slide storytelling frameworks (`DECK_BLUEPRINTS` from `presets/starterDeck`).
 *   Each blueprint supports two initialization modes: blank wireframe skeletons or
 *   guided draft prompts containing fill-in-the-blank copy suggestions.
 *
 * Inputs / Outputs:
 *   - Reads `ui.blueprintModalOpen` from `useCarouselStore`.
 *   - Dispatches `applyBlueprint(bp.buildSlides(prefillPrompts))` and closes the modal.
 *
 * Critical Invariants & Gotchas:
 *   - `applyBlueprint` replaces `deck.slides` as a single Zundo temporal snapshot, so users can
 *     revert an accidental blueprint overwrite with `Cmd/Ctrl+Z`.
 */

import { BookOpen, X } from 'lucide-react';
import { DECK_BLUEPRINTS } from '../../presets/starterDeck';
import { useCarouselStore } from '../../state/store';

/**
 * Modal dialog presenting pre-architected multi-slide carousel story structures.
 */
export function BlueprintModal() {
  const open = useCarouselStore((s) => s.ui.blueprintModalOpen);
  const applyBlueprint = useCarouselStore((s) => s.applyBlueprint);
  const setUi = useCarouselStore((s) => s.setUi);

  if (!open) return null;

  /**
   * Instantiates the chosen blueprint's slide array (either blank wireframes or prefilled
   * writing prompts) and replaces the active deck's slide list before dismissing.
   */
  const handleLoad = (bpId: string, prefillPrompts: boolean) => {
    const bp = DECK_BLUEPRINTS.find((b) => b.id === bpId);
    if (!bp) return;
    applyBlueprint(bp.buildSlides(prefillPrompts));
    setUi({ blueprintModalOpen: false });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs">
      <div className="w-full max-w-xl rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            <div>
              <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                Carousel Structure Blueprints
              </h2>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Load a proven multi-slide sequence as clean wireframes or editable draft prompts.
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label="Close blueprints modal"
            onClick={() => setUi({ blueprintModalOpen: false })}
            className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-2.5">
          {DECK_BLUEPRINTS.map((bp) => (
            <div
              key={bp.id}
              className="flex flex-col justify-between gap-3 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 sm:flex-row sm:items-center dark:border-zinc-800 dark:bg-zinc-950/60"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                    {bp.name}
                  </span>
                  <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300">
                    {bp.badge}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                  {bp.description}
                </p>
              </div>

              {/* Dual load actions: empty wireframe structure vs prefilled fill-in-the-blank draft */}
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleLoad(bp.id, false)}
                  className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  Clean Skeleton
                </button>
                <button
                  type="button"
                  onClick={() => handleLoad(bp.id, true)}
                  className="rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-indigo-700"
                >
                  Guided Draft
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
