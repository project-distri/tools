/**
 * @module LayersPanel
 * Ordered annotation layer stack inspector inside `RightInspector`'s `'layers'` tab.
 *
 * Role in app pipeline:
 * - Lists all `doc.layers` annotations (`arrow`, `spotlight`, `redact`, `text`, `loupe`,
 *   `rect`, `ellipse`, `step-badge`, `image`) with controls for selection, z-order
 *   reordering (buttons and HTML5 drag-and-drop), `zPlacement` (`below` vs `above` the
 *   mockup frame), visibility, locking, duplication, and deletion.
 *
 * Critical Invariants & Gotchas:
 * - Paint order vs UI order: `renderer2d` paints `doc.layers` from index `0` (bottom) to
 *   `length - 1` (top). `displayRows` reverses the list so the top-most painted layer
 *   appears first in the panel while storing the original `arrayIdx` for `reorderLayers`,
 *   meaning "Move Up" visually (`arrayIdx + 1`) advances the layer toward the front.
 * - `spotlight`, `redact`, and `loupe` types are excluded from `supportsBehindFrame` because
 *   dimmers, privacy redactions, and zoom loupes only make visual sense composited on top
 *   of the screenshot frame.
 * - `deleteSelectedLayers` in `store.ts` skips locked layers; the row delete button is also
 *   explicitly disabled when `layer.locked` is true to prevent confusing selection side effects.
 */
import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Eye,
  EyeOff,
  Layers,
  Lock,
  Trash2,
  Unlock,
} from 'lucide-react';
import { useStudioStore } from '../../state/store';

/**
 * Layer stack panel allowing users to reorder, lock, hide, tuck behind frame, duplicate, or delete annotations.
 */
export function LayersPanel() {
  const layers = useStudioStore((s) => s.layers);
  const selectedIds = useStudioStore((s) => s.ui.selectedLayerIds);
  const selectLayer = useStudioStore((s) => s.selectLayer);
  const updateLayer = useStudioStore((s) => s.updateLayer);
  const reorderLayers = useStudioStore((s) => s.reorderLayers);
  const duplicateLayer = useStudioStore((s) => s.duplicateLayer);
  const deleteSelectedLayers = useStudioStore((s) => s.deleteSelectedLayers);
  // Tracks the underlying `doc.layers` array index being dragged during HTML5 DnD reordering.
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  // Display top-most painted layer first (reversed order relative to array paint order)
  const displayRows = layers
    .map((layer, arrayIdx) => ({ layer, arrayIdx }))
    .reverse();

  return (
    <div className="space-y-2">
      {/* Header & bulk multi-selection delete action */}
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
          Ordered Layers ({layers.length})
        </span>
        {selectedIds.length > 0 && (
          <button
            type="button"
            onClick={deleteSelectedLayers}
            className="text-[11px] font-medium hover:underline"
            style={{ color: 'var(--status-danger)' }}
          >
            Delete Selected
          </button>
        )}
      </div>

      {displayRows.length === 0 ? (
        <div
          className="rounded-lg border border-dashed p-4 text-center text-xs"
          style={{
            borderColor: 'var(--border-hairline)',
            color: 'var(--text-muted)',
          }}
        >
          No annotation layers yet. Pick a tool from the bottom dock (Arrow, Spotlight, Redact, Text, Loupe).
        </div>
      ) : (
        <div className="space-y-1">
          {displayRows.map(({ layer, arrayIdx }) => {
            const selected = selectedIds.includes(layer.id);
            // Only vector/text/logo callouts can tuck underneath the framed screenshot; privacy/dimmer/loupe stay above.
            const supportsBehindFrame =
              layer.type === 'arrow' ||
              layer.type === 'text' ||
              layer.type === 'callout' ||
              layer.type === 'highlighter' ||
              layer.type === 'pen' ||
              layer.type === 'rect' ||
              layer.type === 'ellipse' ||
              layer.type === 'step-badge' ||
              layer.type === 'image';

            return (
              <div
                key={layer.id}
                draggable
                onDragStart={() => setDragIdx(arrayIdx)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragIdx !== null && dragIdx !== arrayIdx) {
                    reorderLayers(dragIdx, arrayIdx);
                  }
                  setDragIdx(null);
                }}
                onClick={(e) => selectLayer(layer.id, e.shiftKey || e.metaKey || e.ctrlKey)}
                className="flex cursor-pointer items-center justify-between gap-1.5 rounded-lg px-2 py-1.5 text-xs transition"
                style={{
                  backgroundColor: selected ? 'var(--surface-raised)' : 'var(--surface-canvas)',
                  border: `1px solid ${selected ? 'var(--accent-primary)' : 'var(--border-hairline)'}`,
                  color: layer.visible ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate font-medium">{layer.name}</span>
                    {supportsBehindFrame && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          updateLayer(layer.id, {
                            zPlacement: layer.zPlacement === 'below' ? 'above' : 'below',
                          });
                        }}
                        title="Toggle Above vs Below mockup frame"
                        className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 font-mono text-[9px] uppercase"
                        style={{
                          backgroundColor:
                            layer.zPlacement === 'below'
                              ? 'var(--accent-primary)'
                              : 'var(--surface-panel)',
                          color:
                            layer.zPlacement === 'below'
                              ? 'var(--accent-foreground)'
                              : 'var(--text-muted)',
                        }}
                      >
                        <Layers className="h-2.5 w-2.5" />
                        {layer.zPlacement === 'below' ? 'Behind' : 'Top'}
                      </button>
                    )}
                  </div>
                </div>

                {/* Per-row action icons stop click propagation so toggling visibility/lock doesn't alter multi-selection */}
                <div className="flex shrink-0 items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    disabled={arrayIdx >= layers.length - 1}
                    onClick={() => reorderLayers(arrayIdx, arrayIdx + 1)}
                    title="Move Up"
                    className="rounded p-1 disabled:opacity-30"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <ArrowUp className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    disabled={arrayIdx <= 0}
                    onClick={() => reorderLayers(arrayIdx, arrayIdx - 1)}
                    title="Move Down"
                    className="rounded p-1 disabled:opacity-30"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <ArrowDown className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => updateLayer(layer.id, { visible: !layer.visible })}
                    title={layer.visible ? 'Hide' : 'Show'}
                    className="rounded p-1"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {layer.visible ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => updateLayer(layer.id, { locked: !layer.locked })}
                    title={layer.locked ? 'Unlock' : 'Lock'}
                    className="rounded p-1"
                    style={{ color: layer.locked ? 'var(--accent-primary)' : 'var(--text-secondary)' }}
                  >
                    {layer.locked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => duplicateLayer(layer.id)}
                    title="Duplicate"
                    className="rounded p-1"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <Copy className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    disabled={layer.locked}
                    onClick={() => {
                      selectLayer(layer.id, false);
                      deleteSelectedLayers();
                    }}
                    title="Delete"
                    className="rounded p-1 disabled:opacity-30"
                    style={{ color: 'var(--status-danger)' }}
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
