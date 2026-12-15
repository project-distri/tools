/**
 * Command Palette (`⌘K` / `Ctrl+K`), Brand Kit Vault & Keyboard Shortcuts Reference (`?`)
 *
 * Architectural Role:
 * Provides quick keyboard-driven workspace navigation, reusable Brand Kit style persistence,
 * self-contained `.studio.json` project bundle save/load (embedding user assets from the active
 * scene, multi-screen slots, batch queue, and App Store slides), one-click 2x PNG export, and
 * the interactive Keyboard Shortcuts modal.
 *
 * Asset Bundling Invariants:
 * - `handleSaveProject` collects unique asset IDs across all modes, skips `builtin:` assets
 *   (which are static app bundles), hydrates any unloaded IndexedDB records, and packages a
 *   portable `.studio.json` file via `createProjectFile` + `projectToBlob`.
 * - A hidden `<input type="file">` remains mounted even when both modals are closed so file
 *   imports triggered right after dismissing the modal still complete cleanly.
 *
 * Primary Exports:
 * - `CommandPaletteModal`
 */
import {
  BookmarkPlus,
  Command,
  FileDown,
  FileUp,
  Keyboard,
  Search,
  Shuffle,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { exportSceneBlob, triggerBlobDownload } from "../../engine/export/export";
import type { BrandKit } from "../../engine/project/project";
import { createProjectFile, parseProject, projectToBlob } from "../../engine/project/project";
import type { StudioMode } from "../../engine/scene/types";
import { extractStylePatch } from "../../engine/scene/patch";
import { getEngineAssetResolver, getLoadedAsset, hydrateStoredAsset, ingestBlobAsset } from "../../state/assets";
import { useStudioStore } from "../../state/store";

/** Action entry displayed inside the searchable Command Palette list. */
interface CommandItem {
  id: string;
  group: string;
  label: string;
  shortcut?: string;
  run: () => void | Promise<void>;
}

/** Static keyboard shortcut reference rows displayed inside the `?` Shortcuts modal. */
const SHORTCUTS: readonly { keys: string; desc: string }[] = [
  { keys: "⌘ / Ctrl + K", desc: "Open Command Palette" },
  { keys: "?", desc: "Toggle Keyboard Shortcuts" },
  { keys: "⌘ / Ctrl + V", desc: "Paste screenshot from clipboard" },
  { keys: "⌘ / Ctrl + Z / ⇧Z", desc: "Undo / Redo edit history" },
  { keys: "G", desc: "Open Candy Jar Style Gallery" },
  { keys: "S", desc: "Smart Shuffle look & palette" },
  { keys: "V / T / A / H / R / N / Z", desc: "Select / Text / Arrow / Highlight / Redact / Step / Loupe" },
  { keys: "Delete", desc: "Delete selected annotation" },
];

/**
 * Dual-purpose modal controller rendering the Command Palette (`Cmd/Ctrl+K`), saved Brand Kits bar,
 * `.studio.json` project bundle save/load triggers, and the Keyboard Shortcuts (`?`) modal.
 */
export function CommandPaletteModal() {
  const open = useStudioStore((s) => s.commandOpen);
  const shortcutsOpen = useStudioStore((s) => s.shortcutsOpen);
  const setCommandOpen = useStudioStore((s) => s.setCommandOpen);
  const setShortcutsOpen = useStudioStore((s) => s.setShortcutsOpen);
  const setMode = useStudioStore((s) => s.setMode);
  const setGalleryOpen = useStudioStore((s) => s.setGalleryOpen);
  const shuffleComposition = useStudioStore((s) => s.shuffleComposition);
  const applyStyle = useStudioStore((s) => s.applyStyle);
  const scene = useStudioStore((s) => s.scene);
  const brandKits = useStudioStore((s) => s.brandKits);
  const saveBrandKit = useStudioStore((s) => s.saveBrandKit);
  const deleteBrandKit = useStudioStore((s) => s.deleteBrandKit);
  const loadProjectIntoStore = useStudioStore((s) => s.loadProjectIntoStore);
  const pushToast = useStudioStore((s) => s.pushToast);

  const [query, setQuery] = useState("");
  const [kitName, setKitName] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Reset search input and focus shortly after opening so keydown events settle cleanly.
  useEffect(() => {
    if (open) {
      setQuery("");
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  /**
   * Collect all user-imported asset IDs across the scene, group slots, batch queue, and App Store
   * slides, hydrate any offline blobs from IndexedDB, and download a portable `.studio.json` bundle.
   */
  const handleSaveProject = async () => {
    setCommandOpen(false);
    const st = useStudioStore.getState();
    const assetIds = new Set<string>();
    if (st.scene.content.kind === "image" && st.scene.content.assetId) assetIds.add(st.scene.content.assetId);
    if (st.scene.content.kind === "post" && st.scene.content.avatarAssetId) assetIds.add(st.scene.content.avatarAssetId);
    for (const sl of st.scene.slots ?? []) if (sl.assetId) assetIds.add(sl.assetId);
    for (const item of st.batch.items) if (item.content.assetId) assetIds.add(item.content.assetId);
    for (const slide of st.appStore.slides) if (slide.assetId) assetIds.add(slide.assetId);

    const inputs = [];
    for (const id of assetIds) {
      // Built-in wallpaper/frame assets resolve from bundled static URLs and need not be embedded.
      if (id.startsWith("builtin:")) continue;
      let loaded = getLoadedAsset(id);
      if (!loaded) loaded = (await hydrateStoredAsset(id)) ?? undefined;
      if (loaded) {
        inputs.push({
          id: loaded.id,
          name: loaded.name,
          blob: loaded.blob,
          width: loaded.width,
          height: loaded.height,
        });
      }
    }

    const file = await createProjectFile(st.scene, inputs, {
      batch: st.batch,
      appStore: st.appStore,
      brandKits: st.brandKits,
    });
    const blob = await projectToBlob(file);
    const stem = (st.scene.meta.name || "distridash-project").replace(/[^a-z0-9-_]+/gi, "-");
    triggerBlobDownload(blob, `${stem}.studio.json`);
    pushToast("Saved self-contained .studio.json project", "success");
  };

  /** Parse a `.studio.json` project bundle, re-ingest embedded assets, and hydrate store state. */
  const handleImportProject = async (file: File) => {
    setCommandOpen(false);
    try {
      const parsed = await parseProject(file);
      for (const a of parsed.assets) {
        await ingestBlobAsset(a.blob, a.name);
      }
      loadProjectIntoStore(parsed);
      pushToast(`Loaded ${file.name} (${parsed.assets.length} embedded asset(s))`, "success");
    } catch (err) {
      pushToast(err instanceof Error ? err.message : "Could not open .studio.json project", "danger");
    }
  };

  const commands = useMemo<CommandItem[]>(() => {
    const modeItems: CommandItem[] = (
      [
        ["screenshot", "Switch to Screenshot Mode"],
        ["browser", "Switch to Browser Mockup Mode"],
        ["device", "Switch to Hardware Device Mode"],
        ["multi", "Switch to Multi-Screen Group Mode"],
        ["post", "Switch to Social Post & Testimonial Studio"],
        ["code", "Switch to Shiki Code Studio"],
        ["appstore", "Switch to App Store Panorama Builder"],
        ["batch", "Switch to Batch Queue Exporter"],
        ["motion", "Switch to Motion Timeline & GIF/MP4"],
      ] as [StudioMode, string][]
    ).map(([id, label]) => ({
      id: `mode:${id}`,
      group: "Workspace Modes",
      label,
      run: () => {
        setMode(id);
        setCommandOpen(false);
      },
    }));

    return [
      {
        id: "proj:save",
        group: "Project & File",
        label: "Save Studio Project (.studio.json)",
        run: handleSaveProject,
      },
      {
        id: "proj:open",
        group: "Project & File",
        label: "Open Studio Project (.studio.json)…",
        run: () => fileRef.current?.click(),
      },
      {
        id: "export:png2x",
        group: "Project & File",
        label: "Download Crisp 2× PNG",
        run: async () => {
          setCommandOpen(false);
          const { blob } = await exportSceneBlob(scene, getEngineAssetResolver(), { format: "png", scale: 2 });
          triggerBlobDownload(blob, `${scene.meta.name || "screenshot"}-2x.png`);
        },
      },
      {
        id: "act:shuffle",
        group: "Styling & Looks",
        label: "Smart Shuffle Composition",
        shortcut: "S",
        run: () => {
          shuffleComposition();
          setCommandOpen(false);
        },
      },
      {
        id: "act:gallery",
        group: "Styling & Looks",
        label: "Open Candy Jar Style Gallery",
        shortcut: "G",
        run: () => {
          setCommandOpen(false);
          setGalleryOpen(true);
        },
      },
      {
        id: "act:shortcuts",
        group: "Help",
        label: "View Keyboard Shortcuts",
        shortcut: "?",
        run: () => {
          setCommandOpen(false);
          setShortcutsOpen(true);
        },
      },
      ...modeItems,
    ];
  }, [scene, setMode, setCommandOpen, shuffleComposition, setGalleryOpen, setShortcutsOpen]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(
      (c) => c.label.toLowerCase().includes(q) || c.group.toLowerCase().includes(q),
    );
  }, [commands, query]);

  if (!open && !shortcutsOpen) {
    return (
      <input
        ref={fileRef}
        type="file"
        accept=".json,.studio.json,application/json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleImportProject(f);
          e.target.value = "";
        }}
      />
    );
  }

  return (
    <>
      <input
        ref={fileRef}
        type="file"
        accept=".json,.studio.json,application/json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleImportProject(f);
          e.target.value = "";
        }}
      />

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 pt-20 backdrop-blur-xs"
          onMouseDown={() => setCommandOpen(false)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-900"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 border-b border-zinc-200 px-3.5 py-2.5 dark:border-zinc-800">
              <Search className="h-4 w-4 text-zinc-400" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setCommandOpen(false);
                  if (e.key === "Enter" && filtered[0]) void filtered[0].run();
                }}
                placeholder="Type a command, studio mode, or project action…"
                className="flex-1 bg-transparent text-sm text-zinc-900 outline-none placeholder:text-zinc-400 dark:text-zinc-100"
              />
              <button
                type="button"
                onClick={() => setCommandOpen(false)}
                className="rounded-md p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Saved Brand Kits bar */}
            <div className="border-b border-zinc-100 bg-zinc-50/70 px-3.5 py-2.5 dark:border-zinc-800/80 dark:bg-zinc-950/40">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-[10px] font-semibold tracking-wider text-zinc-500 uppercase">
                  Saved Brand Kits ({brandKits.length})
                </span>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={kitName}
                    onChange={(e) => setKitName(e.target.value)}
                    placeholder="Kit name…"
                    className="w-28 rounded-md border border-zinc-200 bg-white px-2 py-0.5 text-[11px] dark:border-zinc-700 dark:bg-zinc-900"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const label = kitName.trim() || `Brand Kit #${brandKits.length + 1}`;
                      saveBrandKit(label, extractStylePatch(scene));
                      setKitName("");
                      pushToast(`Saved Brand Kit "${label}"`, "success");
                    }}
                    className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-indigo-500"
                  >
                    <BookmarkPlus className="h-3 w-3" />
                    Save Style
                  </button>
                </div>
              </div>

              {brandKits.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {brandKits.map((kit: BrandKit) => (
                    <div
                      key={kit.id}
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white pl-2 pr-1 py-0.5 text-[11px] font-medium dark:border-zinc-700 dark:bg-zinc-800"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          applyStyle(kit.patch, `kit:${kit.id}`);
                          setCommandOpen(false);
                          pushToast(`Applied Brand Kit "${kit.name}"`, "info");
                        }}
                        className="hover:text-indigo-500"
                      >
                        {kit.name}
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteBrandKit(kit.id)}
                        className="rounded p-0.5 text-zinc-400 hover:text-indigo-500"
                      >
                        <Trash2 className="h-2.5 w-2.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Project Quick Row */}
            <div className="grid grid-cols-2 gap-2 border-b border-zinc-100 p-2.5 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => void handleSaveProject()}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-xs font-semibold text-zinc-800 hover:border-indigo-400 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
              >
                <FileDown className="h-3.5 w-3.5 text-indigo-500" />
                Save `.studio.json`
              </button>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-xs font-semibold text-zinc-800 hover:border-indigo-400 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
              >
                <FileUp className="h-3.5 w-3.5 text-indigo-500" />
                Load `.studio.json`
              </button>
            </div>

            {/* Action List */}
            <div className="max-h-72 overflow-y-auto p-1.5">
              {filtered.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => void item.run()}
                  className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs transition hover:bg-indigo-50 dark:hover:bg-indigo-950/30"
                >
                  <span className="flex items-center gap-2 font-medium text-zinc-800 dark:text-zinc-200">
                    {item.id.startsWith("act:shuffle") ? (
                      <Shuffle className="h-3.5 w-3.5 text-indigo-500" />
                    ) : item.id.startsWith("act:gallery") ? (
                      <Sparkles className="h-3.5 w-3.5 text-indigo-500" />
                    ) : (
                      <Command className="h-3.5 w-3.5 text-zinc-400" />
                    )}
                    {item.label}
                  </span>
                  <span className="text-[10px] text-zinc-400">
                    {item.shortcut ? (
                      <kbd className="rounded border border-zinc-200 bg-zinc-100 px-1.5 py-0.5 font-mono text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                        {item.shortcut}
                      </kbd>
                    ) : (
                      item.group
                    )}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {shortcutsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
          onMouseDown={() => setShortcutsOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-4 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold text-zinc-900 dark:text-zinc-100">
                <Keyboard className="h-4 w-4 text-indigo-500" />
                Studio Shortcuts
              </div>
              <button
                type="button"
                onClick={() => setShortcutsOpen(false)}
                className="rounded-md p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-1.5">
              {SHORTCUTS.map((s) => (
                <div
                  key={s.keys}
                  className="flex items-center justify-between rounded-lg bg-zinc-50 px-3 py-1.5 text-xs dark:bg-zinc-800/70"
                >
                  <span className="text-zinc-600 dark:text-zinc-300">{s.desc}</span>
                  <kbd className="rounded border border-zinc-200 bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-zinc-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200">
                    {s.keys}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
