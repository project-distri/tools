/**
 * @module PostCardDrawer
 *
 * Contextual toolbar & composer drawer mounted when `doc.mode === 'post'`.
 * Edits `doc.postCard` fields (`variant: 'social' | 'testimonial'`, five contrast themes,
 * `#hashtag`/`@mention` accent color, author profile + optional avatar upload, 1–5 star rating,
 * engagement footer counts, and Brand Launch presets).
 */
import { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  MessageSquareQuote,
  Sparkles,
  Star,
  Upload,
} from 'lucide-react';
import { POST_CARD_EXAMPLES, POST_CARD_THEMES } from '../engine/postCardRenderer';
import { createDefaultPostCardState, useStudioStore } from '../state/store';
import type { PostCardState } from '../types/studio';

interface PostCardDrawerProps {
  /** Opens a file input inside `App.tsx` to upload a circular avatar portrait. */
  onPickAvatar: () => void;
}

/**
 * Interactive composer strip + collapsible card editor for Social Posts & 5-Star Testimonials.
 */
export function PostCardDrawer({ onPickAvatar }: PostCardDrawerProps) {
  const postCard = useStudioStore((s) => s.postCard) ?? createDefaultPostCardState();
  const updateDoc = useStudioStore((s) => s.updateDoc);
  const [expanded, setExpanded] = useState(true);

  const patchPost = (patch: Partial<PostCardState>) =>
    updateDoc((d) => {
      d.postCard = { ...(d.postCard ?? createDefaultPostCardState()), ...patch };
    });

  return (
    <div
      className="flex flex-col gap-2 border-b px-3 py-2 text-xs"
      style={{
        backgroundColor: 'var(--surface-panel)',
        borderColor: 'var(--border-hairline)',
      }}
    >
      {/* Top Compact Bar: Variant, Theme Dots, Accent Color, Quick Presets, Expand Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 font-semibold" style={{ color: 'var(--text-primary)' }}>
            <MessageSquareQuote className="h-3.5 w-3.5" style={{ color: 'var(--accent-primary)' }} />
            <span>Launch Post &amp; Review</span>
          </span>

          <div
            className="inline-flex rounded-md p-0.5"
            style={{
              backgroundColor: 'var(--surface-canvas)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            {(
              [
                { id: 'social', label: 'Social Post' },
                { id: 'testimonial', label: '5★ Testimonial' },
              ] as const
            ).map((v) => {
              const active = postCard.variant === v.id;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => patchPost({ variant: v.id })}
                  className="studio-focus rounded px-2 py-0.5 text-[11px] font-medium transition"
                  style={{
                    backgroundColor: active ? 'var(--accent-primary)' : 'transparent',
                    color: active ? 'var(--accent-foreground)' : 'var(--text-secondary)',
                  }}
                >
                  {v.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1">
            {POST_CARD_THEMES.map((t) => {
              const active = postCard.theme === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  title={t.label}
                  onClick={() => patchPost({ theme: t.id })}
                  className="studio-focus h-6 rounded-md px-2 text-[10px] font-medium transition"
                  style={{
                    backgroundColor: t.bg,
                    color: t.text,
                    border: active ? '2px solid var(--accent-primary)' : '1px solid var(--border-strong)',
                  }}
                >
                  {t.label.split(' ')[1] ?? t.label}
                </button>
              );
            })}
          </div>

          <label className="inline-flex items-center gap-1 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            <span>Accent</span>
            <input
              type="color"
              value={postCard.accentColor}
              onChange={(e) => patchPost({ accentColor: e.target.value })}
              aria-label="Post accent highlight color"
              className="h-6 w-7 cursor-pointer rounded border-0 bg-transparent"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {POST_CARD_EXAMPLES.map((ex) => (
            <button
              key={ex.id}
              type="button"
              onClick={() => patchPost(ex.patch)}
              className="studio-focus inline-flex h-6 items-center gap-1 rounded-md px-2 text-[10px] font-medium"
              style={{
                backgroundColor: 'var(--surface-raised)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-secondary)',
              }}
            >
              <Sparkles className="h-3 w-3" style={{ color: 'var(--accent-primary)' }} />
              <span>{ex.label}</span>
            </button>
          ))}

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="studio-focus inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] font-medium"
            style={{
              backgroundColor: 'var(--surface-canvas)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          >
            <span>{expanded ? 'Hide Editor' : 'Edit Copy'}</span>
            {expanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          </button>
        </div>
      </div>

      {/* Expandable Form Composer */}
      {expanded && (
        <div className="grid gap-2.5 pt-1 lg:grid-cols-12">
          <div className="space-y-2 lg:col-span-5">
            <div className="grid grid-cols-2 gap-1.5">
              <input
                type="text"
                value={postCard.name}
                onChange={(e) => patchPost({ name: e.target.value })}
                placeholder="Author name"
                aria-label="Post author name"
                className="studio-focus h-7 rounded px-2 text-[11px] font-medium"
                style={{
                  backgroundColor: 'var(--surface-canvas)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-primary)',
                }}
              />
              <input
                type="text"
                value={postCard.handle}
                onChange={(e) => patchPost({ handle: e.target.value })}
                placeholder={postCard.variant === 'testimonial' ? 'Title / Company' : '@handle'}
                aria-label="Post handle or role"
                className="studio-focus h-7 rounded px-2 text-[11px]"
                style={{
                  backgroundColor: 'var(--surface-canvas)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onPickAvatar}
                className="studio-focus inline-flex h-7 items-center gap-1 rounded px-2 text-[11px] font-medium"
                style={{
                  backgroundColor: 'var(--surface-raised)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-primary)',
                }}
              >
                <Upload className="h-3 w-3" />
                <span>{postCard.avatarAssetId ? 'Change Avatar' : 'Upload Avatar'}</span>
              </button>
              {postCard.avatarAssetId && (
                <button
                  type="button"
                  onClick={() => patchPost({ avatarAssetId: null })}
                  className="text-[10px] hover:underline"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Use Initials
                </button>
              )}

              <label className="ml-auto inline-flex items-center gap-1 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                <input
                  type="checkbox"
                  checked={postCard.verified}
                  onChange={(e) => patchPost({ verified: e.target.checked })}
                />
                <span>Verified Badge</span>
              </label>
            </div>

            {postCard.variant === 'testimonial' ? (
              <div className="flex items-center justify-between gap-2 rounded-md px-2 py-1" style={{ backgroundColor: 'var(--surface-canvas)', border: '1px solid var(--border-hairline)' }}>
                <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>Star Rating</span>
                <div className="flex items-center gap-1">
                  {[0, 1, 2, 3, 4, 5].map((starVal) => (
                    <button
                      key={starVal}
                      type="button"
                      onClick={() => patchPost({ rating: starVal })}
                      title={starVal === 0 ? 'Hide stars' : `${starVal} stars`}
                      className="studio-focus rounded px-1 py-0.5 text-[10px]"
                      style={{
                        backgroundColor: postCard.rating === starVal ? 'var(--accent-primary)' : 'transparent',
                        color: postCard.rating === starVal ? 'var(--accent-foreground)' : '#F59E0B',
                      }}
                    >
                      {starVal === 0 ? (
                        <span style={{ color: 'var(--text-muted)' }}>Off</span>
                      ) : (
                        <Star className="h-3 w-3 fill-current" />
                      )}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-1.5">
                <label className="flex flex-col text-[10px]" style={{ color: 'var(--text-muted)' }}>
                  Replies
                  <input
                    type="number"
                    min={0}
                    value={postCard.replies ?? ''}
                    placeholder="Off"
                    onChange={(e) =>
                      patchPost({ replies: e.target.value === '' ? null : Number(e.target.value) })
                    }
                    className="studio-focus mt-0.5 h-6 rounded px-1.5 text-[11px]"
                    style={{
                      backgroundColor: 'var(--surface-canvas)',
                      border: '1px solid var(--border-hairline)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </label>
                <label className="flex flex-col text-[10px]" style={{ color: 'var(--text-muted)' }}>
                  Reposts
                  <input
                    type="number"
                    min={0}
                    value={postCard.reposts ?? ''}
                    placeholder="Off"
                    onChange={(e) =>
                      patchPost({ reposts: e.target.value === '' ? null : Number(e.target.value) })
                    }
                    className="studio-focus mt-0.5 h-6 rounded px-1.5 text-[11px]"
                    style={{
                      backgroundColor: 'var(--surface-canvas)',
                      border: '1px solid var(--border-hairline)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </label>
                <label className="flex flex-col text-[10px]" style={{ color: 'var(--text-muted)' }}>
                  Likes
                  <input
                    type="number"
                    min={0}
                    value={postCard.likes ?? ''}
                    placeholder="Off"
                    onChange={(e) =>
                      patchPost({ likes: e.target.value === '' ? null : Number(e.target.value) })
                    }
                    className="studio-focus mt-0.5 h-6 rounded px-1.5 text-[11px]"
                    style={{
                      backgroundColor: 'var(--surface-canvas)',
                      border: '1px solid var(--border-hairline)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </label>
              </div>
            )}
          </div>

          <div className="space-y-1.5 lg:col-span-7">
            <textarea
              id="studio-post-textarea"
              rows={3}
              value={postCard.body}
              onChange={(e) => patchPost({ body: e.target.value })}
              placeholder="Write launch copy or customer quote... Supports #tags, @mentions, and https://links"
              aria-label="Post card message copy"
              className="studio-focus w-full resize-none rounded px-2.5 py-1.5 text-[11px] leading-relaxed"
              style={{
                backgroundColor: 'var(--surface-canvas)',
                border: '1px solid var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            />
            <div className="flex flex-wrap items-center gap-2 text-[10px]" style={{ color: 'var(--text-muted)' }}>
              <input
                type="text"
                value={postCard.dateLabel}
                onChange={(e) => patchPost({ dateLabel: e.target.value })}
                placeholder="Footer label (e.g. Product Hunt Launch)"
                aria-label="Post timestamp or source label"
                className="studio-focus h-6 min-w-[160px] flex-1 rounded px-2 text-[11px]"
                style={{
                  backgroundColor: 'var(--surface-canvas)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-primary)',
                }}
              />
              <label className="inline-flex items-center gap-1.5">
                <span>Text Size</span>
                <input
                  type="range"
                  min={80}
                  max={135}
                  value={Math.round(postCard.fontScale * 100)}
                  onChange={(e) => patchPost({ fontScale: Number(e.target.value) / 100 })}
                />
              </label>
              <label className="inline-flex items-center gap-1.5">
                <span>Width</span>
                <input
                  type="range"
                  min={460}
                  max={820}
                  step={10}
                  value={postCard.cardWidth}
                  onChange={(e) => patchPost({ cardWidth: Number(e.target.value) })}
                />
              </label>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
