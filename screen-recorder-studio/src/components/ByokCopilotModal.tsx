/**
 * @module components/ByokCopilotModal
 *
 * Compact modal allowing founders to run zero-key deterministic timeline commands OR
 * bring their own OpenAI / Anthropic / Gemini API key cleanly in-browser (`Ctrl/Cmd+Z` undoable).
 */
import { Bot, Sparkles, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  executeByokOperations,
  runByokPrompt,
  type ByokProvider,
} from "../ai/byokAssistant";
import type { StudioProject } from "../schema/project";

interface ByokCopilotModalProps {
  open: boolean;
  project: StudioProject;
  playheadMs: number;
  totalDurationMs: number;
  onClose: () => void;
  onCommitTimelineEdit: (mutator: (draft: StudioProject["timeline"]) => void) => void;
  onNotify: (message: string, tone?: "info" | "success" | "warning") => void;
}

/** Modal dialog for configuring client-side Ollama/BYOK keys and reviewing proposed AI timeline edits. */
export function ByokCopilotModal({
  open,
  project,
  playheadMs,
  totalDurationMs,
  onClose,
  onCommitTimelineEdit,
  onNotify,
}: ByokCopilotModalProps) {
  const [provider, setProvider] = useState<ByokProvider>("local");
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState("");
  const [prompt, setPrompt] = useState("zoom 2x at playhead, enable noise cleanup & normalize audio");
  const [running, setRunning] = useState(false);
  const [lastLog, setLastLog] = useState<string[]>([]);
  const abortControllerRef = useRef<AbortController | null>(null);
  const openRef = useRef(open);
  openRef.current = open;

  useEffect(() => {
    if (!open) {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      return undefined;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        abortControllerRef.current?.abort();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose, open]);

  useEffect(
    () => () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    },
    []
  );

  if (!open) return null;

  const handleRun = async () => {
    if (!prompt.trim() || running) return;
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setRunning(true);
    try {
      const res = await runByokPrompt({
        provider,
        apiKey,
        model,
        prompt,
        project,
        playheadMs,
        totalDurationMs,
        signal: controller.signal,
      });
      if (controller.signal.aborted || !openRef.current) return;
      if (res.operations.length === 0) {
        setLastLog([res.summary]);
        onNotify(res.summary, "info");
        return;
      }
      let executed: string[] = [];
      onCommitTimelineEdit((draft) => {
        executed = executeByokOperations(draft, res.operations, totalDurationMs);
      });
      setLastLog(executed.length > 0 ? executed : [res.summary]);
      onNotify(
        `Applied ${executed.length || res.operations.length} AI edit${executed.length === 1 ? "" : "s"} (Ctrl+Z to undo).`,
        "success"
      );
    } catch (err) {
      const aborted =
        controller.signal.aborted ||
        (err instanceof DOMException && err.name === "AbortError") ||
        (err as { name?: string })?.name === "AbortError";
      if (aborted) return;
      const msg = err instanceof Error ? err.message : "BYOK request failed";
      setLastLog([msg]);
      onNotify(msg, "warning");
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
        setRunning(false);
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="AI Timeline Copilot"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="rs-surface max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl p-4 space-y-3"
        style={{ boxShadow: "var(--rs-shadow-float)" }}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Bot size={16} style={{ color: "var(--rs-accent-text)" }} />
            <h2 className="text-sm font-semibold">AI Timeline Copilot (Zero-Key or BYOK)</h2>
          </div>
          <button type="button" onClick={onClose} className="rs-icon-btn" aria-label="Close AI Copilot">
            <X size={15} />
          </button>
        </div>

        <p className="text-[11px]" style={{ color: "var(--rs-ink-3)" }}>
          Keys never touch a server — requests go directly from your browser to your provider or
          execute locally offline with zero key.
        </p>

        <div className="grid grid-cols-4 gap-1">
          {(
            [
              ["local", "Local (Free)"],
              ["openai", "OpenAI"],
              ["anthropic", "Claude"],
              ["gemini", "Gemini"],
            ] as readonly [ByokProvider, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setProvider(id)}
              className="rounded-lg py-1.5 text-[11px] font-medium"
              style={{
                background: provider === id ? "var(--rs-accent)" : "var(--rs-surface)",
                color: provider === id ? "#fff" : "var(--rs-ink-2)",
                border: "1px solid var(--rs-border)",
              }}
            >
              {label}
            </button>
          ))}
        </div>

        {provider !== "local" && (
          <div className="grid grid-cols-2 gap-2">
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={`Paste ${provider} API key (session only)`}
              className="rounded-lg px-2.5 py-1.5 text-xs"
              style={{
                background: "var(--rs-well)",
                color: "var(--rs-ink)",
                border: "1px solid var(--rs-border)",
              }}
            />
            <input
              type="text"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder="Optional model override"
              className="rounded-lg px-2.5 py-1.5 text-xs"
              style={{
                background: "var(--rs-well)",
                color: "var(--rs-ink)",
                border: "1px solid var(--rs-border)",
              }}
            />
          </div>
        )}

        <textarea
          rows={3}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder='Try: "zoom 2x at 4s, set speed 1.25x, aspect 9:16, remove filler words"'
          className="w-full resize-none rounded-xl px-3 py-2 text-xs"
          style={{
            background: "var(--rs-well)",
            color: "var(--rs-ink)",
            border: "1px solid var(--rs-border)",
          }}
        />

        {lastLog.length > 0 && (
          <div
            className="rounded-lg border p-2 text-[11px] space-y-0.5"
            style={{ background: "var(--rs-surface)", borderColor: "var(--rs-border)" }}
          >
            {lastLog.map((line, i) => (
              <div key={i}>• {line}</div>
            ))}
          </div>
        )}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rs-btn-ghost text-xs">
            Close
          </button>
          <button
            type="button"
            disabled={running}
            onClick={() => void handleRun()}
            className="rs-btn-primary text-xs"
          >
            <Sparkles size={13} />
            <span>{running ? "Applying..." : "Run Timeline Edits"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
