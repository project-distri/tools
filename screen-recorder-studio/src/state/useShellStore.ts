/**
 * @module state/useShellStore
 *
 * Volatile UI shell state store (Zustand) managing layout tabs, pre-flight capture
 * configuration, active Studio inspector section, timeline viewport expansion/zoom,
 * active color theme (`dark` | `light`), modal dialogs, and transient toast alerts.
 * Persisted document history lives separately in `store/useProjectStore.ts`.
 */
import { create } from "zustand";
import type { ThemeMode } from "../lib/embed";

/** Top-level workspace mode tabs rendered in `Header`. */
export type WorkspaceTab = "record" | "studio" | "projects";
/** Capture pipeline topology: split multi-track raw capture vs live canvas compositing. */
export type CaptureTopology = "studio" | "instant";
/** Preferred surface mode selector pre-configured before launching `getDisplayMedia`. */
export type CaptureSourceTarget = "screen" | "window" | "tab" | "still";
/** Active inspector tab inside the Studio Left Control Rail (`audio` & `captions` share the Audio & CC workflow). */
export type EditorInspectorSection =
  | "scene"
  | "zoom"
  | "cursor"
  | "webcam"
  | "masks"
  | "captions"
  | "audio";

/** Transient non-blocking banner notification displayed in `<App />`. */
export interface StudioToast {
  id: string;
  message: string;
  tone?: "info" | "success" | "warning";
}

interface ShellState {
  projectTitle: string;
  workspaceTab: WorkspaceTab;
  captureTopology: CaptureTopology;
  captureSourceTarget: CaptureSourceTarget;
  micEnabled: boolean;
  systemAudioEnabled: boolean;
  cameraEnabled: boolean;
  cameraShape: "circle" | "squircle" | "rect";
  countdownDelay: 0 | 3 | 5;
  teleprompterOpen: boolean;

  inspectorSection: EditorInspectorSection;
  advancedSections: Partial<Record<EditorInspectorSection, boolean>>;
  aspectRatio: "16:9" | "9:16" | "1:1" | "4:5";
  timelineExpanded: boolean;
  timelineZoomLevel: number;

  theme: ThemeMode;
  pwaModalOpen: boolean;
  exportModalOpen: boolean;
  toasts: StudioToast[];

  renameProject: (title: string) => void;
  setWorkspaceTab: (tab: WorkspaceTab) => void;
  setCaptureTopology: (topology: CaptureTopology) => void;
  setCaptureSourceTarget: (target: CaptureSourceTarget) => void;
  toggleMic: () => void;
  toggleSystemAudio: () => void;
  toggleCamera: () => void;
  setCameraShape: (shape: "circle" | "squircle" | "rect") => void;
  cycleCountdownDelay: () => void;
  toggleTeleprompter: () => void;

  setInspectorSection: (section: EditorInspectorSection) => void;
  toggleAdvancedSection: (section: EditorInspectorSection) => void;
  setAspectRatio: (ratio: "16:9" | "9:16" | "1:1" | "4:5") => void;
  toggleTimelineExpanded: () => void;
  setTimelineZoomLevel: (level: number) => void;

  setTheme: (theme: ThemeMode) => void;
  setPwaModalOpen: (open: boolean) => void;
  setExportModalOpen: (open: boolean) => void;
  pushToast: (message: string, tone?: StudioToast["tone"]) => void;
  dismissToast: (id: string) => void;
}

const THEME_STORAGE_KEY = "distri-studio-theme";

/** Resolves initial UI theme from pre-hydrated DOM `<html data-theme>` attribute or `localStorage`. */
function resolveInitialTheme(): ThemeMode {
  if (typeof document !== "undefined") {
    const attr = document.documentElement.getAttribute("data-theme");
    if (attr === "dark" || attr === "light") return attr;
  }
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "dark" || saved === "light") return saved;
  } catch {
    // Ignore storage restriction
  }
  return "dark";
}

/** Applies the selected theme onto `document.documentElement` and persists to `localStorage`. */
export function applyDocumentTheme(theme: ThemeMode): void {
  if (typeof document === "undefined") return;
  document.documentElement.setAttribute("data-theme", theme);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage restriction
  }
}

/** Zustand store hook for volatile Screen Studio workspace shell controls. */
export const useShellStore = create<ShellState>((set, get) => ({
  projectTitle: "Product Launch Demo",
  workspaceTab: "record",
  captureTopology: "studio",
  captureSourceTarget: "screen",
  micEnabled: true,
  systemAudioEnabled: true,
  cameraEnabled: false,
  cameraShape: "squircle",
  countdownDelay: 3,
  teleprompterOpen: false,

  inspectorSection: "scene",
  advancedSections: {},
  aspectRatio: "16:9",
  timelineExpanded: false,
  timelineZoomLevel: 50,

  theme: resolveInitialTheme(),
  pwaModalOpen: false,
  exportModalOpen: false,
  toasts: [],

  renameProject: (title) => {
    const trimmed = title.trim();
    if (trimmed) set({ projectTitle: trimmed });
  },
  setWorkspaceTab: (workspaceTab) => set({ workspaceTab }),
  setCaptureTopology: (captureTopology) => set({ captureTopology }),
  setCaptureSourceTarget: (captureSourceTarget) => set({ captureSourceTarget }),
  toggleMic: () => set((s) => ({ micEnabled: !s.micEnabled })),
  toggleSystemAudio: () => set((s) => ({ systemAudioEnabled: !s.systemAudioEnabled })),
  toggleCamera: () => set((s) => ({ cameraEnabled: !s.cameraEnabled })),
  setCameraShape: (cameraShape) => set({ cameraShape }),
  cycleCountdownDelay: () =>
    set((s) => ({
      countdownDelay: s.countdownDelay === 0 ? 3 : s.countdownDelay === 3 ? 5 : 0,
    })),
  toggleTeleprompter: () => set((s) => ({ teleprompterOpen: !s.teleprompterOpen })),

  setInspectorSection: (inspectorSection) => set({ inspectorSection }),
  toggleAdvancedSection: (section) =>
    set((s) => ({
      advancedSections: {
        ...s.advancedSections,
        [section]: !s.advancedSections[section],
      },
    })),
  setAspectRatio: (aspectRatio) => set({ aspectRatio }),
  toggleTimelineExpanded: () => set((s) => ({ timelineExpanded: !s.timelineExpanded })),
  setTimelineZoomLevel: (timelineZoomLevel) => set({ timelineZoomLevel }),

  setTheme: (theme) => {
    applyDocumentTheme(theme);
    set({ theme });
  },
  setPwaModalOpen: (pwaModalOpen) => set({ pwaModalOpen }),
  setExportModalOpen: (exportModalOpen) => set({ exportModalOpen }),
  pushToast: (message, tone = "info") => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, message, tone }] }));
    if (typeof window !== "undefined") {
      window.setTimeout(() => {
        get().dismissToast(id);
      }, 4200);
    }
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
