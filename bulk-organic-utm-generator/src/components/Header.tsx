/**
 * @module components/Header
 * @description Top application bar providing example loading, `#s=` bookmark copying, state reset,
 * and theme switching. Renders a minimal compact utility bar when `isEmbed` is active.
 */

import { ArrowLeft, BookmarkCheck, BookmarkPlus, ExternalLink, Moon, RotateCcw, Sparkles, Sun } from 'lucide-react';
import type { ThemeMode } from '../types/utm';

/** Props accepted by `Header`. */
interface HeaderProps {
  /** Active color theme (`'light'` or `'dark'`). */
  theme: ThemeMode;
  /** When `true`, renders only the compact action bar (omitting standalone brand chrome and theme toggle). */
  isEmbed?: boolean;
  /** Toggles between light and dark color themes in standalone mode. */
  onToggleTheme: () => void;
  /** Loads `createExampleToolState()` into the workspace. */
  onLoadExample: () => void;
  /** Copies the bookmarkable `#s=` URL to the clipboard. */
  onCopyBookmark: () => void;
  /** True briefly after `onCopyBookmark` succeeds. */
  bookmarkCopied: boolean;
  /** Resets all inputs and selections back to `createInitialToolState()`. */
  onReset: () => void;
}

/**
 * Sticky standalone navigation bar (or compact right-aligned embed action bar when `isEmbed` is `true`).
 */
export function Header({
  theme,
  isEmbed = false,
  onToggleTheme,
  onLoadExample,
  onCopyBookmark,
  bookmarkCopied,
  onReset,
}: HeaderProps) {
  if (isEmbed) {
    return (
      <div className="px-[4px] pt-1 pb-3">
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={onLoadExample}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-zinc-700 dark:hover:bg-zinc-800"
            title="Fill sample launch URL, campaign, and starter channels"
          >
            <Sparkles className="h-3.5 w-3.5 text-indigo-500" />
            <span>Try Example</span>
          </button>
          <button
            type="button"
            onClick={onCopyBookmark}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-zinc-700 dark:hover:bg-zinc-800"
            title="Copy bookmarkable link with your selected channels saved"
          >
            {bookmarkCopied ? (
              <>
                <BookmarkCheck className="h-3.5 w-3.5 text-emerald-500" />
                <span className="text-emerald-600 dark:text-emerald-400">Link Copied!</span>
              </>
            ) : (
              <>
                <BookmarkPlus className="h-3.5 w-3.5 text-zinc-500 dark:text-zinc-400" />
                <span>Save Setup</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={onReset}
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-zinc-200 bg-white text-zinc-500 transition hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            title="Reset all inputs to defaults"
            aria-label="Reset all inputs"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    );
  }
  return (
    <header className="sticky top-0 z-30 border-b border-zinc-200/80 bg-white/85 backdrop-blur-md dark:border-zinc-800/80 dark:bg-zinc-950/85">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
        <div className="flex items-center gap-3">
          <a
            href="/tools"
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-xl border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-600 transition hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            title="Back to all free DistriDash tools"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Tools</span>
          </a>
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-sm">
            <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M5 7h14M5 12h10M5 17h6"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
              />
              <circle cx="17.5" cy="17" r="2.5" fill="#10b981" />
            </svg>
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-base font-semibold tracking-tight text-zinc-950 sm:text-lg dark:text-zinc-50">
                Bulk Organic UTM Generator
              </h1>
              <a
                href="https://distridash.com/?utm_source=tools&utm_medium=free_tool&utm_campaign=bulk_organic_utm_generator"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[11px] font-medium text-zinc-600 transition hover:border-zinc-300 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:text-zinc-200"
              >
                <span>by DistriDash</span>
                <ExternalLink className="h-2.5 w-2.5" />
              </a>
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Create clean campaign links for Reddit, X, Show HN &amp; email in one click
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onLoadExample}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-zinc-700 dark:hover:bg-zinc-800"
            title="Fill sample launch URL, campaign, and starter channels"
          >
            <Sparkles className="h-3.5 w-3.5 text-indigo-500" />
            <span>Try Example</span>
          </button>

          <button
            type="button"
            onClick={onCopyBookmark}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-zinc-700 dark:hover:bg-zinc-800"
            title="Copy bookmarkable link with your selected channels saved"
          >
            {bookmarkCopied ? (
              <>
                <BookmarkCheck className="h-3.5 w-3.5 text-emerald-500" />
                <span className="text-emerald-600 dark:text-emerald-400">Link Copied!</span>
              </>
            ) : (
              <>
                <BookmarkPlus className="h-3.5 w-3.5 text-zinc-500 dark:text-zinc-400" />
                <span className="hidden sm:inline">Save Setup</span>
                <span className="sm:hidden">Save</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onReset}
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-zinc-200 bg-white text-zinc-500 transition hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            title="Reset all inputs to defaults"
            aria-label="Reset all inputs"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-zinc-200 bg-white text-zinc-600 transition hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            title={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
            aria-label="Toggle color theme"
          >
            {theme === 'light' ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>
    </header>
  );
}
