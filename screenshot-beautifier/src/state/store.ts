/**
 * Unified Zustand + Zundo Studio Store
 * Fuses ShotCandy's coalesced history & immutable Scene lens with
 * Screenshot-Studio's left-panel tabs, theme persistence, and multi-mode workflow.
 */
import { create } from "zustand";
import { temporal } from "zundo";
import { del, get, set } from "idb-keyval";
import {
  DEFAULT_CODE_CONTENT,
  DEFAULT_POST_CONTENT,
  createAnnotation,
  createScene,
} from "../engine/scene/defaults";
import { activeLayout } from "../engine/scene/layouts";
import { applyStylePatch, setIn } from "../engine/scene/patch";
import {
  clearSlot,
  fillEmptySlots,
  fillSlot,
  setLayout,
  setLayoutParam,
  setScreenCount,
  swapSlots,
} from "../engine/scene/slots";
import type {
  Annotation,
  CodeContent,
  ImageContent,
  LayoutId,
  LayoutParamKey,
  LeftRailTab,
  PostContent,
  Scene,
  StudioMode,
  StylePatch,
  ThemePreference,
  ToolId,
} from "../engine/scene/types";
import { CODE_STYLE_PRESETS } from "../engine/code/presets";
import { POST_STYLE_PRESETS } from "../engine/post/themes";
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
  activeTool: ToolId;
  editingTextId: string | null;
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
  savedImageContent: ImageContent | null;

  setMode: (mode: StudioMode) => void;
  updatePostContent: (patch: Partial<PostContent>, coalesceKey?: string) => void;
  updateCodeContent: (patch: Partial<CodeContent>, coalesceKey?: string) => void;
  setGroupLayout: (id: LayoutId) => void;
  setGroupCount: (count: number) => void;
  setGroupParam: (key: LayoutParamKey, value: number) => void;
  fillGroupSlot: (index: number, file: File | Blob) => Promise<void>;
  swapGroupSlots: (a: number, b: number) => void;
  clearGroupSlot: (index: number) => void;
  setLeftTab: (tab: LeftRailTab) => void;
  setSelection: (id: string | null) => void;
  setActiveTool: (tool: ToolId) => void;
  setEditingTextId: (id: string | null) => void;
  addAnnotation: (
    kind: Annotation["kind"],
    overrides?: Partial<Annotation>,
    opts?: UpdateOpts,
  ) => string;
  updateAnnotation: (id: string, patch: Partial<Annotation>, coalesceKey?: string) => void;
  deleteAnnotation: (id: string) => void;
  duplicateAnnotation: (id: string) => void;
  reorderAnnotation: (id: string, dir: "front" | "back") => void;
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
      activeTool: "select",
      editingTextId: null,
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
      savedImageContent: null,

      setMode: (mode) => {
        const prev = getState().scene;
        const prevMode = getState().mode;
        if (mode === prevMode) return;

        let savedImageContent = getState().savedImageContent;
        if (prev.content.kind === "image") {
          savedImageContent = prev.content;
        }

        let next = prev;
        let nextLeftTab = getState().leftTab;

        if (mode === "post") {
          const basePost: PostContent =
            prev.content.kind === "post" ? prev.content : { ...DEFAULT_POST_CONTENT };
          next = applyStylePatch(setLayout(prev, "single"), POST_STYLE_PRESETS[0]!.patch, "post-sherbet");
          next = {
            ...next,
            content: {
              ...basePost,
              theme: POST_STYLE_PRESETS[0]!.themeId,
              accent: POST_STYLE_PRESETS[0]!.accent,
            },
          };
          nextLeftTab = "design";
        } else if (mode === "code") {
          const baseCode: CodeContent =
            prev.content.kind === "code" ? prev.content : { ...DEFAULT_CODE_CONTENT };
          next = applyStylePatch(setLayout(prev, "single"), CODE_STYLE_PRESETS[0]!.patch, "code-candy");
          next = {
            ...next,
            content: {
              ...baseCode,
              theme: CODE_STYLE_PRESETS[0]!.themeId,
            },
          };
          nextLeftTab = "design";
        } else {
          // Restore prior screenshot when returning from Post or Code modes
          const imageContent: ImageContent =
            prev.content.kind === "image"
              ? prev.content
              : savedImageContent ?? { kind: "image", assetId: null };
          next = { ...prev, content: imageContent };

          if (mode === "multi") {
            if (!activeLayout(next)) {
              next = setLayout(next, "side-by-side");
            }
            nextLeftTab = "design";
          } else {
            next = setLayout(next, "single");
            if (mode === "browser" && next.card.frame.id !== "browser" && next.card.frame.id !== "macos") {
              next = {
                ...next,
                card: { ...next.card, frame: { ...next.card.frame, id: "browser", theme: "auto" } },
              };
            } else if (
              mode === "device" &&
              next.card.frame.id !== "phone" &&
              next.card.frame.id !== "tablet" &&
              next.card.frame.id !== "laptop" &&
              !next.card.frame.id.startsWith("hw:")
            ) {
              next = {
                ...next,
                card: {
                  ...next.card,
                  frame: { ...next.card.frame, id: "hw:iphone-17-pro-front", theme: "auto" },
                },
              };
              void getState().preloadHardwareAssets("hw:iphone-17-pro-front");
            }
          }
        }

        setState({
          mode,
          scene: next,
          savedImageContent,
          leftTab: nextLeftTab,
          selection: null,
          editingTextId: null,
        });
        schedulePersistDraft(next, mode);
      },

      updatePostContent: (patch, coalesceKey) => {
        getState().updateScene(
          (prev) => {
            if (prev.content.kind !== "post") return prev;
            return { ...prev, content: { ...prev.content, ...patch } };
          },
          coalesceKey ? { coalesce: coalesceKey, coalesceMs: 500 } : undefined,
        );
      },

      updateCodeContent: (patch, coalesceKey) => {
        getState().updateScene(
          (prev) => {
            if (prev.content.kind !== "code") return prev;
            return { ...prev, content: { ...prev.content, ...patch } };
          },
          coalesceKey ? { coalesce: coalesceKey, coalesceMs: 500 } : undefined,
        );
      },

      setGroupLayout: (id) => {
        getState().updateScene((prev) => setLayout(prev, id));
        setState((s) => ({
          mode: id === "single" ? "screenshot" : "multi",
          savedImageContent:
            s.scene.content.kind === "image" ? s.scene.content : s.savedImageContent,
        }));
      },

      setGroupCount: (count) => {
        getState().updateScene((prev) => setScreenCount(prev, count));
      },

      setGroupParam: (key, value) => {
        getState().updateScene((prev) => setLayoutParam(prev, key, value), {
          coalesce: `group:${key}`,
          coalesceMs: 350,
        });
      },

      fillGroupSlot: async (index, file) => {
        setState({ importing: true });
        try {
          const name = file instanceof File ? file.name : `screen-${index + 1}.png`;
          const loaded = await ingestBlobAsset(file, name);
          getState().updateScene((prev) => fillSlot(prev, index, loaded.id, name));
          setState((s) => ({
            assetsVersion: s.assetsVersion + 1,
            importing: false,
            dragActive: false,
          }));
          getState().pushToast(`Added screen ${index + 1} (${loaded.width} × ${loaded.height})`, "success");
        } catch (err) {
          setState({ importing: false, dragActive: false });
          getState().pushToast(
            err instanceof Error ? err.message : "Could not load screen image.",
            "danger",
          );
        }
      },

      swapGroupSlots: (a, b) => {
        getState().updateScene((prev) => swapSlots(prev, a, b));
      },

      clearGroupSlot: (index) => {
        getState().updateScene((prev) => clearSlot(prev, index));
      },

      setLeftTab: (leftTab) => setState({ leftTab }),
      setSelection: (selection) => setState({ selection }),
      setActiveTool: (activeTool) => setState({ activeTool, editingTextId: null }),
      setEditingTextId: (editingTextId) => setState({ editingTextId }),

      addAnnotation: (kind, overrides = {}, opts) => {
        const id = `ann_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
        getState().updateScene((prev) => {
          const base = createAnnotation(kind, id);
          let nextAnn = { ...base, ...overrides } as Annotation;
          if (nextAnn.kind === "step" && overrides.kind === undefined && !("number" in overrides)) {
            const maxStep = prev.annotations
              .filter((a) => a.kind === "step")
              .reduce((m, a) => Math.max(m, a.kind === "step" ? a.number : 0), 0);
            nextAnn = { ...nextAnn, number: maxStep + 1 };
          }
          return { ...prev, annotations: [...prev.annotations, nextAnn] };
        }, opts);
        setState({ selection: id });
        return id;
      },

      updateAnnotation: (id, patch, coalesceKey) => {
        getState().updateScene(
          (prev) => ({
            ...prev,
            annotations: prev.annotations.map((a) =>
              a.id === id ? ({ ...a, ...patch } as Annotation) : a,
            ),
          }),
          coalesceKey ? { coalesce: coalesceKey } : undefined,
        );
      },

      deleteAnnotation: (id) => {
        getState().updateScene((prev) => ({
          ...prev,
          annotations: prev.annotations.filter((a) => a.id !== id),
        }));
        setState((s) => ({
          selection: s.selection === id ? null : s.selection,
          editingTextId: s.editingTextId === id ? null : s.editingTextId,
        }));
      },

      duplicateAnnotation: (id) => {
        const existing = getState().scene.annotations.find((a) => a.id === id);
        if (!existing) return;
        const copyId = `ann_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
        let copy: Annotation;
        if (existing.kind === "arrow") {
          copy = {
            ...existing,
            id: copyId,
            x1: existing.x1 + 0.03,
            y1: existing.y1 + 0.03,
            x2: existing.x2 + 0.03,
            y2: existing.y2 + 0.03,
          };
        } else if (existing.kind === "step") {
          copy = {
            ...existing,
            id: copyId,
            x: Math.min(0.95, existing.x + 0.04),
            y: Math.min(0.95, existing.y + 0.04),
            number: existing.number + 1,
          };
        } else {
          copy = {
            ...existing,
            id: copyId,
            x: Math.min(0.92, existing.x + 0.03),
            y: Math.min(0.92, existing.y + 0.03),
          };
        }
        getState().updateScene((prev) => ({
          ...prev,
          annotations: [...prev.annotations, copy],
        }));
        setState({ selection: copyId });
      },

      reorderAnnotation: (id, dir) => {
        getState().updateScene((prev) => {
          const idx = prev.annotations.findIndex((a) => a.id === id);
          if (idx < 0) return prev;
          const next = [...prev.annotations];
          const [item] = next.splice(idx, 1);
          if (!item) return prev;
          if (dir === "front") next.push(item);
          else next.unshift(item);
          return { ...prev, annotations: next };
        });
      },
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
        const list = Array.from(files);
        if (!list.length) return;
        setState({ importing: true });
        try {
          const loadedList: { assetId: string; name: string; width: number; height: number }[] = [];
          for (const f of list) {
            const name = f instanceof File ? f.name : sourceName ?? "pasted-screenshot.png";
            const loaded = await ingestBlobAsset(f, name);
            loadedList.push({
              assetId: loaded.id,
              name: name.replace(/\.[^.]+$/, "") || "Screenshot",
              width: loaded.width,
              height: loaded.height,
            });
          }

          let switchedToMulti = false;
          getState().updateScene((prev) => {
            if (loadedList.length > 1 || activeLayout(prev)) {
              let next = prev;
              if (!activeLayout(next)) {
                next = setLayout(next, loadedList.length >= 4 ? "grid" : "side-by-side");
                switchedToMulti = true;
              }
              return fillEmptySlots(
                next,
                loadedList.map((it) => ({ assetId: it.assetId, name: it.name })),
              );
            }
            const first = loadedList[0]!;
            return {
              ...prev,
              content: { kind: "image", assetId: first.assetId },
              meta: { ...prev.meta, name: first.name },
            };
          });

          setState((s) => ({
            assetsVersion: s.assetsVersion + 1,
            importing: false,
            dragActive: false,
            activeSampleId: null,
            mode: switchedToMulti ? "multi" : s.mode,
            zoom: "fit",
            panX: 0,
            panY: 0,
          }));

          const first = loadedList[0]!;
          getState().pushToast(
            loadedList.length > 1
              ? `Loaded ${loadedList.length} screens locally`
              : `Loaded ${first.width} × ${first.height} image locally`,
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
          if (draft.scene.content.kind === "post" && draft.scene.content.avatarAssetId) {
            await hydrateStoredAsset(draft.scene.content.avatarAssetId);
          }
          for (const sl of draft.scene.slots ?? []) {
            if (sl.assetId) await hydrateStoredAsset(sl.assetId);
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
