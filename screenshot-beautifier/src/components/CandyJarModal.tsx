/**
 * @module CandyJarModal
 *
 * Full-screen ShotCandy-inspired Style Gallery ("Candy Jar", toggled via `G` or the
 * inspector header): previews every curated Look Recipe wrapping the user's own uploaded
 * screenshot, supports family tabs, live search, keyboard navigation, saved Brand Kits,
 * and instant 1-click Shuffle (`S`).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Bookmark, Check, Search, Shuffle, Sparkles, X } from 'lucide-react';
import { LOOK_FAMILIES, LOOK_RECIPES } from '../state/presets/looks';
import { loadBrandKits } from '../state/persistence';
import type { LoadedAssetEntry } from '../engine/renderer2d';
import type { BrandKit, LookFamilyId, LookRecipeDefinition } from '../types/studio';
import { useStudioStore } from '../state/store';
import { LiveStyleThumb } from './LiveStyleThumb';

interface CandyJarModalProps {
  open: boolean;
  onClose: () => void;
  assets: Map<string, LoadedAssetEntry>;
  onShuffle: () => void;
}

/**
 * Interactive Candy Jar style browser displaying live miniature renders across 8 aesthetic families.
 */
export function CandyJarModal({ open, onClose, assets, onShuffle }: CandyJarModalProps) {
  const doc = useStudioStore((s) => s);
  const applyLookRecipe = useStudioStore((s) => s.applyLookRecipe);
  const applyBrandKit = useStudioStore((s) => s.applyBrandKit);

  const [family, setFamily] = useState<'all' | 'yours' | LookFamilyId>('all');
  const [query, setQuery] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [brandKits, setBrandKits] = useState<BrandKit[]>([]);
  const searchRef = useRef<HTMLInputElement>(null);

  const activeSubject =
    doc.subjects.find((s) => s.id === doc.ui.activeSubjectId) ?? doc.subjects[0]!;

  useEffect(() => {
    if (!open) return;
    setBrandKits(loadBrandKits());
    setQuery('');
    setHighlightIdx(0);
    window.requestAnimationFrame(() => searchRef.current?.focus());
  }, [open]);

  const filteredRecipes = useMemo(() => {
    if (family === 'yours') return [];
    const q = query.trim().toLowerCase();
    return LOOK_RECIPES.filter((r) => {
      if (family !== 'all' && (r.family ?? 'minimal') !== family) return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.subtitle.toLowerCase().includes(q) ||
        (r.family ?? '').toLowerCase().includes(q)
      );
    });
  }, [family, query]);

  const filteredKits = useMemo(() => {
    if (family !== 'all' && family !== 'yours') return [];
    const q = query.trim().toLowerCase();
    return brandKits.filter((kit) => !q || kit.name.toLowerCase().includes(q));
  }, [brandKits, family, query]);

  const handleApplyRecipe = (recipe: LookRecipeDefinition) => {
    applyLookRecipe(recipe.id);
    onClose();
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6"
      style={{ backgroundColor: 'rgba(6, 7, 11, 0.72)', backdropFilter: 'blur(8px)' }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Style Gallery (Candy Jar)"
    >
      <div
        className="flex max-h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl shadow-2xl"
        style={{
          backgroundColor: 'var(--surface-panel)',
          border: '1px solid var(--border-strong)',
          color: 'var(--text-primary)',
        }}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            onClose();
            return;
          }
          if (e.key === 'ArrowRight') {
            e.preventDefault();
            setHighlightIdx((i) => Math.min(Math.max(0, filteredRecipes.length - 1), i + 1));
          } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            setHighlightIdx((i) => Math.max(0, i - 1));
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            setHighlightIdx((i) => Math.min(Math.max(0, filteredRecipes.length - 1), i + 4));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setHighlightIdx((i) => Math.max(0, i - 4));
          } else if (
            e.key === 'Enter' &&
            document.activeElement !== searchRef.current &&
            filteredRecipes[highlightIdx]
          ) {
            e.preventDefault();
            handleApplyRecipe(filteredRecipes[highlightIdx]!);
          }
        }}
      >
        {/* Top Search & Action Bar */}
        <div
          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
          style={{ borderBottom: '1px solid var(--border-hairline)' }}
        >
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4" style={{ color: 'var(--accent-primary)' }} />
            <div>
              <h2 className="text-sm font-semibold">Style Gallery (Candy Jar)</h2>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Every style rendered live on your active screenshot · Press G anytime
              </p>
            </div>
          </div>

          <div className="flex flex-1 items-center justify-end gap-2 sm:flex-initial">
            <div className="relative w-48 sm:w-64">
              <Search
                className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2"
                style={{ color: 'var(--text-muted)' }}
              />
              <input
                ref={searchRef}
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setHighlightIdx(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && filteredRecipes[0]) {
                    e.preventDefault();
                    handleApplyRecipe(filteredRecipes[0]);
                  }
                }}
                placeholder="Search styles (Sherbet, Stack, Paper...)"
                aria-label="Search styles"
                className="studio-focus h-8 w-full rounded-lg pr-2.5 pl-8 text-xs"
                style={{
                  backgroundColor: 'var(--surface-canvas)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>

            <button
              type="button"
              onClick={onShuffle}
              className="studio-focus inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition hover:opacity-95"
              style={{
                backgroundColor: 'var(--surface-raised)',
                border: '1px solid var(--border-hairline)',
              }}
              title="Pick a random curated style (S)"
            >
              <Shuffle className="h-3.5 w-3.5" style={{ color: 'var(--accent-primary)' }} />
              <span>Surprise Me</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close style gallery"
              className="studio-focus inline-flex h-8 w-8 items-center justify-center rounded-lg"
              style={{
                backgroundColor: 'var(--surface-raised)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Family Filter Strip */}
        <div
          className="flex items-center gap-1.5 overflow-x-auto px-4 py-2"
          style={{
            backgroundColor: 'var(--surface-canvas)',
            borderBottom: '1px solid var(--border-hairline)',
          }}
        >
          {LOOK_FAMILIES.map((f) => {
            const active = family === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  setFamily(f.id);
                  setHighlightIdx(0);
                }}
                className="studio-focus shrink-0 rounded-full px-3 py-1 text-[11px] font-medium transition"
                style={{
                  backgroundColor: active ? 'var(--accent-primary)' : 'var(--surface-raised)',
                  color: active ? 'var(--accent-foreground)' : 'var(--text-secondary)',
                  border: `1px solid ${active ? 'var(--accent-primary)' : 'var(--border-hairline)'}`,
                }}
              >
                {f.label}
              </button>
            );
          })}
          {brandKits.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setFamily('yours');
                setHighlightIdx(0);
              }}
              className="studio-focus inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1 text-[11px] font-medium transition"
              style={{
                backgroundColor: family === 'yours' ? 'var(--accent-primary)' : 'var(--surface-raised)',
                color: family === 'yours' ? 'var(--accent-foreground)' : 'var(--text-secondary)',
                border: `1px solid ${family === 'yours' ? 'var(--accent-primary)' : 'var(--border-hairline)'}`,
              }}
            >
              <Bookmark className="h-3 w-3" />
              <span>Yours ({brandKits.length})</span>
            </button>
          )}
        </div>

        {/* Live Previews Grid */}
        <div className="flex-1 overflow-y-auto p-4">
          {filteredKits.length > 0 && (
            <div className="mb-5">
              <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                Saved Brand Kits
              </h3>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                {filteredKits.map((kit) => (
                  <button
                    key={kit.id}
                    type="button"
                    onClick={() => {
                      applyBrandKit(kit);
                      onClose();
                    }}
                    className="studio-focus group flex flex-col overflow-hidden rounded-xl border text-left transition hover:scale-[1.01]"
                    style={{
                      backgroundColor: 'var(--surface-raised)',
                      borderColor: 'var(--border-hairline)',
                    }}
                  >
                    <div
                      className="h-24 w-full"
                      style={{
                        background:
                          kit.background.mode === 'linear'
                            ? `linear-gradient(${kit.background.linearAngle}deg, ${kit.background.linearStops[0]?.color ?? '#1E1B4B'}, ${kit.background.linearStops[1]?.color ?? '#312E81'})`
                            : kit.background.meshBaseColor || kit.background.solidColor,
                      }}
                    />
                    <div className="px-2.5 py-2">
                      <div className="truncate text-xs font-semibold">{kit.name}</div>
                      <div className="truncate text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        {kit.brandHandle || 'Custom Brand Kit'}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {filteredRecipes.length === 0 ? (
            <div className="py-12 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              No styles matched &ldquo;{query}&rdquo;. Clear search or pick another family.
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
              {filteredRecipes.map((recipe, idx) => {
                const isSelected = doc.ui.activeLookId === recipe.id;
                const isHighlighted = idx === highlightIdx;
                return (
                  <button
                    key={recipe.id}
                    type="button"
                    onClick={() => handleApplyRecipe(recipe)}
                    onMouseEnter={() => setHighlightIdx(idx)}
                    className="studio-focus group flex flex-col overflow-hidden rounded-xl border text-left transition hover:scale-[1.015]"
                    style={{
                      backgroundColor: 'var(--surface-raised)',
                      borderColor: isSelected
                        ? 'var(--accent-primary)'
                        : isHighlighted
                          ? 'var(--border-strong)'
                          : 'var(--border-hairline)',
                      boxShadow: isSelected ? '0 0 0 1px var(--accent-primary)' : undefined,
                    }}
                  >
                    <div className="relative aspect-[16/10] w-full overflow-hidden">
                      <LiveStyleThumb
                        recipe={recipe}
                        doc={doc}
                        activeSubject={activeSubject}
                        assets={assets}
                        swatches={doc.ui.extractedSwatches}
                        width={240}
                        height={150}
                        staggerIndex={idx}
                        className="h-full w-full"
                      />
                      {isSelected && (
                        <span
                          className="absolute top-2 right-2 inline-flex h-5 w-5 items-center justify-center rounded-full shadow"
                          style={{
                            backgroundColor: 'var(--accent-primary)',
                            color: 'var(--accent-foreground)',
                          }}
                        >
                          <Check className="h-3 w-3" />
                        </span>
                      )}
                      {recipe.autoPaletteMode && (
                        <span className="absolute bottom-1.5 left-1.5 rounded bg-black/60 px-1.5 py-0.5 text-[9px] font-medium text-white backdrop-blur-xs">
                          Adaptive
                        </span>
                      )}
                    </div>
                    <div className="px-2.5 py-2">
                      <div className="truncate text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {recipe.name}
                      </div>
                      <div className="truncate text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        {recipe.subtitle}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
