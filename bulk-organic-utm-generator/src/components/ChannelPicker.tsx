/**
 * @module components/ChannelPicker
 * @description Step 2 channel selection panel supporting preset toggle chips, group-level
 * All/Clear bulk actions, bulk subreddit parsing, custom X placements, arbitrary custom
 * UTM rows, and a 1-click Generate scroll/focus trigger.
 */

import { useState, type FormEvent } from 'react';
import { ChevronDown, ChevronRight, Plus, Trash2, Zap } from 'lucide-react';
import { CHANNEL_PRESETS, GROUP_META } from '../data/channels';
import { parseCustomXPlacement, parseSubredditTokens } from '../lib/sanitize';
import type {
  ChannelGroupId,
  CustomChannelRow,
  CustomSubreddit,
  CustomXPlacement,
  SanitizeOptions,
} from '../types/utm';

/** Props accepted by `ChannelPicker`. */
interface ChannelPickerProps {
  /** Active preset IDs from `CHANNEL_PRESETS`. */
  selectedPresetIds: string[];
  /** Custom subreddits added by the user. */
  customSubreddits: CustomSubreddit[];
  /** Custom X placements added by the user. */
  customXPlacements: CustomXPlacement[];
  /** Arbitrary custom channel rows added under "More Organic & Custom Channels". */
  customRows: CustomChannelRow[];
  /** Active sanitization options (used when slugifying custom X placements). */
  options: SanitizeOptions;
  /** Total link rows currently emitted by `generateAllLinks`. */
  totalGeneratedCount: number;
  /** Whether the destination URL passes `inspectDestinationUrl` validation. */
  isUrlValid: boolean;
  onTogglePreset: (id: string) => void;
  onSetGroupSelection: (group: Exclude<ChannelGroupId, 'custom'>, selectAll: boolean) => void;
  onAddCustomSubreddits: (tokens: Array<{ slug: string; display: string }>) => {
    addedCount: number;
    activatedPresetCount: number;
  };
  onToggleCustomSubreddit: (slug: string) => void;
  onRemoveCustomSubreddit: (slug: string) => void;
  onAddCustomXPlacement: (label: string, contentSlug: string) => void;
  onToggleCustomXPlacement: (id: string) => void;
  onRemoveCustomXPlacement: (id: string) => void;
  onAddCustomRow: (row: Omit<CustomChannelRow, 'id' | 'enabled'>) => void;
  onToggleCustomRow: (id: string) => void;
  onRemoveCustomRow: (id: string) => void;
  onGenerateClick: () => void;
  onClearAllChannels: () => void;
}

/**
 * Step 2 panel for selecting organic distribution presets and adding custom subreddits,
 * X placements, or custom UTM channel rows.
 */
export function ChannelPicker({
  selectedPresetIds,
  customSubreddits,
  customXPlacements,
  customRows,
  options,
  totalGeneratedCount,
  isUrlValid,
  onTogglePreset,
  onSetGroupSelection,
  onAddCustomSubreddits,
  onToggleCustomSubreddit,
  onRemoveCustomSubreddit,
  onAddCustomXPlacement,
  onToggleCustomXPlacement,
  onRemoveCustomXPlacement,
  onAddCustomRow,
  onToggleCustomRow,
  onRemoveCustomRow,
  onGenerateClick,
  onClearAllChannels,
}: ChannelPickerProps) {
  const [subInput, setSubInput] = useState('');
  const [subFeedback, setSubFeedback] = useState<string | null>(null);
  const [xInput, setXInput] = useState('');
  const [showMoreChannels, setShowMoreChannels] = useState(false);

  const [customLabel, setCustomLabel] = useState('');
  const [customSource, setCustomSource] = useState('');
  const [customMedium, setCustomMedium] = useState('social');
  const [customContent, setCustomContent] = useState('');
  const [customTerm, setCustomTerm] = useState('');

  const selectedSet = new Set(selectedPresetIds);

  const handleAddSubreddits = (e: FormEvent) => {
    e.preventDefault();
    const tokens = parseSubredditTokens(subInput);
    if (tokens.length === 0) {
      setSubFeedback('Enter a valid subreddit name (e.g. r/nextjs or sideproject).');
      return;
    }

    const { addedCount, activatedPresetCount } = onAddCustomSubreddits(tokens);
    setSubInput('');

    if (addedCount > 0 && activatedPresetCount > 0) {
      setSubFeedback(`Added ${addedCount} custom sub(s) and enabled ${activatedPresetCount} preset(s).`);
    } else if (addedCount > 0) {
      setSubFeedback(`Added ${addedCount} custom subreddit${addedCount > 1 ? 's' : ''}.`);
    } else if (activatedPresetCount > 0) {
      setSubFeedback(`Enabled matching preset subreddit${activatedPresetCount > 1 ? 's' : ''}.`);
    } else {
      setSubFeedback('Already in your list.');
    }
  };

  const handleAddXPlacement = (e: FormEvent) => {
    e.preventDefault();
    const parsed = parseCustomXPlacement(xInput, {
      separator: options.separator,
      lowercase: options.lowercase,
    });
    if (!parsed) {
      return;
    }
    onAddCustomXPlacement(parsed.label, parsed.contentSlug);
    setXInput('');
  };

  const handleAddCustomRow = (e: FormEvent) => {
    e.preventDefault();
    if (!customSource.trim() || !customMedium.trim()) {
      return;
    }
    onAddCustomRow({
      label: customLabel.trim() || customSource.trim(),
      utmSource: customSource.trim(),
      utmMedium: customMedium.trim(),
      utmContent: customContent.trim(),
      utmTerm: customTerm.trim(),
    });
    setCustomLabel('');
    setCustomSource('');
    setCustomContent('');
    setCustomTerm('');
  };

  const renderGroupHeader = (
    group: Exclude<ChannelGroupId, 'custom'>,
    extraSelectedCount = 0
  ) => {
    const presets = CHANNEL_PRESETS.filter((p) => p.group === group);
    const activeCount =
      presets.filter((p) => selectedSet.has(p.id)).length + extraSelectedCount;

    return (
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className={`h-2 w-2 rounded-full ${GROUP_META[group].dotClass}`} />
          <h3 className="text-xs font-semibold tracking-wide text-zinc-800 uppercase dark:text-zinc-200">
            {GROUP_META[group].title}
          </h3>
          {activeCount > 0 && (
            <span className="rounded-full bg-zinc-100 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
              {activeCount}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 text-[11px]">
          <button
            type="button"
            onClick={() => onSetGroupSelection(group, true)}
            className="font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 dark:hover:text-indigo-300"
          >
            All
          </button>
          <span className="text-zinc-300 dark:text-zinc-700">·</span>
          <button
            type="button"
            onClick={() => onSetGroupSelection(group, false)}
            className="font-medium text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
          >
            Clear
          </button>
        </div>
      </div>
    );
  };

  const renderPresetChips = (group: Exclude<ChannelGroupId, 'custom'>) => {
    const presets = CHANNEL_PRESETS.filter((p) => p.group === group);
    return (
      <div className="flex flex-wrap gap-1.5">
        {presets.map((preset) => {
          const isSelected = selectedSet.has(preset.id);
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => onTogglePreset(preset.id)}
              aria-pressed={isSelected}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                isSelected
                  ? 'border-indigo-500 bg-indigo-50 text-indigo-700 shadow-2xs dark:border-indigo-500/80 dark:bg-indigo-950/60 dark:text-indigo-200'
                  : 'border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-950/50 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:bg-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  isSelected ? 'bg-indigo-600 dark:bg-indigo-400' : 'bg-zinc-300 dark:bg-zinc-700'
                }`}
              />
              <span>{preset.label}</span>
            </button>
          );
        })}
      </div>
    );
  };

  const activeCustomSubCount = customSubreddits.filter((s) => s.selected).length;
  const activeCustomXCount = customXPlacements.filter((x) => x.selected).length;
  const activeMoreCount =
    CHANNEL_PRESETS.filter((p) => p.group === 'more' && selectedSet.has(p.id)).length +
    customRows.filter((r) => r.enabled).length;

  return (
    <section className="rounded-2xl border border-zinc-200/90 bg-white p-4 shadow-sm sm:p-5 dark:border-zinc-800 dark:bg-zinc-900/75">
      <div className="mb-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-indigo-600 text-[11px] font-bold text-white">
            2
          </span>
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Pick Organic Channels
          </h2>
        </div>
        <button
          type="button"
          onClick={onClearAllChannels}
          className="text-[11px] font-medium text-zinc-500 transition hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
        >
          Clear all
        </button>
      </div>

      <div className="space-y-5">
        {/* Reddit Subreddits + Custom Subs */}
        <div>
          {renderGroupHeader('reddit', activeCustomSubCount)}
          {renderPresetChips('reddit')}

          <form onSubmit={handleAddSubreddits} className="mt-2.5 flex gap-1.5">
            <input
              id="custom-subreddits-input"
              name="customSubreddits"
              type="text"
              value={subInput}
              onChange={(e) => {
                setSubInput(e.target.value);
                if (subFeedback) setSubFeedback(null);
              }}
              onPaste={(e) => {
                // Single-line `<input>` collapses pasted newlines in browsers; convert newline-separated
                // subreddit lists into comma-delimited entries before `parseSubredditTokens` runs on submit.
                const pasted = e.clipboardData.getData('text');
                if (/[\r\n]/.test(pasted)) {
                  e.preventDefault();
                  const normalized = pasted
                    .split(/[\r\n]+/)
                    .map((line) => line.trim())
                    .filter(Boolean)
                    .join(', ');
                  setSubInput((prev) => (prev.trim() ? `${prev.trim()}, ${normalized}` : normalized));
                  if (subFeedback) setSubFeedback(null);
                }
              }}
              placeholder="Add custom subs (e.g. r/nextjs, typescript or Reddit URL)"
              className="min-w-0 flex-1 rounded-lg border border-zinc-200 bg-zinc-50/70 px-2.5 py-1.5 text-xs text-zinc-900 placeholder-zinc-400 transition outline-none focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder-zinc-500"
            />
            <button
              type="submit"
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-100 px-2.5 py-1.5 text-xs font-medium text-zinc-800 transition hover:bg-zinc-200 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add</span>
            </button>
          </form>

          {subFeedback && (
            <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">{subFeedback}</p>
          )}

          {customSubreddits.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {customSubreddits.map((sub) => (
                <div
                  key={sub.slug}
                  className={`inline-flex items-center overflow-hidden rounded-lg border text-xs font-medium transition ${
                    sub.selected
                      ? 'border-orange-400 bg-orange-50 text-orange-800 dark:border-orange-700 dark:bg-orange-950/60 dark:text-orange-200'
                      : 'border-zinc-200 bg-white text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950/50 dark:text-zinc-400'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onToggleCustomSubreddit(sub.slug)}
                    className="px-2.5 py-1"
                  >
                    {sub.display}
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveCustomSubreddit(sub.slug)}
                    className="border-l border-current/15 px-1.5 py-1 opacity-70 hover:opacity-100"
                    aria-label={`Remove ${sub.display}`}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* X (Twitter) */}
        <div className="border-t border-zinc-100 pt-4 dark:border-zinc-800/80">
          {renderGroupHeader('x', activeCustomXCount)}
          {renderPresetChips('x')}

          <form onSubmit={handleAddXPlacement} className="mt-2.5 flex gap-1.5">
            <input
              id="custom-x-placement-input"
              name="customXPlacement"
              type="text"
              value={xInput}
              onChange={(e) => setXInput(e.target.value)}
              placeholder="Custom X placement (e.g. Quote Tweet, DM)"
              className="min-w-0 flex-1 rounded-lg border border-zinc-200 bg-zinc-50/70 px-2.5 py-1.5 text-xs text-zinc-900 placeholder-zinc-400 transition outline-none focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder-zinc-500"
            />
            <button
              type="submit"
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-100 px-2.5 py-1.5 text-xs font-medium text-zinc-800 transition hover:bg-zinc-200 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add</span>
            </button>
          </form>

          {customXPlacements.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {customXPlacements.map((item) => (
                <div
                  key={item.id}
                  className={`inline-flex items-center overflow-hidden rounded-lg border text-xs font-medium transition ${
                    item.selected
                      ? 'border-zinc-700 bg-zinc-900 text-white dark:border-zinc-300 dark:bg-zinc-100 dark:text-zinc-900'
                      : 'border-zinc-200 bg-white text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950/50 dark:text-zinc-400'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onToggleCustomXPlacement(item.id)}
                    className="px-2.5 py-1"
                  >
                    {item.label}
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveCustomXPlacement(item.id)}
                    className="border-l border-current/20 px-1.5 py-1 opacity-70 hover:opacity-100"
                    aria-label={`Remove ${item.label}`}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Hacker News */}
        <div className="border-t border-zinc-100 pt-4 dark:border-zinc-800/80">
          {renderGroupHeader('hackernews')}
          {renderPresetChips('hackernews')}
        </div>

        {/* Email */}
        <div className="border-t border-zinc-100 pt-4 dark:border-zinc-800/80">
          {renderGroupHeader('email')}
          {renderPresetChips('email')}
        </div>

        {/* More / Custom Channels */}
        <div className="border-t border-zinc-100 pt-4 dark:border-zinc-800/80">
          <button
            type="button"
            onClick={() => setShowMoreChannels((prev) => !prev)}
            className="flex w-full items-center justify-between text-left text-xs font-medium text-zinc-600 transition hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
          >
            <span className="inline-flex items-center gap-1.5">
              {showMoreChannels ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
              <span>More Organic &amp; Custom Channels (LinkedIn, Product Hunt, Custom)</span>
            </span>
            {activeMoreCount > 0 && (
              <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                {activeMoreCount} active
              </span>
            )}
          </button>

          {showMoreChannels && (
            <div className="mt-3 space-y-3">
              {renderPresetChips('more')}

              <form
                onSubmit={handleAddCustomRow}
                className="space-y-2 rounded-lg border border-zinc-200 bg-zinc-50/70 p-3 dark:border-zinc-800 dark:bg-zinc-950/60"
              >
                <div className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
                  + Add Custom UTM Channel
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    id="custom-channel-label"
                    name="customChannelLabel"
                    type="text"
                    value={customLabel}
                    onChange={(e) => setCustomLabel(e.target.value)}
                    placeholder="Label (e.g. Discord)"
                    className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 placeholder-zinc-400 outline-none focus:border-indigo-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                  />
                  <input
                    id="custom-channel-source"
                    name="customChannelSource"
                    type="text"
                    value={customSource}
                    onChange={(e) => setCustomSource(e.target.value)}
                    placeholder="utm_source * (e.g. discord)"
                    required
                    className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 placeholder-zinc-400 outline-none focus:border-indigo-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                  />
                  <input
                    id="custom-channel-medium"
                    name="customChannelMedium"
                    type="text"
                    value={customMedium}
                    onChange={(e) => setCustomMedium(e.target.value)}
                    placeholder="utm_medium * (e.g. community)"
                    required
                    className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 placeholder-zinc-400 outline-none focus:border-indigo-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                  />
                  <input
                    id="custom-channel-content"
                    name="customChannelContent"
                    type="text"
                    value={customContent}
                    onChange={(e) => setCustomContent(e.target.value)}
                    placeholder="utm_content (e.g. showcase)"
                    className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 placeholder-zinc-400 outline-none focus:border-indigo-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                  />
                </div>
                <div className="flex gap-2">
                  <input
                    id="custom-channel-term"
                    name="customChannelTerm"
                    type="text"
                    value={customTerm}
                    onChange={(e) => setCustomTerm(e.target.value)}
                    placeholder="utm_term (optional)"
                    className="min-w-0 flex-1 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 placeholder-zinc-400 outline-none focus:border-indigo-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Row</span>
                  </button>
                </div>
              </form>

              {customRows.length > 0 && (
                <div className="space-y-1.5">
                  {customRows.map((row) => (
                    <div
                      key={row.id}
                      className="flex items-center justify-between rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs dark:border-zinc-800 dark:bg-zinc-950/60"
                    >
                      <label className="flex cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          checked={row.enabled}
                          onChange={() => onToggleCustomRow(row.id)}
                          className="h-3.5 w-3.5 rounded border-zinc-300 text-indigo-600"
                        />
                        <span className="font-medium text-zinc-900 dark:text-zinc-100">
                          {row.label}
                        </span>
                        <span className="font-mono text-[11px] text-zinc-500">
                          {row.utmSource} / {row.utmMedium}
                          {row.utmContent ? ` / ${row.utmContent}` : ''}
                        </span>
                      </label>
                      <button
                        type="button"
                        onClick={() => onRemoveCustomRow(row.id)}
                        className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-rose-600 dark:hover:bg-zinc-800 dark:hover:text-rose-400"
                        aria-label={`Delete ${row.label}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Explicit 1-Click Generate Trigger */}
      <div className="mt-5 border-t border-zinc-100 pt-4 dark:border-zinc-800">
        <button
          type="button"
          onClick={onGenerateClick}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:from-indigo-700 hover:to-violet-700 active:scale-[0.99]"
        >
          <Zap className="h-3.5 w-3.5" />
          <span>
            {isUrlValid
              ? `Generate ${totalGeneratedCount} Standardized UTM Link${totalGeneratedCount === 1 ? '' : 's'}`
              : 'Enter Destination URL to Generate Links'}
          </span>
        </button>
      </div>
    </section>
  );
}
