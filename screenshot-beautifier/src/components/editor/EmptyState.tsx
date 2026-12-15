/**
 * @file Studio Empty State & File Picker Utility (`EmptyState.tsx`)
 *
 * Role in DistriDash Screenshot Beautifier:
 *   Renders the zero-content onboarding card inside `StageShell` when no active
 *   screenshot, code snippet, post card, multi-screen layout, or App Store set exists,
 *   and exports the shared imperative file-picker helper used across the editor.
 *
 * Architectural Pipeline Position:
 *   Entry funnel into the studio ingestion pipeline: routes user-selected files into
 *   `useStudioStore.importFiles`, loads bundled sample captures via `loadSample`, or
 *   switches directly into specialized modes (`code`, `post`, `appstore`) via `setMode`.
 *
 * Primary Exports:
 *   - `openFilesPicker`: Imperative multi-file `<input type="file">` launcher.
 *   - `EmptyState`: Landing card with fanned showcase cards, clipboard shortcut,
 *     sample thumbs, mode shortcuts, and client-side privacy badge.
 */
import { useEffect, useState } from "react";
import { Code2, ImagePlus, MessageSquareQuote, ShieldCheck, Smartphone } from "lucide-react";
import { ACCEPT_ATTRIBUTE, ACCEPT_IMAGES } from "../../engine/input/input";
import { useStudioStore } from "../../state/store";

/**
 * Opens an ephemeral browser file picker dialog and forwards non-empty file selections.
 *
 * Shared across `EmptyState`, `LeftRailContent`, and `MotionInspector` so file selection
 * controls stay declarative without mounting hidden inputs in every trigger.
 *
 * @param onFiles - Callback receiving the selected `File[]` array.
 * @param accept - MIME/extension filter string applied to `<input accept>`. Defaults to `ACCEPT_IMAGES`.
 */
export function openFilesPicker(onFiles: (files: File[]) => void, accept = ACCEPT_IMAGES): void {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = accept;
  input.multiple = true;
  input.onchange = () => {
    const list = Array.from(input.files ?? []);
    if (list.length) onFiles(list);
  };
  input.click();
}

/** Bundled one-click demo captures stored under `public/samples/thumbs/`. */
const SAMPLES: readonly {
  id: "sample-dashboard-light" | "sample-mobile-habits" | "sample-terminal-code";
  label: string;
}[] = [
  { id: "sample-dashboard-light", label: "Try dashboard sample" },
  { id: "sample-mobile-habits", label: "Try mobile sample" },
  { id: "sample-terminal-code", label: "Try terminal sample" },
];

/**
 * Studio landing card shown inside `StageShell` whenever the canvas has no content.
 *
 * Softens/scales back automatically when a global file drag (`dragActive`) hovers
 * over the stage, and adapts keyboard paste hints (`⌘` vs `Ctrl`) on the client.
 */
export function EmptyState() {
  const importFiles = useStudioStore((s) => s.importFiles);
  const loadSample = useStudioStore((s) => s.loadSample);
  const setMode = useStudioStore((s) => s.setMode);
  const dragActive = useStudioStore((s) => s.dragActive);
  const importing = useStudioStore((s) => s.importing);

  // Detect platform post-mount so initial SSR/hydration render matches deterministically
  const [isMac, setIsMac] = useState(true);
  useEffect(() => {
    setIsMac(typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform));
  }, []);

  return (
    <div className="empty-wrap">
      <div
        className="paste-card"
        style={{
          opacity: dragActive ? 0.28 : 1,
          transform: dragActive ? "scale(0.97)" : "scale(1)",
          transition: "opacity 160ms, transform 160ms",
        }}
      >
        <div className="fan" aria-hidden="true">
          <div className="f f1">
            <img src="./empty/fan-mint.webp" alt="" width={170} height={117} />
          </div>
          <div className="f f3">
            <img src="./empty/fan-midnight.webp" alt="" width={170} height={117} />
          </div>
          <div className="f f2">
            <img src="./empty/fan-phone.webp" alt="" width={170} height={117} />
          </div>
        </div>

        <h1>Drop a screenshot here</h1>
        <p className="lede">
          Frame, tilt in 3D, redact secrets, and export 4K graphics in seconds.
        </p>

        <div className="keys">
          <kbd className="kbd-lg">{isMac ? "⌘" : "Ctrl"}</kbd>
          <span className="text-lg font-bold" style={{ color: "var(--sc-ink-3)" }}>
            +
          </span>
          <kbd className="kbd-lg">V</kbd>
          <span className="or">
            Paste right from
            <br />
            your clipboard
          </span>
        </div>

        <div className="row">
          <button
            type="button"
            className="btn btn-primary btn-lg"
            disabled={importing}
            onClick={() => openFilesPicker((files) => void importFiles(files), ACCEPT_ATTRIBUTE)}
          >
            <ImagePlus size={16} />
            {importing ? "Loading..." : "Choose image"}
          </button>

          <span className="text-xs font-semibold ml-1" style={{ color: "var(--sc-ink-3)" }}>
            or try:
          </span>

          {SAMPLES.map((sample) => (
            <button
              key={sample.id}
              type="button"
              className="sample-thumb"
              title={sample.label}
              aria-label={sample.label}
              style={{ backgroundImage: `url(./samples/thumbs/${sample.id}.webp)` }}
              onClick={() => void loadSample(sample.id)}
            />
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2 mb-4">
          <button type="button" className="chip soft" onClick={() => setMode("code")}>
            <Code2 size={13} /> Code image
          </button>
          <button type="button" className="chip soft" onClick={() => setMode("post")}>
            <MessageSquareQuote size={13} /> Post card
          </button>
          <button type="button" className="chip soft" onClick={() => setMode("appstore")}>
            <Smartphone size={13} /> App Store set
          </button>
        </div>

        <div className="privacy-pill">
          <ShieldCheck size={14} style={{ color: "var(--sc-success)" }} />
          <span>100% private — your screenshots never leave your browser.</span>
        </div>
      </div>
    </div>
  );
}
