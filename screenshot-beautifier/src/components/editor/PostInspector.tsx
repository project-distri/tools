/**
 * @file Left-Rail Social Post & Testimonial Card Inspector (`PostInspector.tsx`)
 *
 * Role in DistriDash Screenshot Beautifier:
 *   Provides the dedicated left-rail form and theme controls when `scene.content.kind === "post"`,
 *   allowing users to craft crisp 5-star testimonials or social posts with `@mention`,
 *   `#hashtag`, and URL syntax highlighting without cluttering the central canvas stage.
 *
 * Architectural Pipeline Position:
 *   Reads post surface themes, accents, and 1-click mood presets from `engine/post/themes`,
 *   ingests custom avatar images into the client asset store via `ingestBlobAsset`, and
 *   updates `scene.content` through `useStudioStore.updatePostContent` / `applyStyle`.
 *
 * Invariants:
 *   - Returns `null` if `scene.content.kind !== "post"`.
 *   - Increments `assetsVersion` after `ingestBlobAsset` so `StageShell` and layout
 *     resolvers re-read the newly decoded avatar image immediately.
 *   - Footer inputs toggle between a `0..5` Star Rating (`variant === "testimonial"`) and
 *     Replies/Reposts/Likes counters (`variant === "social"`).
 *
 * Primary Exports:
 *   - `PostInspector`: Left-rail post & testimonial editor panel.
 */
import { BadgeCheck, ImagePlus, MessageSquareQuote, Star, Trash2 } from "lucide-react";
import { useRef } from "react";
import { POST_ACCENTS, POST_STYLE_PRESETS, POST_THEMES } from "../../engine/post/themes";
import type { PostContent } from "../../engine/scene/types";
import { ingestBlobAsset } from "../../state/assets";
import { useStudioStore } from "../../state/store";
import { CandySlider } from "../ui/Controls";

/**
 * Left-rail inspector panel for editing social post and 5-star testimonial card content.
 *
 * @returns Inspector controls when `scene.content.kind === "post"`, otherwise `null`.
 */
export function PostInspector() {
  const scene = useStudioStore((s) => s.scene);
  const applyStyle = useStudioStore((s) => s.applyStyle);
  const updatePostContent = useStudioStore((s) => s.updatePostContent);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  if (scene.content.kind !== "post") return null;
  const post: PostContent = scene.content;

  const setPost = (patch: Partial<PostContent>) => updatePostContent(patch);

  /** Decodes a user-selected avatar file locally and notifies Stage to refresh assets. */
  const handleAvatarUpload = async (file: File) => {
    const loaded = await ingestBlobAsset(file, file.name);
    setPost({ avatarAssetId: loaded.id });
    useStudioStore.setState((s) => ({ assetsVersion: s.assetsVersion + 1 }));
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-zinc-500 uppercase dark:text-zinc-400">
          <MessageSquareQuote className="h-3.5 w-3.5 text-indigo-500" />
          Card Layout
        </div>
        <button
          type="button"
          onClick={() =>
            setPost({
              name: "Maya Lin",
              handle: "@mayalin_builds",
              date: "Dec 15, 2026",
              text: "DistriDash linked our changelog post on @distridash directly to $1,420 in recurring MRR. https://distridash.com #buildinpublic",
              verified: true,
              rating: 5,
            })
          }
          className="text-[11px] font-medium text-indigo-600 hover:text-indigo-500 dark:text-indigo-400"
        >
          Load Example
        </button>
      </div>

      {/* Variant Switcher */}
      <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-zinc-200 bg-zinc-50 p-1 dark:border-zinc-800 dark:bg-zinc-900">
        {(
          [
            { id: "testimonial", label: "5-Star Testimonial" },
            { id: "social", label: "Social Post" },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setPost({ variant: item.id })}
            className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
              post.variant === item.id
                ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-50"
                : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* 1-Click Mood Presets */}
      <div>
        <div className="mb-1.5 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
          Mood Presets
        </div>
        <div className="grid grid-cols-4 gap-1.5">
          {POST_STYLE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
                onClick={() => {
                applyStyle(preset.patch, preset.id);
                setPost({ theme: preset.themeId, accent: preset.accent });
              }}
              className="group flex flex-col items-center gap-1 rounded-lg border border-zinc-200 p-1.5 text-[10px] font-medium text-zinc-700 transition hover:border-indigo-400 dark:border-zinc-800 dark:text-zinc-300"
            >
              <span
                className="h-5 w-full rounded"
                style={{ background: preset.swatch }}
              />
              <span>{preset.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Card Surface Theme */}
      <div>
        <div className="mb-1.5 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
          Card Surface
        </div>
        <div className="grid grid-cols-5 gap-1.5">
          {POST_THEMES.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setPost({ theme: t.id })}
              title={t.name}
              className={`flex flex-col items-center gap-1 rounded-lg border p-1 transition ${
                post.theme === t.id
                  ? "border-indigo-500 ring-1 ring-indigo-500/30"
                  : "border-zinc-200 hover:border-zinc-300 dark:border-zinc-800"
              }`}
            >
              <span
                className="h-5 w-full rounded border border-black/10"
                style={{ background: t.surface }}
              />
              <span className="truncate text-[10px] text-zinc-600 dark:text-zinc-400">
                {t.name.split(" ")[0]}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Accent Color */}
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
          Accent &amp; Links
        </span>
        <div className="flex items-center gap-1.5">
          {POST_ACCENTS.map((hex) => (
            <button
              key={hex}
              type="button"
              onClick={() => setPost({ accent: hex })}
              className={`h-5 w-5 rounded-full border transition ${
                post.accent === hex
                  ? "scale-110 border-zinc-900 ring-2 ring-indigo-500/30 dark:border-white"
                  : "border-black/15"
              }`}
              style={{ backgroundColor: hex }}
              aria-label={`Accent ${hex}`}
            />
          ))}
        </div>
      </div>

      {/* Author Metadata & Avatar Upload */}
      <div className="space-y-2 rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-2.5 dark:border-zinc-800 dark:bg-zinc-900/50">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => avatarInputRef.current?.click()}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
            >
              <ImagePlus className="h-3.5 w-3.5" />
              {post.avatarAssetId ? "Change Avatar" : "Avatar"}
            </button>
            {post.avatarAssetId && (
              <button
                type="button"
                onClick={() => setPost({ avatarAssetId: null })}
                className="rounded-lg p-1 text-zinc-400 hover:text-indigo-500"
                title="Remove avatar image"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleAvatarUpload(file);
                e.target.value = "";
              }}
            />
          </div>

          <button
            type="button"
            onClick={() => setPost({ verified: !post.verified })}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
              post.verified
                ? "border-sky-300 bg-sky-50 text-sky-700 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300"
                : "border-zinc-200 bg-white text-zinc-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400"
            }`}
          >
            <BadgeCheck className="h-3.5 w-3.5" />
            Verified
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="block space-y-1">
            <span className="text-[10px] text-zinc-500">Author Name</span>
            <input
              type="text"
              value={post.name}
              onChange={(e) => setPost({ name: e.target.value })}
              className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 outline-none focus:border-indigo-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[10px] text-zinc-500">Handle / Role</span>
            <input
              type="text"
              value={post.handle}
              onChange={(e) => setPost({ handle: e.target.value })}
              className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 outline-none focus:border-indigo-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
            />
          </label>
        </div>

        <label className="block space-y-1">
          <span className="text-[10px] text-zinc-500">
            Quote / Post Copy (highlights @mentions, #tags &amp; URLs)
          </span>
          <textarea
            rows={4}
            value={post.text}
            onChange={(e) => setPost({ text: e.target.value })}
            className="w-full resize-y rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs leading-relaxed text-zinc-900 outline-none focus:border-indigo-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-[10px] text-zinc-500">Timestamp / Label</span>
          <input
            type="text"
            value={post.date}
            onChange={(e) => setPost({ date: e.target.value })}
            placeholder="Dec 15, 2026"
            className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 outline-none focus:border-indigo-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          />
        </label>

        {post.variant === "testimonial" ? (
          <div className="flex items-center justify-between pt-1">
            <span className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
              Star Rating
            </span>
            <div className="flex items-center gap-1">
              {[0, 1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setPost({ rating: n })}
                  className={`rounded-md px-1.5 py-1 text-[11px] font-medium transition ${
                    post.rating === n
                      ? "bg-indigo-500 text-white"
                      : "bg-white text-zinc-600 hover:bg-zinc-100 dark:bg-zinc-800 dark:text-zinc-300"
                  }`}
                >
                  {n === 0 ? "Off" : <Star className="inline h-3 w-3 fill-current" />}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-1.5 pt-1">
            <label className="block space-y-1">
              <span className="text-[10px] text-zinc-500">Replies</span>
              <input
                type="text"
                value={post.metrics.replies}
                onChange={(e) => setPost({ metrics: { ...post.metrics, replies: e.target.value } })}
                className="w-full rounded-lg border border-zinc-200 bg-white px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-900"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[10px] text-zinc-500">Reposts</span>
              <input
                type="text"
                value={post.metrics.reposts}
                onChange={(e) => setPost({ metrics: { ...post.metrics, reposts: e.target.value } })}
                className="w-full rounded-lg border border-zinc-200 bg-white px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-900"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[10px] text-zinc-500">Likes</span>
              <input
                type="text"
                value={post.metrics.likes}
                onChange={(e) => setPost({ metrics: { ...post.metrics, likes: e.target.value } })}
                className="w-full rounded-lg border border-zinc-200 bg-white px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-900"
              />
            </label>
          </div>
        )}
      </div>

      <CandySlider
        label="Card Width"
        value={post.width}
        min={460}
        max={920}
        step={10}
        unit="px"
        onChange={(v) => setPost({ width: v })}
      />
    </div>
  );
}
