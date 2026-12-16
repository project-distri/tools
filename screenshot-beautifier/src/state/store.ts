/**
 * Unified Zustand + Zundo Studio Store
 *
 * Architectural Role:
 * Single source of truth for DistriDash Screenshot Beautifier UI state, immutable `Scene` graph,
 * multi-mode workflow transitions (`screenshot`, `browser`, `device`, `multi`, `post`, `code`,
 * `appstore`, `batch`, `motion`), undo/redo temporal history, brand kits, and IndexedDB drafts.
 *
 * Data Flow & History Invariants:
 * - Zundo `temporal` tracks a partialized `StudioHistorySlice` (`scene`, `mode`, `selection`) with a
 *   120-entry limit and reference-equality filtering (`a.scene === b.scene && a.mode === b.mode`).
 * - Continuous pointer/slider gestures pass `{ coalesce, coalesceMs }` so intermediate updates
 *   pause temporal recording after the initial entry and collapse cleanly into one undo step.
 * - Transient scrubbing passes `{ transient: true }` to bypass both undo history and draft persistence.
 * - Non-transient `Scene` changes debounce IndexedDB writes (`DRAFT_STORAGE_KEY`) by 350ms.
 * - In `batch` mode, `updateScene` mirrors edits back into `batch` using `batchScope` (`"all"` vs `"item"`).
 *
 * Primary Exports:
 * - `useStudioStore`: React hook & imperative Zustand store with `.temporal` undo/redo API.
 * - `applyDocumentTheme`: Synchronizes `data-theme` on `<html>` and persists preference in `localStorage`.
 * - `ToastItem`, `UpdateOpts`, `StudioState`: Public state and action interfaces.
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
import {
  type Annotation,
  type AnimationSpec,
  type CodeContent,
  type ImageContent,
  type LayoutId,
  type LayoutParamKey,
  type LeftRailTab,
  type PostContent,
  type Scene,
  type StudioMode,
  type StylePatch,
  type ThemePreference,
  type ToolId,
} from "../engine/scene/types";
import { createAnimation } from "../engine/animation/timeline";
import {
  type AppStoreSet,
  SET_STYLE_PRESETS,
  createAppStoreSet,
} from "../engine/appstore/set";
import {
  type Batch,
  type EditScope,
  addBatchItems,
  applyBatchSceneEdit,
  createBatch,
  itemScene,
  newBatchItemId,
} from "../engine/batch/batch";
import type { BrandKit, LoadedProject } from "../engine/project/project";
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
  ingestVideoAsset,
  loadSampleImageAsset,
} from "./assets";
import { looksLikeVideo } from "../engine/input/input";
import { STILL_MOTION_ID } from "../engine/video/clip";

/**
 * Ephemeral notification item rendered in the bottom-center toast bar.
 */
export interface ToastItem {
  /** Unique identifier used for automatic dismissal after 2.8s. */
  id: string;
  /** User-facing status text. */
  message: string;
  /** Visual severity hint. */
  tone?: "info" | "success" | "danger";
}

/**
 * Options controlling undo/redo coalescing and IndexedDB persistence on scene mutations.
 */
export interface UpdateOpts {
  /** Coalescing key; consecutive updates with the same key inside `coalesceMs` merge into one undo step. */
  coalesce?: string;
  /** Sliding coalescing window duration in milliseconds (defaults to 600ms in `updateScene`). */
  coalesceMs?: number;
  /** When `true`, skips undo history recording and draft persistence (e.g. live playback scrubbing). */
  transient?: boolean;
}

/**
 * Subset of `StudioState` tracked by Zundo undo/redo history.
 */
interface StudioHistorySlice {
  scene: Scene;
  mode: StudioMode;
  selection: string | null;
}

/**
 * Complete Zustand store state and action contract for the screenshot beautifier workbench.
 */
export interface StudioState extends StudioHistorySlice {
  /** Currently active left inspector sidebar tab. */
  leftTab: LeftRailTab;
  /** Currently armed annotation/redaction canvas tool. */
  activeTool: ToolId;
  /** Annotation ID currently open in the inline text `<textarea>` editor, or `null`. */
  editingTextId: string | null;
  /** Stage viewport zoom scale (`"fit"` auto-fits inside the dotted stage container). */
  zoom: number | "fit";
  /** Horizontal stage viewport pan offset in screen pixels. */
  panX: number;
  /** Vertical stage viewport pan offset in screen pixels. */
  panY: number;
  /** True while an external file drag is hovering over the application window. */
  dragActive: boolean;
  /** True while image or video blobs are being decoded and ingested. */
  importing: boolean;
  /** Mobile inspector drawer visibility below `768px`. */
  mobileSheetOpen: boolean;
  /** Candy Jar live style gallery modal visibility (`G`). */
  galleryOpen: boolean;
  /** Monotonic counter mixed into deterministic Smart Shuffle PRNG seeds. */
  shuffleCount: number;
  /** Active color theme preference (`"system"`, `"light"`, or `"dark"`). */
  theme: ThemePreference;
  /** Incremented whenever async assets finish loading so subscribers re-render cleanly. */
  assetsVersion: number;
  /** Active toast queue (capped at the latest 3 items). */
  toasts: ToastItem[];
  /** Currently selected built-in sample ID, or `null` for user uploads. */
  activeSampleId: string | null;
  /** Preserved screenshot `ImageContent` when temporarily switching to `post`, `code`, or `appstore`. */
  savedImageContent: ImageContent | null;
  /** Multi-slide App Store / Play Store panorama builder state. */
  appStore: AppStoreSet;
  /** Multi-screen batch processing queue state. */
  batch: Batch;
  /** Whether style changes in `batch` mode apply to all screens or only the active screen. */
  batchScope: EditScope;
  /** Playback toggle for Motion timeline / video preview. */
  motionPlaying: boolean;
  /** User-saved reusable style patches persisted in `localStorage`. */
  brandKits: BrandKit[];
  /** Command Palette (`Cmd/Ctrl+K`) modal visibility. */
  commandOpen: boolean;
  /** Keyboard Shortcuts (`?`) modal visibility. */
  shortcutsOpen: boolean;
  /** Transient flag while user actively drags a 3D tilt or slider control (excluded from undo history). */
  interacting: boolean;

  /** Switch workspace mode, adapting `scene.content`, layout, and default frames cleanly. */
  setMode: (mode: StudioMode) => void;
  /** Toggle transient pointer-drag draft state for smooth interactive 3D rendering. */
  setInteracting: (interacting: boolean) => void;
  /** Immutably transform `appStore` panorama state. */
  updateAppStore: (recipe: (prev: AppStoreSet) => AppStoreSet) => void;
  /** Immutably transform `batch` queue state and sync `scene` if currently in `batch` mode. */
  updateBatch: (recipe: (prev: Batch) => Batch) => void;
  /** Switch batch style editing scope between `"all"` and `"item"`. */
  setBatchScope: (scope: EditScope) => void;
  /** Select an active item inside the batch queue and load its resolved scene view. */
  selectBatchItem: (id: string) => void;
  /** Toggle motion timeline/video playback. */
  setMotionPlaying: (playing: boolean) => void;
  /** Update the scene's motion `AnimationSpec` with optional slider coalescing. */
  updateAnimation: (spec: AnimationSpec, coalesceKey?: string) => void;
  /** Show or hide the Command Palette modal. */
  setCommandOpen: (open: boolean) => void;
  /** Show or hide the Keyboard Shortcuts reference modal. */
  setShortcutsOpen: (open: boolean) => void;
  /** Save a named `StylePatch` into the persistent Brand Kit vault. */
  saveBrandKit: (name: string, patch: StylePatch) => void;
  /** Remove a saved Brand Kit by ID. */
  deleteBrandKit: (id: string) => void;
  /** Hydrate a parsed `.studio.json` project bundle into store state and reset viewport pan/zoom. */
  loadProjectIntoStore: (project: LoadedProject) => void;
  /** Partially update `PostContent` fields when in Social/Testimonial Post mode. */
  updatePostContent: (patch: Partial<PostContent>, coalesceKey?: string) => void;
  /** Partially update `CodeContent` fields when in Code Studio mode. */
  updateCodeContent: (patch: Partial<CodeContent>, coalesceKey?: string) => void;
  /** Switch multi-screen group layout (`"single"` returns to `screenshot` mode). */
  setGroupLayout: (id: LayoutId) => void;
  /** Adjust visible screen count in multi-screen group mode. */
  setGroupCount: (count: number) => void;
  /** Update a continuous multi-screen layout parameter (`spacing`, `tilt`, `spread`, etc.). */
  setGroupParam: (key: LayoutParamKey, value: number) => void;
  /** Ingest an image file and assign it to a specific multi-screen group slot index. */
  fillGroupSlot: (index: number, file: File | Blob) => Promise<void>;
  /** Swap the contents of two multi-screen group slots. */
  swapGroupSlots: (a: number, b: number) => void;
  /** Clear an assigned image from a multi-screen group slot. */
  clearGroupSlot: (index: number) => void;
  /** Switch the active left control rail tab. */
  setLeftTab: (tab: LeftRailTab) => void;
  /** Select or deselect an annotation ID on the stage. */
  setSelection: (id: string | null) => void;
  /** Arm an annotation tool and exit any active inline text editing session. */
  setActiveTool: (tool: ToolId) => void;
  /** Enter or exit inline text editing for a `TextAnnotation` ID. */
  setEditingTextId: (id: string | null) => void;
  /** Create and select a new annotation (auto-incrementing step badge numbers when omitted). */
  addAnnotation: (
    kind: Annotation["kind"],
    overrides?: Partial<Annotation>,
    opts?: UpdateOpts,
  ) => string;
  /** Patch an existing annotation's properties with optional gesture coalescing. */
  updateAnnotation: (id: string, patch: Partial<Annotation>, coalesceKey?: string) => void;
  /** Delete an annotation and clear selection/editing pointers if they referenced it. */
  deleteAnnotation: (id: string) => void;
  /** Clone an annotation with a small offset (and incremented step number for `step` badges). */
  duplicateAnnotation: (id: string) => void;
  /** Move an annotation to the front or back of the z-order stack. */
  reorderAnnotation: (id: string, dir: "front" | "back") => void;
  /** Set viewport zoom scale (`number` or `"fit"`). */
  setZoom: (zoom: number | "fit") => void;
  /** Increment/decrement zoom around the current effective scale, clamped to `[0.2, 3.5]`. */
  stepZoom: (delta: number, currentEffectiveScale?: number) => void;
  /** Update stage pan offsets in pixels. */
  setPan: (x: number, y: number) => void;
  /** Reset stage zoom to `"fit"` and clear pan offsets. */
  resetView: () => void;
  /** Toggle global file drop overlay visibility. */
  setDragActive: (active: boolean) => void;
  /** Toggle mobile control sheet drawer visibility. */
  setMobileSheetOpen: (open: boolean) => void;
  /** Toggle Candy Jar live style gallery modal visibility. */
  setGalleryOpen: (open: boolean) => void;
  /** Apply and persist theme preference (`"system"`, `"light"`, or `"dark"`). */
  setTheme: (theme: ThemePreference) => void;
  /** Randomize composition style/background/frame using extracted image palette and curated looks. */
  shuffleComposition: () => void;

  /** Core immutable `Scene` updater routing history coalescing, batch sync, and draft persistence. */
  updateScene: (recipe: (prev: Scene) => Scene, opts?: UpdateOpts) => void;
  /** Convenience path-based setter wrapping `setIn` and `updateScene`. */
  setSceneField: (path: readonly (string | number)[], value: unknown, opts?: UpdateOpts) => void;
  /** Apply a `StylePatch` preset onto the active `Scene`. */
  applyStyle: (patch: StylePatch, presetId?: string) => void;
  /** Clear draft storage, reset undo history, and restore a blank initial scene. */
  resetSceneToEmpty: () => void;

  /** Ingest dropped/pasted/picked image or video files into the appropriate workspace mode. */
  importFiles: (files: File[] | Blob[], sourceName?: string) => Promise<void>;
  /** Fetch and apply one of the bundled sample screenshots along with a matching default frame. */
  loadSample: (
    sampleId: "sample-dashboard-light" | "sample-mobile-habits" | "sample-terminal-code",
  ) => Promise<void>;
  /** Preload a built-in background wallpaper image and bump `assetsVersion` on success. */
  preloadBackgroundAsset: (assetId: string) => Promise<void>;
  /** Preload hardware frame body/mask PNGs and bump `assetsVersion` on success. */
  preloadHardwareAssets: (frameId: string) => Promise<void>;
  /** Preload an optical/shadow overlay PNG and bump `assetsVersion` on success. */
  preloadOverlayAsset: (overlayId: string) => Promise<void>;
  /** Restore the previous local draft and its referenced IndexedDB/builtin assets on startup. */
  hydrateDraft: () => Promise<void>;

  /** Enqueue a toast notification (retaining up to 3 active items, auto-dismissed after 2.8s). */
  pushToast: (message: string, tone?: ToastItem["tone"]) => void;
  /** Dismiss a toast notification immediately by ID. */
  dismissToast: (id: string) => void;
}

const DRAFT_STORAGE_KEY = "distri-studio:draft:v4";
const THEME_STORAGE_KEY = "distri-studio-theme";
const BRAND_KITS_STORAGE_KEY = "distri-studio:brand-kits:v1";

/** Load user-saved Brand Kits from `localStorage`, defaulting to `[]` if unavailable or malformed. */
function loadInitialBrandKits(): BrandKit[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(BRAND_KITS_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? (parsed as BrandKit[]) : [];
  } catch {
    return [];
  }
}

/** Persist the Brand Kit array to `localStorage`, ignoring quota errors in private contexts. */
function persistBrandKits(kits: readonly BrandKit[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(BRAND_KITS_STORAGE_KEY, JSON.stringify(kits));
  } catch {
    // Ignore storage quota issues
  }
}

let activeCoalesceKey: string | null = null;
let activeCoalesceTimer: ReturnType<typeof setTimeout> | null = null;
let persistTimer: ReturnType<typeof setTimeout> | null = null;

/** Debounce draft persistence to IndexedDB and wait until drags settle and the main thread is idle. */
function schedulePersistDraft(scene: Scene, mode: StudioMode): void {
  if (typeof indexedDB === "undefined") return;
  if (persistTimer) clearTimeout(persistTimer);
  const flush = () => {
    if (useStudioStore.getState().interacting) {
      persistTimer = setTimeout(flush, 250);
      return;
    }
    const write = () => {
      void set(DRAFT_STORAGE_KEY, { scene, mode, updatedAt: Date.now() }).catch(() => undefined);
    };
    const ric =
      typeof window !== "undefined"
        ? (window as unknown as { requestIdleCallback?: (cb: () => void, o?: object) => number })
            .requestIdleCallback
        : undefined;
    if (ric) ric(write, { timeout: 1500 });
    else write();
  };
  persistTimer = setTimeout(flush, 450);
}

/** Resolve initial theme preference from `?theme=` URL query override or `localStorage`. */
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

/**
 * Apply the selected `ThemePreference` onto `document.documentElement` (`data-theme`)
 * and persist explicit overrides (`"light"` or `"dark"`) in `localStorage`.
 *
 * @param theme Desired theme mode (`"system"`, `"light"`, or `"dark"`).
 */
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

/**
 * Global Zustand store wrapped with Zundo `temporal` undo/redo middleware (120-step history).
 */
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
      appStore: createAppStoreSet(4),
      batch: createBatch(createScene(), []),
      batchScope: "all",
      motionPlaying: false,
      brandKits: loadInitialBrandKits(),
      commandOpen: false,
      shortcutsOpen: false,
      interacting: false,

      setMode: (mode) => {
        const prev = getState().scene;
        const prevMode = getState().mode;
        if (mode === prevMode) return;

        // Preserve any active screenshot ImageContent before switching into non-image modes.
        let savedImageContent = getState().savedImageContent;
        if (prev.content.kind === "image") {
          savedImageContent = prev.content;
        }

        let next = prev;
        let nextLeftTab = getState().leftTab;
        let nextAppStore = getState().appStore;
        let nextBatch = getState().batch;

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
        } else if (mode === "appstore") {
          // Seed Slide 1 from the current screenshot if it is still empty.
          const seededAssetId =
            prev.content.kind === "image"
              ? prev.content.assetId
              : savedImageContent?.assetId ?? null;
          if (seededAssetId && !nextAppStore.slides[0]?.assetId) {
            nextAppStore = {
              ...nextAppStore,
              slides: nextAppStore.slides.map((sl, i) =>
                i === 0 ? { ...sl, assetId: seededAssetId } : sl,
              ),
            };
          }
          if (!nextAppStore.styleId || prev.card.frame.id === "none") {
            const st = SET_STYLE_PRESETS[0]!;
            next = applyStylePatch(setLayout(prev, "single"), st.patch, st.id);
          } else {
            next = setLayout(prev, "single");
          }
          nextLeftTab = "design";
        } else if (mode === "batch") {
          const imageContent: ImageContent =
            prev.content.kind === "image"
              ? prev.content
              : savedImageContent ?? { kind: "image", assetId: null };
          // Auto-seed the batch queue with the active screenshot on first entry.
          if (nextBatch.items.length === 0 && imageContent.assetId) {
            nextBatch = createBatch(prev, [
              {
                id: newBatchItemId(),
                name: prev.meta.name || "screen-1.png",
                content: imageContent,
                annotations: prev.annotations,
                ...(prev.caption ? { caption: prev.caption } : {}),
                ...(prev.layout ? { layout: prev.layout } : {}),
                ...(prev.slots ? { slots: prev.slots } : {}),
              },
            ]);
          }
          next = nextBatch.items.length ? itemScene(nextBatch, nextBatch.activeId) : { ...prev, content: imageContent };
          nextLeftTab = "design";
        } else {
          // Restore prior screenshot when returning from Post / Code / Store
          const imageContent: ImageContent =
            prev.content.kind === "image"
              ? prev.content
              : savedImageContent ?? { kind: "image", assetId: null };
          next = { ...prev, content: imageContent };

          if (mode === "motion") {
            if (!next.animation) {
              next = { ...next, animation: createAnimation("reveal") };
            }
            nextLeftTab = "design";
          } else if (mode === "multi") {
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
          appStore: nextAppStore,
          batch: nextBatch,
          motionPlaying: false,
          savedImageContent,
          leftTab: nextLeftTab,
          selection: null,
          editingTextId: null,
        });
        schedulePersistDraft(next, mode);
      },

      updateAppStore: (recipe) => {
        setState((s) => ({ appStore: recipe(s.appStore) }));
      },

      updateBatch: (recipe) => {
        setState((s) => {
          const nextBatch = recipe(s.batch);
          const nextScene =
            s.mode === "batch" && nextBatch.items.length
              ? itemScene(nextBatch, nextBatch.activeId)
              : s.scene;
          return { batch: nextBatch, scene: nextScene };
        });
      },

      setBatchScope: (batchScope) => setState({ batchScope }),

      selectBatchItem: (id) => {
        setState((s) => {
          const nextBatch = { ...s.batch, activeId: id };
          return {
            batch: nextBatch,
            scene: s.mode === "batch" ? itemScene(nextBatch, id) : s.scene,
          };
        });
      },

      setMotionPlaying: (motionPlaying) => setState({ motionPlaying }),

      updateAnimation: (spec, coalesceKey) => {
        getState().updateScene(
          (prev) => ({ ...prev, animation: spec }),
          coalesceKey ? { coalesce: coalesceKey, coalesceMs: 350 } : undefined,
        );
      },

      setCommandOpen: (commandOpen) => setState({ commandOpen }),
      setShortcutsOpen: (shortcutsOpen) => setState({ shortcutsOpen }),

      saveBrandKit: (name, patch) => {
        setState((s) => {
          const next: BrandKit[] = [
            ...s.brandKits,
            {
              id: `kit_${Date.now().toString(36)}`,
              name,
              patch,
              createdAt: new Date().toISOString(),
            },
          ];
          persistBrandKits(next);
          return { brandKits: next };
        });
      },

      deleteBrandKit: (id) => {
        setState((s) => {
          const next = s.brandKits.filter((k) => k.id !== id);
          persistBrandKits(next);
          return { brandKits: next };
        });
      },

      loadProjectIntoStore: (project) => {
        setState((s) => ({
          scene: project.scene,
          ...(project.batch ? { batch: project.batch } : {}),
          ...(project.appStore ? { appStore: project.appStore } : {}),
          ...(project.brandKits
            ? (() => {
                persistBrandKits(project.brandKits);
                return { brandKits: project.brandKits };
              })()
            : {}),
          assetsVersion: s.assetsVersion + 1,
          zoom: "fit",
          panX: 0,
          panY: 0,
        }));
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
        // Mix wall-clock time with Knuth multiplicative hash of shuffleCount for non-repeating seeds.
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
        // Preload any newly chosen wallpaper or photographic hardware frame and notify listeners.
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

        const mode = getState().mode;
        // Keep the active batch queue synchronized when editing in batch mode.
        const batchPatch =
          mode === "batch" && getState().batch.items.length > 0
            ? {
                batch: applyBatchSceneEdit(
                  getState().batch,
                  prev,
                  next,
                  getState().batchScope,
                ),
              }
            : null;

        const temp = useStudioStore.temporal.getState();

        // Transient updates (e.g. animation scrubbers) skip Zundo history and IndexedDB writes.
        if (opts?.transient) {
          temp.pause();
          setState({ scene: next, ...(batchPatch ?? {}) });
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
            setState({ scene: next, ...(batchPatch ?? {}) });
            temp.resume();
            schedulePersistDraft(next, mode);
            return;
          }
        } else {
          activeCoalesceKey = null;
          if (activeCoalesceTimer) {
            clearTimeout(activeCoalesceTimer);
            activeCoalesceTimer = null;
          }
        }

        setState({ scene: next, ...(batchPatch ?? {}) });
        schedulePersistDraft(next, mode);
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
          motionPlaying: false,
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
          if (list.length === 1) {
            const single = list[0]!;
            const singleName = single instanceof File ? single.name : sourceName;
            // Single screen recordings transition directly into Motion mode with trim bounds pre-configured.
            if (looksLikeVideo({ type: single.type, name: singleName })) {
              const displayName =
                (singleName ?? "Screen Recording").replace(/\.[^.]+$/, "") || "Screen Recording";
              const loaded = await ingestVideoAsset(single, displayName);
              const clip = loaded.clip!;
              getState().updateScene((prev) => ({
                ...prev,
                content: { kind: "image", assetId: loaded.id, clip },
                meta: { ...prev.meta, name: displayName },
                animation: createAnimation(STILL_MOTION_ID, { duration: clip.duration }),
              }));
              setState((s) => ({
                assetsVersion: s.assetsVersion + 1,
                importing: false,
                dragActive: false,
                activeSampleId: null,
                mode: "motion",
                motionPlaying: true,
                zoom: "fit",
                panX: 0,
                panY: 0,
              }));
              getState().pushToast(
                `Loaded ${clip.duration.toFixed(1)}s screen recording locally`,
                "success",
              );
              return;
            }
          }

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

          let nextBatch = getState().batch;
          let switchedToMulti = false;
          const isBatchMode = getState().mode === "batch";

          if (isBatchMode) {
            nextBatch = addBatchItems(
              nextBatch,
              loadedList.map((it) => ({ assetId: it.assetId, name: it.name })),
            );
            const activeSc = itemScene(nextBatch, nextBatch.activeId);
            setState((s) => ({
              batch: nextBatch,
              scene: activeSc,
              assetsVersion: s.assetsVersion + 1,
              importing: false,
              dragActive: false,
              activeSampleId: null,
              zoom: "fit",
              panX: 0,
              panY: 0,
            }));
          } else {
            getState().updateScene((prev) => {
              // Multiple images (or an already active multi-screen layout) populate group slots automatically.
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
          }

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
          // Clear pre-hydration undo snapshots so initial load isn't undoable to an empty canvas.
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

      setInteracting: (interacting) => {
        if (getState().interacting === interacting) return;
        setState({ interacting });
      },
    }),
    {
      limit: 120,
      // Only track Scene, active StudioMode, and annotation selection in Zundo history.
      partialize: (state): StudioHistorySlice => ({
        scene: state.scene,
        mode: state.mode,
        selection: state.selection,
      }),
      equality: (a, b) => a.scene === b.scene && a.mode === b.mode,
    },
  ),
);
