/**
 * Unified Zustand + Zundo Studio Store
 * Fuses ShotCandy's coalesced history & immutable Scene lens with
 * Screenshot-Studio's left-panel tabs, theme persistence, and multi-mode workflow.
 */
import { create } from "zustand";
import { temporal } from "zundo";
import { del, get, set } from "idb-keyval";
import { createScene } from "../engine/scene/defaults";
import { applyStylePatch, setIn } from "../engine/scene/patch";
import type {
  LeftRailTab,
  Scene,
  StudioMode,
  StylePatch,
  ThemePreference,
} from "../engine/scene/types";
import { shuffleScene } from "../engine/palette/beautify";
import { ALL_BACKGROUNDS } from "../engine/presets/backgrounds";
import { STYLE_PRESETS } from "../engine/presets/styles";
import {
  ensureBuiltinBackgroundAsset,
  ensureHardwareMockupAssets,
  ensureOverlayAsset,
  getLoadedAsset,
  hydrateStoredAsset,
  ingestBlobAsset,
  loadSampleImageAsset,
} from "./assets";

export interface ToastItem {
  id: string;
  message: string;
  tone?: "info" | "success" | "danger";
}

export interface UpdateOpts {
  coalesce?: string;
  coalesceMs?: number;
  transient?: boolean;
}

interface StudioHistorySlice {
  scene: Scene;
  mode: StudioMode;
  selection: string | null;
}

export interface StudioState extends StudioHistorySlice {
  leftTab: LeftRailTab;
  zoom: number | "fit";
  panX: number;
  panY: number;
  dragActive: boolean;
  importing: boolean;
  mobileSheetOpen: boolean;
  galleryOpen: boolean;
  shuffleCount: number;
  theme: ThemePreference;
  assetsVersion: number;
  toasts: ToastItem[];
  activeSampleId: string | null;

  setMode: (mode: StudioMode) => void;
  setLeftTab: (tab: LeftRailTab) => void;
  setSelection: (id: string | null) => void;
  setZoom: (zoom: number | "fit") => void;
  stepZoom: (delta: number, currentEffectiveScale?: number) => void;
  setPan: (x: number, y: number) => void;
  resetView: () => void;
  setDragActive: (active: boolean) => void;
  setMobileSheetOpen: (open: boolean) => void;
  setGalleryOpen: (open: boolean) => void;
  setTheme: (theme: ThemePreference) => void;
  shuffleComposition: () => void;

  updateScene: (recipe: (prev: Scene) => Scene, opts?: UpdateOpts) => void;
  setSceneField: (path: readonly (string | number)[], value: unknown, opts?: UpdateOpts) => void;
  applyStyle: (patch: StylePatch, presetId?: string) => void;
  resetSceneToEmpty: () => void;

  importFiles: (files: File[] | Blob[], sourceName?: string) => Promise<void>;
  loadSample: (
    sampleId: "sample-dashboard-light" | "sample-mobile-habits" | "sample-terminal-code",
  ) => Promise<void>;
  preloadBackgroundAsset: (assetId: string) => Promise<void>;
  preloadHardwareAssets: (frameId: string) => Promise<void>;
  preloadOverlayAsset: (overlayId: string) => Promise<void>;
  hydrateDraft: () => Promise<void>;

  pushToast: (message: string, tone?: ToastItem["tone"]) => void;
  dismissToast: (id: string) => void;
}

const DRAFT_STORAGE_KEY = "distri-studio:draft:v4";
const THEME_STORAGE_KEY = "distri-studio-theme";

let activeCoalesceKey: string | null = null;
let activeCoalesceTimer: ReturnType<typeof setTimeout> | null = null;
let persistTimer: ReturnType<typeof setTimeout> | null = null;

function schedulePersistDraft(scene: Scene, mode: StudioMode): void {
  if (typeof indexedDB === "undefined") return;
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    void set(DRAFT_STORAGE_KEY, { scene, mode, updatedAt: Date.now() }).catch(() => undefined);
  }, 350);
}

function getInitialTheme(): ThemePreference {
  if (typeof window === "undefined") return "system";
  try {
    const q = new URLSearchParams(window.location.search).get("theme");
    if (q === "dark" || q === "light") return q;
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "dark" || saved === "light") return saved;
  } catch {
    // Ignore storage read restrictions
  }
  return "system";
}

export function applyDocumentTheme(theme: ThemePreference): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (theme === "system") {
    root.removeAttribute("data-theme");
    try {
      window.localStorage.removeItem(THEME_STORAGE_KEY);
    } catch {
      // Ignore
    }
  } else {
    root.setAttribute("data-theme", theme);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore
    }
  }
}

export const useStudioStore = create<StudioState>()(
  temporal(
    (setState, getState) => ({
      scene: createScene(),
      mode: "screenshot",
      selection: null,
      leftTab: "design",
      zoom: "fit",
      panX: 0,
      panY: 0,
      dragActive: false,
      importing: false,
      mobileSheetOpen: false,
      galleryOpen: false,
      shuffleCount: 1,
      theme: getInitialTheme(),
      assetsVersion: 0,
      toasts: [],
      activeSampleId: null,

      setMode: (mode) => {
        setState((s) => {
          const next = { ...s, mode };
          schedulePersistDraft(next.scene, mode);
          return next;
        });
      },

      setLeftTab: (leftTab) => setState({ leftTab }),
      setSelection: (selection) => setState({ selection }),
      setZoom: (zoom) => setState({ zoom }),

      stepZoom: (delta, currentEffectiveScale = 1) => {
        const current = getState().zoom === "fit" ? currentEffectiveScale : (getState().zoom as number);
        const next = Math.max(0.2, Math.min(3.5, Math.round((current + delta) * 20) / 20));
        setState({ zoom: next });
      },

      setPan: (panX, panY) => setState({ panX, panY }),
      resetView: () => setState({ zoom: "fit", panX: 0, panY: 0 }),
      setDragActive: (dragActive) => setState({ dragActive }),
      setMobileSheetOpen: (mobileSheetOpen) => setState({ mobileSheetOpen }),
      setGalleryOpen: (galleryOpen) => setState({ galleryOpen }),

      shuffleComposition: () => {
        const s = getState();
        const seed = Date.now() ^ (s.shuffleCount * 2654435761);
        const c = s.scene.content;
        const asset = c.kind === "image" && c.assetId ? getLoadedAsset(c.assetId) : undefined;
        const curated = ALL_BACKGROUNDS.filter(
          (b) => b.category === "gradient" || b.category === "mesh" || b.category === "magic",
        );
        const result = shuffleScene(s.scene, {
          seed,
          size: asset ? { width: asset.width, height: asset.height } : null,
          palette: asset?.palette ?? null,
          curatedFills: curated,
          presets: STYLE_PRESETS,
          currentStyleId: s.scene.meta.stylePresetId,
        });
        if (result.scene.background.fill.kind === "image") {
          void ensureBuiltinBackgroundAsset(result.scene.background.fill.assetId).then((ok) => {
            if (ok) setState((prev) => ({ assetsVersion: prev.assetsVersion + 1 }));
          });
        }
        if (result.scene.card.frame.id.startsWith("hw:")) {
          void ensureHardwareMockupAssets(result.scene.card.frame.id).then((ok) => {
            if (ok) setState((prev) => ({ assetsVersion: prev.assetsVersion + 1 }));
          });
        }
        setState((prev) => {
          schedulePersistDraft(result.scene, prev.mode);
          return { scene: result.scene, shuffleCount: prev.shuffleCount + 1 };
        });
        getState().pushToast(result.summary || "Shuffled studio look", "info");
      },

      setTheme: (theme) => {
        applyDocumentTheme(theme);
        setState({ theme });
      },

      updateScene: (recipe, opts) => {
        const prev = getState().scene;
        const next = recipe(prev);
        if (next === prev) return;

        const temp = useStudioStore.temporal.getState();

        if (opts?.transient) {
          temp.pause();
          setState({ scene: next });
          temp.resume();
          return;
        }

        if (opts?.coalesce) {
          const windowMs = opts.coalesceMs ?? 600;
          const continuing = activeCoalesceKey === opts.coalesce;
          if (activeCoalesceTimer) clearTimeout(activeCoalesceTimer);
          activeCoalesceKey = opts.coalesce;
          activeCoalesceTimer = setTimeout(() => {
            activeCoalesceKey = null;
            activeCoalesceTimer = null;
          }, windowMs);

          if (continuing) {
            // Skip intermediate history push inside the active gesture window.
            temp.pause();
            setState({ scene: next });
            temp.resume();
            schedulePersistDraft(next, getState().mode);
            return;
          }
        } else {
          activeCoalesceKey = null;
          if (activeCoalesceTimer) {
            clearTimeout(activeCoalesceTimer);
            activeCoalesceTimer = null;
          }
        }

        setState({ scene: next });
        schedulePersistDraft(next, getState().mode);
      },

      setSceneField: (path, value, opts) => {
        getState().updateScene((prev) => setIn(prev, path, value), opts);
      },

      applyStyle: (patch, presetId) => {
        getState().updateScene((prev) => applyStylePatch(prev, patch, presetId));
      },

      resetSceneToEmpty: () => {
        activeCoalesceKey = null;
        if (activeCoalesceTimer) {
          clearTimeout(activeCoalesceTimer);
          activeCoalesceTimer = null;
        }
        const temp = useStudioStore.temporal.getState();
        const fresh = createScene();
        temp.pause();
        setState({
          scene: fresh,
          selection: null,
          activeSampleId: null,
          zoom: "fit",
          panX: 0,
          panY: 0,
        });
        temp.clear();
        temp.resume();
        if (typeof indexedDB !== "undefined") {
          void del(DRAFT_STORAGE_KEY).catch(() => undefined);
        }
      },

      importFiles: async (files, sourceName) => {
        const first = files[0];
        if (!first) return;
        setState({ importing: true });
        try {
          const name = first instanceof File ? first.name : sourceName ?? "pasted-screenshot.png";
          const loaded = await ingestBlobAsset(first, name);
          getState().updateScene((prev) => ({
            ...prev,
            content: { kind: "image", assetId: loaded.id },
            meta: { ...prev.meta, name: name.replace(/\.[^.]+$/, "") || "Screenshot" },
          }));
          setState((s) => ({
            assetsVersion: s.assetsVersion + 1,
            importing: false,
            dragActive: false,
            activeSampleId: null,
            zoom: "fit",
            panX: 0,
            panY: 0,
          }));
          getState().pushToast(
            `Loaded ${loaded.width} × ${loaded.height} image locally`,
            "success",
          );
        } catch (err) {
          setState({ importing: false, dragActive: false });
          getState().pushToast(
            err instanceof Error ? err.message : "Could not import image.",
            "danger",
          );
        }
      },

      loadSample: async (sampleId) => {
        setState({ importing: true });
        try {
          const loaded = await loadSampleImageAsset(sampleId);
          const defaultFrame =
            sampleId === "sample-mobile-habits"
              ? { id: "phone", theme: "auto" as const }
              : sampleId === "sample-terminal-code"
                ? { id: "macos", theme: "dark" as const }
                : { id: "browser", theme: "auto" as const, url: "distridash.com/analytics" };

          getState().updateScene((prev) => ({
            ...prev,
            content: { kind: "image", assetId: loaded.id },
            card: {
              ...prev.card,
              frame: { ...prev.card.frame, ...defaultFrame },
            },
            meta: { ...prev.meta, name: sampleId },
          }));
          setState((s) => ({
            assetsVersion: s.assetsVersion + 1,
            importing: false,
            activeSampleId: sampleId,
            zoom: "fit",
            panX: 0,
            panY: 0,
          }));
        } catch (err) {
          setState({ importing: false });
          getState().pushToast(
            err instanceof Error ? err.message : "Failed to load sample.",
            "danger",
          );
        }
      },

      preloadBackgroundAsset: async (assetId) => {
        const ok = await ensureBuiltinBackgroundAsset(assetId);
        if (ok) {
          setState((s) => ({ assetsVersion: s.assetsVersion + 1 }));
        }
      },

      preloadHardwareAssets: async (frameId) => {
        const ok = await ensureHardwareMockupAssets(frameId);
        if (ok) {
          setState((s) => ({ assetsVersion: s.assetsVersion + 1 }));
        }
      },

      preloadOverlayAsset: async (overlayId) => {
        const ok = await ensureOverlayAsset(overlayId);
        if (ok) {
          setState((s) => ({ assetsVersion: s.assetsVersion + 1 }));
        }
      },

      hydrateDraft: async () => {
        if (typeof indexedDB === "undefined") return;
        try {
          const draft = await get<{ scene?: Scene; mode?: StudioMode }>(DRAFT_STORAGE_KEY);
          if (!draft?.scene) return;
          if (draft.scene.content.kind === "image" && draft.scene.content.assetId) {
            await hydrateStoredAsset(draft.scene.content.assetId);
          }
          if (draft.scene.background.fill.kind === "image") {
            await ensureBuiltinBackgroundAsset(draft.scene.background.fill.assetId);
          }
          if (draft.scene.card.frame.id.startsWith("hw:")) {
            await ensureHardwareMockupAssets(draft.scene.card.frame.id);
          }
          if (draft.scene.background.overlay?.id) {
            await ensureOverlayAsset(draft.scene.background.overlay.id);
          }
          useStudioStore.temporal.getState().clear();
          setState((s) => ({
            scene: draft.scene!,
            mode: draft.mode ?? "screenshot",
            assetsVersion: s.assetsVersion + 1,
          }));
        } catch {
          // Fresh workspace fallback
        }
      },

      pushToast: (message, tone = "info") => {
        const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        setState((s) => ({ toasts: [...s.toasts.slice(-2), { id, message, tone }] }));
        setTimeout(() => {
          getState().dismissToast(id);
        }, 2800);
      },

      dismissToast: (id) => {
        setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
      },
    }),
    {
      limit: 120,
      partialize: (state): StudioHistorySlice => ({
        scene: state.scene,
        mode: state.mode,
        selection: state.selection,
      }),
      equality: (a, b) => a.scene === b.scene && a.mode === b.mode,
    },
  ),
);
