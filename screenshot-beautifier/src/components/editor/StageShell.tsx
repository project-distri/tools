/**
 * Center Dotted Workbench Stage
 * Renders EmptyState until media or mode content exists, hosts zoom/pan viewport,
 * drag-and-drop overlay veil, and a clean live composition preview before Step 2's
 * full Canvas 2D + Inverse-Homography renderer mounts.
 */
import { Minus, Plus } from "lucide-react";
import { getLoadedAsset } from "../../state/assets";
import { useStudioStore } from "../../state/store";
import { EmptyState } from "./EmptyState";

function resolveFillCss(sceneBg: ReturnType<typeof useStudioStore.getState>["scene"]["background"]["fill"]): string {
  switch (sceneBg.kind) {
    case "solid":
      return sceneBg.color;
    case "linear": {
      const stops = sceneBg.stops
        .map((s) => `${s.color} ${Math.round(s.offset * 100)}%`)
        .join(", ");
      return `linear-gradient(${sceneBg.angle}deg, ${stops})`;
    }
    case "css":
      return sceneBg.value;
    case "none":
      return "transparent";
    default:
      return "linear-gradient(135deg, #ffb38a 0%, #ff6f91 100%)";
  }
}

const SHADOW_CSS: Record<string, string> = {
  none: "none",
  hug: "0 2px 6px rgba(42,20,8,0.16), 0 0 0 1px rgba(42,20,8,0.08)",
  soft: "0 14px 36px -6px rgba(42,20,8,0.24), 0 4px 10px -2px rgba(42,20,8,0.14)",
  float: "0 28px 65px -12px rgba(42,20,8,0.34), 0 10px 24px -6px rgba(42,20,8,0.18)",
  dramatic: "0 42px 96px -14px rgba(10,6,4,0.48), 0 16px 32px -8px rgba(10,6,4,0.26)",
};

export function StageShell() {
  const scene = useStudioStore((s) => s.scene);
  const zoom = useStudioStore((s) => s.zoom);
  const stepZoom = useStudioStore((s) => s.stepZoom);
  const resetView = useStudioStore((s) => s.resetView);
  const dragActive = useStudioStore((s) => s.dragActive);

  // Subscribe to assetsVersion so preview updates immediately upon image decode.
  useStudioStore((s) => s.assetsVersion);

  const asset =
    scene.content.kind === "image" && scene.content.assetId
      ? getLoadedAsset(scene.content.assetId)
      : undefined;

  const hasContent = Boolean(asset) || scene.content.kind !== "image";
  const effectiveZoom = zoom === "fit" ? 1 : zoom;

  const f = scene.card.filters;
  const filterCss = [
    `brightness(${f.brightness}%)`,
    `contrast(${f.contrast}%)`,
    `saturate(${f.saturate}%)`,
    f.blur > 0 ? `blur(${f.blur}px)` : "",
  ]
    .filter(Boolean)
    .join(" ");

  const hasChrome =
    scene.card.frame.id === "macos" || scene.card.frame.id === "browser";

  return (
    <main className="studio-stage" aria-label="Canvas workbench">
      {dragActive && (
        <div className="drop-veil" role="status">
          <div className="msg">Drop screenshot to frame it</div>
        </div>
      )}

      {!hasContent ? (
        <EmptyState />
      ) : (
        <div className="w-full h-full flex items-center justify-center p-8 overflow-auto">
          <div
            data-testid="stage-composition-preview"
            style={{
              background: resolveFillCss(scene.background.fill),
              padding: `${Math.round(scene.canvas.padding * 0.6)}px`,
              borderRadius: `${scene.canvas.borderRadius ?? 0}px`,
              transform: `scale(${effectiveZoom})`,
              transformOrigin: "center center",
              boxShadow: "var(--sc-shadow-float)",
              transition: "padding 120ms ease, border-radius 120ms ease",
              maxWidth: "880px",
            }}
          >
            <div
              style={{
                borderRadius: `${scene.card.radius}px`,
                overflow: "hidden",
                boxShadow: SHADOW_CSS[scene.card.shadow.preset] ?? SHADOW_CSS.soft,
                border:
                  scene.card.border.width > 0
                    ? `${scene.card.border.width}px solid ${scene.card.border.color}`
                    : undefined,
                transform: `perspective(1200px) scale(${scene.card.transform.scale}) rotateX(${scene.card.tilt.rotateX}deg) rotateY(${scene.card.tilt.rotateY}deg) rotateZ(${scene.card.tilt.rotateZ}deg)`,
                transformOrigin: "center center",
                background: hasChrome ? "#f7f5f3" : "transparent",
              }}
            >
              {hasChrome && (
                <div
                  className="flex items-center gap-2 px-3 py-2 border-b"
                  style={{
                    background: "linear-gradient(180deg, #f7f5f3 0%, #ece9e6 100%)",
                    borderColor: "rgba(0,0,0,0.08)",
                  }}
                >
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#F96057] inline-block" />
                    <span className="w-2.5 h-2.5 rounded-full bg-[#F8BE3B] inline-block" />
                    <span className="w-2.5 h-2.5 rounded-full bg-[#3AC553] inline-block" />
                  </div>
                  <div className="flex-1 text-center text-[11px] font-medium truncate text-[#57524d]">
                    {scene.card.frame.id === "browser"
                      ? scene.card.frame.url || "distridash.com"
                      : scene.card.frame.title || "Screenshot Preview"}
                  </div>
                </div>
              )}

              {asset && (
                <img
                  src={asset.objectUrl}
                  alt={asset.name}
                  draggable={false}
                  style={{
                    display: "block",
                    maxWidth: "680px",
                    maxHeight: "52vh",
                    width: "auto",
                    height: "auto",
                    filter: filterCss,
                  }}
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Bottom-Right Zoom Pill */}
      {hasContent && (
        <div className="zoom-pill" aria-label="Canvas zoom controls">
          <button
            type="button"
            className="icon-btn sm"
            onClick={() => stepZoom(-0.15, effectiveZoom)}
            aria-label="Zoom out"
          >
            <Minus size={14} />
          </button>
          <button
            type="button"
            className="mono px-2 h-7 rounded-lg hover:bg-black/5"
            onClick={resetView}
            title="Reset to Fit"
          >
            {zoom === "fit" ? "Fit" : `${Math.round(effectiveZoom * 100)}%`}
          </button>
          <button
            type="button"
            className="icon-btn sm"
            onClick={() => stepZoom(0.15, effectiveZoom)}
            aria-label="Zoom in"
          >
            <Plus size={14} />
          </button>
        </div>
      )}
    </main>
  );
}
