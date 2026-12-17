/**
 * @module App
 * @description Root application shell orchestrating persisted `ToolState`, theme synchronization,
 * derived URL inspection/link generation, bookmark link sharing, and two-column configuration/output layout.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { ChannelPicker } from './components/ChannelPicker';
import { DistriDashBridge } from './components/DistriDashBridge';
import { Header } from './components/Header';
import { OutputWorkbench } from './components/OutputWorkbench';
import { UrlCampaignCard } from './components/UrlCampaignCard';
import {
  CHANNEL_PRESETS,
  createExampleToolState,
  createInitialToolState,
} from './data/channels';
import { copyTextToClipboard } from './lib/export';
import {
  getEmbedBookmarkBaseUrl,
  isEmbedMode,
  observeEmbedHeight,
  subscribeToParentTheme,
} from '../../shared/embed';
import { sanitizeUtmValue } from './lib/sanitize';
import { generateAllLinks, inspectDestinationUrl } from './lib/urlBuilder';
import {
  encodeStateToHash,
  loadInitialTheme,
  loadInitialToolState,
  persistToolState,
  saveTheme,
} from './lib/urlState';
import type {
  ChannelGroupId,
  CustomChannelRow,
  RowOverride,
  ThemeMode,
  ToolState,
} from './types/utm';

/**
 * Root React component for the Bulk Organic UTM Generator.
 * Coordinates client-side state hydration, debounced persistence (`localStorage` + `#s=` hash),
 * embed iframe resize/theme hooks, and channel selection handlers.
 */
export function App() {
  const [state, setState] = useState<ToolState>(() => loadInitialToolState().state);
  const [theme, setTheme] = useState<ThemeMode>(() => loadInitialTheme());
  const [bookmarkCopied, setBookmarkCopied] = useState(false);
  const [highlightFlash, setHighlightFlash] = useState(false);
  const embed = isEmbedMode();

  const shellRef = useRef<HTMLDivElement>(null);
  const urlInputRef = useRef<HTMLInputElement>(null);
  const outputRef = useRef<HTMLDivElement>(null);

  // Sync theme updates and container height changes when hosted inside the DistriDash embed iframe.
  useEffect(() => subscribeToParentTheme(setTheme), []);
  useEffect(() => observeEmbedHeight(shellRef.current), []);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    saveTheme(theme);
  }, [theme]);

  // Debounce serialization (150 ms) to avoid synchronous Base64URL + replaceState work on every keystroke.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      persistToolState(state);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [state]);

  const parsedUrl = useMemo(
    () => inspectDestinationUrl(state.destinationUrl),
    [state.destinationUrl]
  );

  const sanitizedCampaign = useMemo(
    () =>
      sanitizeUtmValue(state.campaign, {
        separator: state.options.separator,
        lowercase: state.options.lowercase,
      }),
    [state.campaign, state.options.separator, state.options.lowercase]
  );

  const generatedLinks = useMemo(
    () => generateAllLinks(state, parsedUrl),
    [state, parsedUrl]
  );

  const handleTogglePreset = (id: string) => {
    setState((prev) => {
      const exists = prev.selectedPresetIds.includes(id);
      return {
        ...prev,
        selectedPresetIds: exists
          ? prev.selectedPresetIds.filter((item) => item !== id)
          : [...prev.selectedPresetIds, id],
      };
    });
  };

  const handleSetGroupSelection = (
    group: Exclude<ChannelGroupId, 'custom'>,
    selectAll: boolean
  ) => {
    const groupIds = CHANNEL_PRESETS.filter((p) => p.group === group).map((p) => p.id);
    const groupIdSet = new Set(groupIds);

    setState((prev) => {
      const remaining = prev.selectedPresetIds.filter((id) => !groupIdSet.has(id));
      const nextPresetIds = selectAll ? [...remaining, ...groupIds] : remaining;

      return {
        ...prev,
        selectedPresetIds: nextPresetIds,
        customSubreddits:
          group === 'reddit'
            ? prev.customSubreddits.map((s) => ({ ...s, selected: selectAll }))
            : prev.customSubreddits,
        customXPlacements:
          group === 'x'
            ? prev.customXPlacements.map((x) => ({ ...x, selected: selectAll }))
            : prev.customXPlacements,
      };
    });
  };

  const handleAddCustomSubreddits = (tokens: Array<{ slug: string; display: string }>) => {
    // Activate matching curated Reddit presets instead of creating duplicate custom subreddit chips.
    const presetSubMap = new Map(
      CHANNEL_PRESETS.filter((p) => p.group === 'reddit').map((p) => [
        p.utmContent.replace(/^r_/, ''),
        p.id,
      ])
    );

    const nextSelected = new Set(state.selectedPresetIds);
    const existingCustomMap = new Map(state.customSubreddits.map((s) => [s.slug, s]));
    let addedCount = 0;
    let activatedPresetCount = 0;

    for (const token of tokens) {
      const matchingPresetId = presetSubMap.get(token.slug);
      if (matchingPresetId) {
        if (!nextSelected.has(matchingPresetId)) {
          nextSelected.add(matchingPresetId);
          activatedPresetCount++;
        }
        continue;
      }

      const existingCustom = existingCustomMap.get(token.slug);
      if (existingCustom) {
        if (!existingCustom.selected) {
          existingCustomMap.set(token.slug, { ...existingCustom, selected: true });
          addedCount++;
        }
        continue;
      }

      existingCustomMap.set(token.slug, {
        slug: token.slug,
        display: token.display,
        selected: true,
      });
      addedCount++;
    }

    const updatedPresetIds = Array.from(nextSelected);
    const updatedCustomSubreddits = Array.from(existingCustomMap.values());

    setState((prev) => ({
      ...prev,
      selectedPresetIds: updatedPresetIds,
      customSubreddits: updatedCustomSubreddits,
    }));

    return { addedCount, activatedPresetCount };
  };

  const handleToggleCustomSubreddit = (slug: string) => {
    setState((prev) => ({
      ...prev,
      customSubreddits: prev.customSubreddits.map((s) =>
        s.slug === slug ? { ...s, selected: !s.selected } : s
      ),
    }));
  };

  const handleRemoveCustomSubreddit = (slug: string) => {
    setState((prev) => ({
      ...prev,
      customSubreddits: prev.customSubreddits.filter((s) => s.slug !== slug),
    }));
  };

  const handleAddCustomXPlacement = (label: string, contentSlug: string) => {
    setState((prev) => {
      if (prev.customXPlacements.some((x) => x.contentSlug === contentSlug)) {
        return {
          ...prev,
          customXPlacements: prev.customXPlacements.map((x) =>
            x.contentSlug === contentSlug ? { ...x, selected: true } : x
          ),
        };
      }
      return {
        ...prev,
        customXPlacements: [
          ...prev.customXPlacements,
          {
            id: `x-custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            label,
            contentSlug,
            selected: true,
          },
        ],
      };
    });
  };

  const handleToggleCustomXPlacement = (id: string) => {
    setState((prev) => ({
      ...prev,
      customXPlacements: prev.customXPlacements.map((x) =>
        x.id === id ? { ...x, selected: !x.selected } : x
      ),
    }));
  };

  const handleRemoveCustomXPlacement = (id: string) => {
    setState((prev) => ({
      ...prev,
      customXPlacements: prev.customXPlacements.filter((x) => x.id !== id),
    }));
  };

  const handleAddCustomRow = (row: Omit<CustomChannelRow, 'id' | 'enabled'>) => {
    setState((prev) => ({
      ...prev,
      customRows: [
        ...prev.customRows,
        {
          ...row,
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          enabled: true,
        },
      ],
    }));
  };

  const handleToggleCustomRow = (id: string) => {
    setState((prev) => ({
      ...prev,
      customRows: prev.customRows.map((r) =>
        r.id === id ? { ...r, enabled: !r.enabled } : r
      ),
    }));
  };

  const handleRemoveCustomRow = (id: string) => {
    setState((prev) => ({
      ...prev,
      customRows: prev.customRows.filter((r) => r.id !== id),
    }));
  };

  const handleUpdateOverride = (id: string, next: RowOverride | null) => {
    setState((prev) => {
      const updated = { ...prev.rowOverrides };
      if (next === null) {
        // Removing the key restores fallback behavior (preset/global term & default content).
        delete updated[id];
      } else {
        updated[id] = next;
      }
      return {
        ...prev,
        rowOverrides: updated,
      };
    });
  };

  const handleClearAllChannels = () => {
    setState((prev) => ({
      ...prev,
      selectedPresetIds: [],
      customSubreddits: prev.customSubreddits.map((s) => ({ ...s, selected: false })),
      customXPlacements: prev.customXPlacements.map((x) => ({ ...x, selected: false })),
      customRows: prev.customRows.map((r) => ({ ...r, enabled: false })),
    }));
  };

  const handleSelectStarterChannels = () => {
    const starterIds = CHANNEL_PRESETS.filter((p) => p.defaultSelected).map((p) => p.id);
    setState((prev) => ({
      ...prev,
      selectedPresetIds: starterIds,
    }));
  };

  const handleCopyBookmark = async () => {
    const hash = encodeStateToHash(state);
    // In embed mode, resolve the parent page URL so shared bookmarks point to the host route rather than `/embed/...`.
    const fullBookmarkUrl = `${getEmbedBookmarkBaseUrl()}${hash}`;
    const ok = await copyTextToClipboard(fullBookmarkUrl);
    if (ok) {
      setBookmarkCopied(true);
      window.setTimeout(() => setBookmarkCopied(false), 2000);
    }
  };

  const handleGenerateClick = () => {
    // Steer the user straight to the URL input when validation fails; otherwise scroll to and flash the live output.
    if (!parsedUrl.isValid) {
      urlInputRef.current?.focus();
      urlInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    outputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setHighlightFlash(true);
    window.setTimeout(() => setHighlightFlash(false), 900);
  };

  return (
    <div
      ref={shellRef}
      className={
        embed
          ? 'bg-transparent text-zinc-950 dark:text-zinc-50'
          : 'min-h-screen bg-zinc-50 text-zinc-950 dark:bg-zinc-950 dark:text-zinc-50'
      }
    >
      <Header
        theme={theme}
        isEmbed={embed}
        onToggleTheme={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
        onLoadExample={() => setState(createExampleToolState())}
        onCopyBookmark={handleCopyBookmark}
        bookmarkCopied={bookmarkCopied}
        onReset={() => setState(createInitialToolState())}
      />

      <main className={embed ? 'w-full px-[4px] pb-4' : 'mx-auto max-w-7xl px-4 py-6 sm:px-6'}>
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
          {/* Left Configuration Rail */}
          <div className="space-y-5 lg:col-span-5">
            <UrlCampaignCard
              destinationUrl={state.destinationUrl}
              campaign={state.campaign}
              globalTerm={state.globalTerm}
              options={state.options}
              parsedUrl={parsedUrl}
              urlInputRef={urlInputRef}
              onDestinationUrlChange={(val) =>
                setState((prev) => ({ ...prev, destinationUrl: val }))
              }
              onCampaignChange={(val) => setState((prev) => ({ ...prev, campaign: val }))}
              onGlobalTermChange={(val) => setState((prev) => ({ ...prev, globalTerm: val }))}
              onOptionsChange={(next) => setState((prev) => ({ ...prev, options: next }))}
            />

            <ChannelPicker
              selectedPresetIds={state.selectedPresetIds}
              customSubreddits={state.customSubreddits}
              customXPlacements={state.customXPlacements}
              customRows={state.customRows}
              options={state.options}
              totalGeneratedCount={generatedLinks.length}
              isUrlValid={parsedUrl.isValid}
              onTogglePreset={handleTogglePreset}
              onSetGroupSelection={handleSetGroupSelection}
              onAddCustomSubreddits={handleAddCustomSubreddits}
              onToggleCustomSubreddit={handleToggleCustomSubreddit}
              onRemoveCustomSubreddit={handleRemoveCustomSubreddit}
              onAddCustomXPlacement={handleAddCustomXPlacement}
              onToggleCustomXPlacement={handleToggleCustomXPlacement}
              onRemoveCustomXPlacement={handleRemoveCustomXPlacement}
              onAddCustomRow={handleAddCustomRow}
              onToggleCustomRow={handleToggleCustomRow}
              onRemoveCustomRow={handleRemoveCustomRow}
              onGenerateClick={handleGenerateClick}
              onClearAllChannels={handleClearAllChannels}
            />
          </div>

          {/* Right Live Output Workbench */}
          <div ref={outputRef} className="space-y-5 lg:col-span-7">
            <OutputWorkbench
              links={generatedLinks}
              parsedUrl={parsedUrl}
              sanitizedCampaign={sanitizedCampaign}
              rowOverrides={state.rowOverrides}
              highlightFlash={highlightFlash}
              onUpdateOverride={handleUpdateOverride}
              onLoadExample={() => setState(createExampleToolState())}
              onSelectStarterChannels={handleSelectStarterChannels}
            />

            <DistriDashBridge />
          </div>
        </div>
      </main>
    </div>
  );
}

export default App;
