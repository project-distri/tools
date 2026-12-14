/**
 * @module components/MilestoneControls
 * Tabbed Left Configuration Studio (`Milestone` | `Curve & Data` | `Brand & Style`).
 *
 * Architectural Role:
 * - Binds every milestone template (`MILESTONE_TEMPLATES`), layout mode (`hero-curve`,
 *   `attribution`, `launch-update`), custom channel breakdown editor, dual-mode growth curve
 *   editor, and visual theme selector cleanly onto `MilestoneCardState`.
 * - Houses the Stripe-gated `Verified MRR Badge` trigger (opening `VerifiedBadgeModal`) so
 *   verified checkmarks can never be self-stamped onto fake numbers.
 */
import { BarChart3, Lock, Plus, Rocket, ShieldCheck, Trash2, TrendingUp, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { computeNormalizedChannels } from '../engine/attributionMath';
import { parseSeriesInput } from '../engine/sparkline';
import { readLogoFileAsDataUrl } from '../lib/logoLoader';
import { DEFAULT_CHANNEL_PALETTE, MILESTONE_TEMPLATES } from '../presets/milestones';
import { CARD_THEMES } from '../presets/themes';
import type {
  BackgroundTextureId,
  CardLayoutMode,
  CurvePresetId,
  MilestoneCardState,
} from '../types/card';

export type ControlsTabId = 'milestone' | 'curve' | 'style';

interface MilestoneControlsProps {
  state: MilestoneCardState;
  activeTab: ControlsTabId;
  onTabChange: (tab: ControlsTabId) => void;
  onChange: (updater: (prev: MilestoneCardState) => MilestoneCardState) => void;
  onOpenVerifiedModal: () => void;
}

const CURVE_SHAPES: Array<{ id: CurvePresetId; label: string; desc: string }> = [
  { id: 'steady-climb', label: 'Steady Climb', desc: 'Consistent compounding slope' },
  { id: 'hockey-stick', label: 'Hockey Stick', desc: 'Slow build then breakout inflection' },
  { id: 'breakout-spike', label: 'Launch Spike', desc: 'Step jump into elevated plateau' },
  { id: 'v-recovery', label: 'Turnaround', desc: 'Pivot dip into sharp recovery' },
  { id: 'none', label: 'Hide Curve', desc: 'Text & KPI card only' },
];

const TEXTURE_OPTIONS: Array<{ id: BackgroundTextureId; label: string }> = [
  { id: 'glow', label: 'Glow' },
  { id: 'dots', label: 'Dots' },
  { id: 'grid', label: 'Grid' },
  { id: 'solid', label: 'Clean' },
];

export function MilestoneControls({
  state,
  activeTab,
  onTabChange,
  onChange,
  onOpenVerifiedModal,
}: MilestoneControlsProps) {
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const [logoError, setLogoError] = useState<string | null>(null);

  const patchState = (patch: Partial<MilestoneCardState>) => {
    onChange((prev) => ({ ...prev, ...patch }));
  };

  const handleUploadLogo = async (file: File | undefined) => {
    if (!file) return;
    setLogoError(null);
    try {
      const dataUrl = await readLogoFileAsDataUrl(file);
      patchState({ logoMode: 'uploaded', uploadedLogoDataUrl: dataUrl });
    } catch (err) {
      setLogoError(err instanceof Error ? err.message : 'Failed to load logo image');
    }
  };

  const normalizedChannels = computeNormalizedChannels(state.channels);
  const parsedCustomPoints = parseSeriesInput(state.customSeriesInput);

  const handleCustomSeriesChange = (raw: string) => {
    const pts = parseSeriesInput(raw);
    patchState({
      customSeriesInput: raw,
      curveMode: pts.length >= 2 || raw.trim().length > 0 ? 'custom' : state.curveMode,
      layoutMode: 'hero-curve',
    });
  };

  const syncPointsToSeries = (nextPoints: number[]) => {
    patchState({
      customSeriesInput: nextPoints.join(', '),
      curveMode: 'custom',
      layoutMode: 'hero-curve',
    });
  };

  const handleAddCurvePoint = () => {
    if (parsedCustomPoints.length === 0) {
      syncPointsToSeries([0, 100]);
      return;
    }
    const last = parsedCustomPoints[parsedCustomPoints.length - 1] ?? 0;
    const step = parsedCustomPoints.length >= 2
      ? Math.max(10, Math.round(last - (parsedCustomPoints[parsedCustomPoints.length - 2] ?? 0)))
      : Math.max(50, Math.round(last * 0.4));
    if (parsedCustomPoints.length >= 36) return;
    syncPointsToSeries([...parsedCustomPoints, Math.max(0, Math.round(last + step))]);
  };

  const renderManualCurveHint = (compact: boolean) => {
    if (state.curveMode === 'custom') {
      if (parsedCustomPoints.length < 2) {
        return (
          <span className="font-mono-num text-[10px] font-medium text-amber-600 dark:text-amber-400">
            Enter 2+ numbers
          </span>
        );
      }
      return (
        <span className="font-mono-num rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
          {compact ? `${parsedCustomPoints.length} pts live` : `Active · ${parsedCustomPoints.length} pts live`}
        </span>
      );
    }

    if (parsedCustomPoints.length >= 2) {
      return (
        <button
          type="button"
          onClick={() => patchState({ curveMode: 'custom', layoutMode: 'hero-curve' })}
          className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-500/15 dark:text-indigo-300"
        >
          Use my {parsedCustomPoints.length} numbers
        </button>
      );
    }

    return (
      <span className="text-[10px] text-zinc-400">
        {compact ? 'Optional · overrides preset' : 'Typing numbers overrides preset automatically'}
      </span>
    );
  };

  return (
    <section className="overflow-hidden rounded-2xl border border-zinc-200/90 bg-white shadow-xs dark:border-zinc-800 dark:bg-zinc-900/60">
      {/* Top 3-Tab Switcher */}
      <div
        className="grid grid-cols-3 border-b border-zinc-200 bg-zinc-50/70 p-1.5 dark:border-zinc-800 dark:bg-zinc-950/60"
        role="tablist"
        aria-label="Milestone editor tabs"
      >
        {(
          [
            { id: 'milestone', label: 'Milestone & Copy' },
            { id: 'curve', label: 'Curve & Data' },
            { id: 'style', label: 'Brand & Style' },
          ] as const
        ).map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onTabChange(tab.id)}
              className={`studio-focus rounded-xl py-1.5 text-xs font-semibold transition ${
                active
                  ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                  : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div className="space-y-4 p-4 sm:p-5">
        {activeTab === 'milestone' && (
          <>
            {/* Curated SaaS Milestone Templates */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                  12 SaaS Milestone Presets
                </span>
                <span className="text-[10px] text-zinc-400">1-click fill</span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {MILESTONE_TEMPLATES.map((tpl) => {
                  const active = state.milestoneTemplateId === tpl.id;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() =>
                        onChange((prev) => ({
                          ...prev,
                          milestoneTemplateId: tpl.id,
                          ...tpl.patch,
                        }))
                      }
                      className={`studio-focus truncate rounded-lg border px-2 py-1.5 text-[11px] font-medium transition ${
                        active
                          ? 'border-indigo-600 bg-indigo-600 text-white'
                          : 'border-zinc-200 bg-zinc-50/70 text-zinc-700 hover:border-zinc-300 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-300 dark:hover:bg-zinc-800'
                      }`}
                    >
                      {tpl.shortLabel}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Card Layout Archetype Selector */}
            <div>
              <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                Card Layout
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'hero-curve', label: 'Hero + Curve', Icon: TrendingUp },
                    { id: 'attribution', label: 'Revenue + Channels', Icon: BarChart3 },
                    { id: 'launch-update', label: 'Launch / Shipped', Icon: Rocket },
                  ] as Array<{ id: CardLayoutMode; label: string; Icon: typeof TrendingUp }>
                ).map(({ id, label, Icon }) => {
                  const active = state.layoutMode === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => patchState({ layoutMode: id })}
                      className={`studio-focus flex items-center justify-center gap-1 rounded-xl border py-2 text-[11px] font-semibold transition ${
                        active
                          ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-500/15 dark:text-indigo-300'
                          : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Real Anti-Fake-MRR Stripe-Gated Verified Badge Hook */}
            <button
              type="button"
              onClick={onOpenVerifiedModal}
              className="studio-focus flex w-full items-center justify-between rounded-xl border border-emerald-200/80 bg-emerald-50/60 px-3 py-2 text-left transition hover:bg-emerald-50 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:hover:bg-emerald-500/15"
            >
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <div>
                  <div className="text-[11px] font-semibold text-zinc-900 dark:text-zinc-100">
                    ✓ Verified via DistriDash Badge
                  </div>
                  <div className="text-[10px] text-zinc-500 dark:text-zinc-400">
                    Stripe-backed authenticity — cannot be manually typed
                  </div>
                </div>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-emerald-300/70 bg-white px-2 py-1 text-[10px] font-semibold text-emerald-700 dark:border-emerald-500/40 dark:bg-zinc-900 dark:text-emerald-300">
                <Lock className="h-2.5 w-2.5" />
                <span>Connect</span>
              </span>
            </button>

            {/* Primary Milestone Inputs */}
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label
                  htmlFor="mrr-badge-input"
                  className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400"
                >
                  Milestone Badge
                </label>
                <input
                  id="mrr-badge-input"
                  name="mrr-badge-input"
                  type="text"
                  value={state.milestoneBadge}
                  onChange={(e) => patchState({ milestoneBadge: e.target.value })}
                  placeholder="e.g. $1,000 MRR"
                  className="studio-focus h-9 w-full rounded-xl border border-zinc-200 bg-zinc-50/50 px-3 text-xs text-zinc-900 placeholder:text-zinc-400 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100"
                />
              </div>
              <div>
                <label
                  htmlFor="mrr-time-window"
                  className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400"
                >
                  Timeline Tag
                </label>
                <input
                  id="mrr-time-window"
                  name="mrr-time-window"
                  type="text"
                  value={state.timeWindow}
                  onChange={(e) => patchState({ timeWindow: e.target.value })}
                  placeholder="e.g. Month 4 · Bootstrapped"
                  className="studio-focus h-9 w-full rounded-xl border border-zinc-200 bg-zinc-50/50 px-3 text-xs text-zinc-900 placeholder:text-zinc-400 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div className="col-span-2">
                <label
                  htmlFor="mrr-hero-metric"
                  className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400"
                >
                  Hero Metric
                </label>
                <input
                  id="mrr-hero-metric"
                  name="mrr-hero-metric"
                  type="text"
                  value={state.heroMetric}
                  onChange={(e) => patchState({ heroMetric: e.target.value })}
                  placeholder="e.g. $1,040"
                  className="font-mono-num studio-focus h-9 w-full rounded-xl border border-zinc-200 bg-zinc-50/50 px-3 text-sm font-bold text-zinc-900 placeholder:font-normal placeholder:text-zinc-400 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100"
                />
              </div>
              <div>
                <label
                  htmlFor="mrr-hero-delta"
                  className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400"
                >
                  Delta (+/-)
                </label>
                <input
                  id="mrr-hero-delta"
                  name="mrr-hero-delta"
                  type="text"
                  value={state.heroDelta}
                  onChange={(e) => patchState({ heroDelta: e.target.value })}
                  placeholder="+42% MoM"
                  className="font-mono-num studio-focus h-9 w-full rounded-xl border border-zinc-200 bg-zinc-50/50 px-2.5 text-xs text-zinc-900 placeholder:text-zinc-400 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="mrr-hero-subtitle"
                className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400"
              >
                Subtitle / Context
              </label>
              <input
                id="mrr-hero-subtitle"
                name="mrr-hero-subtitle"
                type="text"
                value={state.heroSubtitle}
                onChange={(e) => patchState({ heroSubtitle: e.target.value })}
                placeholder="e.g. Monthly Recurring Revenue Across Organic Channels"
                className="studio-focus h-9 w-full rounded-xl border border-zinc-200 bg-zinc-50/50 px-3 text-xs text-zinc-900 placeholder:text-zinc-400 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </div>

            {/* Inline Growth Curve & Real Chart Values (shown in Hero + Curve layout so manual entry is always discoverable) */}
            {state.layoutMode === 'hero-curve' && (
              <div className="space-y-2.5 rounded-xl border border-zinc-200 bg-zinc-50/60 p-3 dark:border-zinc-800 dark:bg-zinc-950/60">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
                    Growth Curve &amp; Chart Values
                  </span>
                  <button
                    type="button"
                    onClick={() => onTabChange('curve')}
                    className="text-[10px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    Point editor →
                  </button>
                </div>

                <div className="flex flex-wrap gap-1">
                  {CURVE_SHAPES.map((shape) => {
                    const active = state.curveMode === 'preset' && state.curvePreset === shape.id;
                    return (
                      <button
                        key={shape.id}
                        type="button"
                        onClick={() =>
                          patchState({
                            curveMode: 'preset',
                            curvePreset: shape.id,
                            layoutMode: 'hero-curve',
                          })
                        }
                        className={`studio-focus rounded-lg border px-2 py-1 text-[10px] font-semibold transition ${
                          active
                            ? 'border-indigo-600 bg-indigo-600 text-white'
                            : 'border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300'
                        }`}
                      >
                        {shape.label}
                      </button>
                    );
                  })}
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label
                      htmlFor="inline-custom-series-input"
                      className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400"
                    >
                      Manual Chart Values (comma-separated)
                    </label>
                    {renderManualCurveHint(true)}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      id="inline-custom-series-input"
                      name="inline-custom-series-input"
                      type="text"
                      value={state.customSeriesInput}
                      onChange={(e) => handleCustomSeriesChange(e.target.value)}
                      placeholder="e.g. 0, 120, 340, 620, 1040 ($ or k ok)"
                      className="font-mono-num studio-focus h-8 min-w-0 flex-1 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs text-zinc-900 placeholder:text-zinc-400 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                    />
                    <button
                      type="button"
                      onClick={handleAddCurvePoint}
                      className="inline-flex h-8 shrink-0 items-center gap-0.5 rounded-lg border border-zinc-200 bg-white px-2 text-[10px] font-semibold text-indigo-600 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-indigo-400"
                      title="Append another data point"
                    >
                      <Plus className="h-3 w-3" /> Pt
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Signature Attribution Channels Editor (shown in Revenue + Channels layout) */}
            {state.layoutMode === 'attribution' && (
              <div className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50/60 p-3 dark:border-zinc-800 dark:bg-zinc-950/60">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
                    Attribution Channels ({normalizedChannels.length})
                  </span>
                  <div className="flex items-center gap-1.5">
                    <div className="flex rounded-lg border border-zinc-200 bg-white p-0.5 text-[10px] dark:border-zinc-800 dark:bg-zinc-900">
                      {(['percent', 'currency'] as const).map((unit) => (
                        <button
                          key={unit}
                          type="button"
                          onClick={() => patchState({ channelUnit: unit })}
                          className={`rounded px-1.5 py-0.5 font-medium ${
                            state.channelUnit === unit
                              ? 'bg-indigo-600 text-white'
                              : 'text-zinc-500 dark:text-zinc-400'
                          }`}
                        >
                          {unit === 'percent' ? '%' : '$ / %'}
                        </button>
                      ))}
                    </div>
                    {state.channels.length < 5 && (
                      <button
                        type="button"
                        onClick={() =>
                          patchState({
                            channels: [
                              ...state.channels,
                              {
                                id: `ch-${Date.now()}`,
                                label: 'New Channel',
                                value: 15,
                                color:
                                  DEFAULT_CHANNEL_PALETTE[
                                    state.channels.length % DEFAULT_CHANNEL_PALETTE.length
                                  ]!,
                              },
                            ],
                          })
                        }
                        className="inline-flex items-center gap-0.5 rounded-lg border border-zinc-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-indigo-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-indigo-400"
                      >
                        <Plus className="h-3 w-3" /> Add
                      </button>
                    )}
                  </div>
                </div>

                {state.channels.map((ch, idx) => {
                  const pctMatch = normalizedChannels.find((n) => n.id === ch.id);
                  return (
                    <div key={ch.id} className="flex items-center gap-1.5">
                      <input
                        id={`channel-color-${ch.id}`}
                        name={`channel-color-${ch.id}`}
                        type="color"
                        aria-label={`Color for ${ch.label || `channel ${idx + 1}`}`}
                        value={ch.color}
                        onChange={(e) => {
                          const next = [...state.channels];
                          next[idx] = { ...ch, color: e.target.value };
                          patchState({ channels: next });
                        }}
                        className="h-7 w-7 shrink-0 cursor-pointer rounded border border-zinc-200 bg-transparent p-0.5 dark:border-zinc-700"
                      />
                      <input
                        id={`channel-label-${ch.id}`}
                        name={`channel-label-${ch.id}`}
                        type="text"
                        aria-label={`Channel ${idx + 1} name`}
                        value={ch.label}
                        onChange={(e) => {
                          const next = [...state.channels];
                          next[idx] = { ...ch, label: e.target.value };
                          patchState({ channels: next });
                        }}
                        placeholder="e.g. X Threads"
                        className="studio-focus h-8 min-w-0 flex-1 rounded-lg border border-zinc-200 bg-white px-2 text-xs dark:border-zinc-800 dark:bg-zinc-900"
                      />
                      <input
                        id={`channel-value-${ch.id}`}
                        name={`channel-value-${ch.id}`}
                        type="number"
                        min={0}
                        aria-label={`Channel ${idx + 1} value`}
                        value={ch.value}
                        onChange={(e) => {
                          const val = Math.max(0, Number(e.target.value) || 0);
                          const next = [...state.channels];
                          next[idx] = { ...ch, value: val };
                          patchState({ channels: next });
                        }}
                        className="font-mono-num studio-focus h-8 w-20 rounded-lg border border-zinc-200 bg-white px-2 text-right text-xs dark:border-zinc-800 dark:bg-zinc-900"
                      />
                      <span className="font-mono-num w-9 text-right text-[10px] font-semibold text-zinc-500">
                        {pctMatch ? `${pctMatch.pct}%` : '0%'}
                      </span>
                      {state.channels.length > 1 && (
                        <button
                          type="button"
                          aria-label={`Remove channel ${idx + 1}`}
                          onClick={() =>
                            patchState({
                              channels: state.channels.filter((item) => item.id !== ch.id),
                            })
                          }
                          className="rounded p-1 text-zinc-400 hover:text-rose-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Launch Highlights Editor (shown on launch-update layout) */}
            {state.layoutMode === 'launch-update' && (
              <div className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50/60 p-3 dark:border-zinc-800 dark:bg-zinc-950/60">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
                    Launch Highlights (up to 4)
                  </span>
                  {state.launchHighlights.length < 4 && (
                    <button
                      type="button"
                      onClick={() =>
                        patchState({ launchHighlights: [...state.launchHighlights, ''] })
                      }
                      className="inline-flex items-center gap-0.5 rounded-lg border border-zinc-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-indigo-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-indigo-400"
                    >
                      <Plus className="h-3 w-3" /> Add Bullet
                    </button>
                  )}
                </div>
                {(state.launchHighlights.length > 0 ? state.launchHighlights : ['']).map(
                  (bullet, idx) => (
                    <div key={idx} className="flex items-center gap-1.5">
                      <input
                        id={`launch-highlight-${idx}`}
                        name={`launch-highlight-${idx}`}
                        type="text"
                        aria-label={`Launch highlight ${idx + 1}`}
                        value={bullet}
                        placeholder={`Shipped highlight ${idx + 1}...`}
                        onChange={(e) => {
                          const base =
                            state.launchHighlights.length > 0 ? [...state.launchHighlights] : [''];
                          base[idx] = e.target.value;
                          patchState({ launchHighlights: base });
                        }}
                        className="studio-focus h-8 flex-1 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs dark:border-zinc-800 dark:bg-zinc-900"
                      />
                      {state.launchHighlights.length > 1 && (
                        <button
                          type="button"
                          aria-label={`Remove highlight ${idx + 1}`}
                          onClick={() =>
                            patchState({
                              launchHighlights: state.launchHighlights.filter((_, i) => i !== idx),
                            })
                          }
                          className="rounded p-1 text-zinc-400 hover:text-rose-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  )
                )}
              </div>
            )}

            {/* Supporting KPI Pills Editor (up to 3) */}
            <div className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50/60 p-3 dark:border-zinc-800 dark:bg-zinc-950/60">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
                  Supporting KPI Pills ({state.statPills.length}/3)
                </span>
                {state.statPills.length < 3 && (
                  <button
                    type="button"
                    onClick={() =>
                      patchState({
                        statPills: [
                          ...state.statPills,
                          { id: `kpi-${Date.now()}`, label: 'Customers', value: '36', delta: '+12%' },
                        ],
                      })
                    }
                    className="inline-flex items-center gap-0.5 rounded-lg border border-zinc-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-indigo-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-indigo-400"
                  >
                    <Plus className="h-3 w-3" /> Add KPI
                  </button>
                )}
              </div>

              {state.statPills.length === 0 ? (
                <p className="text-[11px] text-zinc-400">
                  Optional bottom KPI pills (e.g. Customers, ARPU, Churn with auto +/- green/red badges).
                </p>
              ) : (
                state.statPills.map((pill, idx) => (
                  <div key={pill.id} className="grid grid-cols-12 items-center gap-1.5">
                    <input
                      id={`kpi-label-${pill.id}`}
                      name={`kpi-label-${pill.id}`}
                      type="text"
                      aria-label={`KPI ${idx + 1} label`}
                      value={pill.label}
                      placeholder="Label"
                      onChange={(e) => {
                        const next = [...state.statPills];
                        next[idx] = { ...pill, label: e.target.value };
                        patchState({ statPills: next });
                      }}
                      className="studio-focus col-span-4 h-8 rounded-lg border border-zinc-200 bg-white px-2 text-xs dark:border-zinc-800 dark:bg-zinc-900"
                    />
                    <input
                      id={`kpi-value-${pill.id}`}
                      name={`kpi-value-${pill.id}`}
                      type="text"
                      aria-label={`KPI ${idx + 1} value`}
                      value={pill.value}
                      placeholder="Value"
                      onChange={(e) => {
                        const next = [...state.statPills];
                        next[idx] = { ...pill, value: e.target.value };
                        patchState({ statPills: next });
                      }}
                      className="font-mono-num studio-focus col-span-4 h-8 rounded-lg border border-zinc-200 bg-white px-2 text-xs font-semibold dark:border-zinc-800 dark:bg-zinc-900"
                    />
                    <input
                      id={`kpi-delta-${pill.id}`}
                      name={`kpi-delta-${pill.id}`}
                      type="text"
                      aria-label={`KPI ${idx + 1} delta`}
                      value={pill.delta ?? ''}
                      placeholder="+Delta"
                      onChange={(e) => {
                        const next = [...state.statPills];
                        next[idx] = { ...pill, delta: e.target.value };
                        patchState({ statPills: next });
                      }}
                      className="font-mono-num studio-focus col-span-3 h-8 rounded-lg border border-zinc-200 bg-white px-2 text-xs dark:border-zinc-800 dark:bg-zinc-900"
                    />
                    <button
                      type="button"
                      aria-label={`Remove KPI ${idx + 1}`}
                      onClick={() =>
                        patchState({
                          statPills: state.statPills.filter((item) => item.id !== pill.id),
                        })
                      }
                      className="col-span-1 flex justify-center rounded p-1 text-zinc-400 hover:text-rose-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </>
        )}

        {activeTab === 'curve' && (
          <div className="space-y-4">
            {state.layoutMode !== 'hero-curve' && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-[11px] text-indigo-900 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-200">
                <span>Card is currently using another layout. Editing below switches to Hero + Curve.</span>
                <button
                  type="button"
                  onClick={() => patchState({ layoutMode: 'hero-curve' })}
                  className="shrink-0 rounded-lg bg-indigo-600 px-2 py-1 text-[10px] font-semibold text-white"
                >
                  Show Curve
                </button>
              </div>
            )}

            {/* 1-Click Curve Preset Shapes */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                  Preset Curve Shapes
                </span>
                {state.curveMode === 'preset' && (
                  <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                    Active
                  </span>
                )}
              </div>
              <div className="space-y-1.5">
                {CURVE_SHAPES.map((shape) => {
                  const active = state.curveMode === 'preset' && state.curvePreset === shape.id;
                  return (
                    <button
                      key={shape.id}
                      type="button"
                      onClick={() =>
                        patchState({
                          curveMode: 'preset',
                          curvePreset: shape.id,
                          layoutMode: 'hero-curve',
                        })
                      }
                      className={`studio-focus flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left transition ${
                        active
                          ? 'border-indigo-600 bg-indigo-50/70 dark:border-indigo-400 dark:bg-indigo-500/15'
                          : 'border-zinc-200 bg-zinc-50/60 hover:bg-zinc-100/80 dark:border-zinc-800 dark:bg-zinc-950/50 dark:hover:bg-zinc-800'
                      }`}
                    >
                      <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        {shape.label}
                      </span>
                      <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        {shape.desc}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Always-Visible Real Numbers & Point-by-Point Editor */}
            <div className="space-y-3 rounded-xl border border-zinc-200 bg-zinc-50/60 p-3 dark:border-zinc-800 dark:bg-zinc-950/60">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="custom-series-input"
                  className="text-[11px] font-semibold uppercase tracking-wide text-zinc-700 dark:text-zinc-300"
                >
                  Enter Real Chart Numbers
                </label>
                {renderManualCurveHint(false)}
              </div>

              <textarea
                id="custom-series-input"
                name="custom-series-input"
                rows={2}
                value={state.customSeriesInput}
                onChange={(e) => handleCustomSeriesChange(e.target.value)}
                placeholder="e.g. 0, 120, 340, 620, 1040 (supports $ and k suffixes like 1.4k)"
                className="font-mono-num studio-focus w-full resize-none rounded-xl border border-zinc-200 bg-white p-2.5 text-xs text-zinc-900 placeholder:text-zinc-400 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
              />

              {/* Interactive Point-by-Point Grid synced with customSeriesInput */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-medium text-zinc-500 dark:text-zinc-400">
                    Edit individual points ({parsedCustomPoints.length}/36)
                  </span>
                  <div className="flex items-center gap-1.5">
                    {state.customSeriesInput.trim().length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          patchState({ customSeriesInput: '', curveMode: 'preset' })
                        }
                        className="rounded-lg px-2 py-0.5 text-[10px] font-medium text-zinc-500 hover:text-rose-500"
                      >
                        Clear
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleAddCurvePoint}
                      className="inline-flex items-center gap-0.5 rounded-lg border border-zinc-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-indigo-600 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-indigo-400"
                    >
                      <Plus className="h-3 w-3" /> Add Point
                    </button>
                  </div>
                </div>

                {parsedCustomPoints.length > 0 && (
                  <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
                    {parsedCustomPoints.map((val, idx) => (
                      <div
                        key={`pt-${idx}`}
                        className="flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-1.5 py-1 dark:border-zinc-800 dark:bg-zinc-900"
                      >
                        <span className="font-mono-num text-[9px] font-semibold text-zinc-400">
                          P{idx + 1}
                        </span>
                        <input
                          id={`curve-point-${idx}`}
                          name={`curve-point-${idx}`}
                          type="number"
                          aria-label={`Chart point ${idx + 1}`}
                          value={val}
                          onChange={(e) => {
                            const nextVal = Number(e.target.value);
                            if (!Number.isFinite(nextVal)) return;
                            const nextArr = [...parsedCustomPoints];
                            nextArr[idx] = nextVal;
                            syncPointsToSeries(nextArr);
                          }}
                          className="font-mono-num studio-focus min-w-0 flex-1 bg-transparent text-right text-[11px] font-semibold text-zinc-900 outline-none dark:text-zinc-100"
                        />
                        {parsedCustomPoints.length > 2 && (
                          <button
                            type="button"
                            aria-label={`Remove point ${idx + 1}`}
                            onClick={() =>
                              syncPointsToSeries(
                                parsedCustomPoints.filter((_, i) => i !== idx)
                              )
                            }
                            className="text-zinc-400 hover:text-rose-500"
                          >
                            <Trash2 className="h-2.5 w-2.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <label className="flex cursor-pointer items-center justify-between rounded-xl border border-zinc-200 bg-zinc-50/70 px-3 py-2.5 text-xs dark:border-zinc-800 dark:bg-zinc-950/60">
              <span className="font-medium text-zinc-700 dark:text-zinc-300">
                Gradient Area Fill Under Curve
              </span>
              <input
                id="curve-area-fill"
                name="curve-area-fill"
                type="checkbox"
                checked={state.showCurveAreaFill}
                onChange={(e) => patchState({ showCurveAreaFill: e.target.checked })}
              />
            </label>
          </div>
        )}

        {activeTab === 'style' && (
          <div className="space-y-4">
            {/* High-Contrast Theme Swatch Grid */}
            <div>
              <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                Card Theme Presets
              </span>
              <div className="grid grid-cols-2 gap-2">
                {CARD_THEMES.map((theme) => {
                  const active = state.themeId === theme.id;
                  return (
                    <button
                      key={theme.id}
                      type="button"
                      onClick={() => patchState({ themeId: theme.id, customAccentHex: '' })}
                      className={`studio-focus flex items-center gap-2.5 rounded-xl border p-2 text-left transition ${
                        active
                          ? 'border-indigo-600 ring-2 ring-indigo-500/20 dark:border-indigo-400'
                          : 'border-zinc-200 hover:border-zinc-300 dark:border-zinc-800 dark:hover:border-zinc-700'
                      }`}
                    >
                      <span
                        className="h-8 w-8 shrink-0 rounded-lg border shadow-xs"
                        style={{
                          background: `linear-gradient(135deg, ${theme.bgStart}, ${theme.bgEnd})`,
                          borderColor: theme.accent,
                        }}
                      />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                          {theme.name}
                        </div>
                        <div className="truncate text-[10px] text-zinc-500 dark:text-zinc-400">
                          {theme.tagline}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Texture, Corner Style & Optional Custom Accent */}
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <span className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                  Backdrop Texture
                </span>
                <div className="grid grid-cols-2 gap-1">
                  {TEXTURE_OPTIONS.map((tex) => (
                    <button
                      key={tex.id}
                      type="button"
                      onClick={() => patchState({ texture: tex.id })}
                      className={`rounded-lg border py-1 text-[11px] font-medium transition ${
                        state.texture === tex.id
                          ? 'border-indigo-600 bg-indigo-600 text-white'
                          : 'border-zinc-200 bg-white text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300'
                      }`}
                    >
                      {tex.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                  Card Corners &amp; Accent
                </span>
                <div className="flex gap-1.5">
                  {(['rounded', 'sharp'] as const).map((corner) => (
                    <button
                      key={corner}
                      type="button"
                      onClick={() => patchState({ cardCorner: corner })}
                      className={`flex-1 rounded-lg border py-1.5 text-[11px] font-medium capitalize transition ${
                        state.cardCorner === corner
                          ? 'border-indigo-600 bg-indigo-600 text-white'
                          : 'border-zinc-200 bg-white text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300'
                      }`}
                    >
                      {corner}
                    </button>
                  ))}
                  <input
                    id="custom-accent-color"
                    name="custom-accent-color"
                    type="color"
                    aria-label="Custom accent color override"
                    value={
                      state.customAccentHex ||
                      CARD_THEMES.find((t) => t.id === state.themeId)?.accent ||
                      '#6366F1'
                    }
                    onChange={(e) => patchState({ customAccentHex: e.target.value })}
                    className="h-8 w-8 shrink-0 cursor-pointer rounded-lg border border-zinc-200 bg-white p-0.5 dark:border-zinc-700 dark:bg-zinc-900"
                    title="Custom accent color"
                  />
                </div>
              </div>
            </div>

            {/* Product Brand & Logo */}
            <div className="space-y-2.5 border-t border-zinc-200 pt-3 dark:border-zinc-800">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label
                    htmlFor="mrr-product-name"
                    className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400"
                  >
                    Product Name
                  </label>
                  <input
                    id="mrr-product-name"
                    name="mrr-product-name"
                    type="text"
                    value={state.productName}
                    onChange={(e) => patchState({ productName: e.target.value })}
                    placeholder="e.g. Acme Analytics"
                    className="studio-focus h-8 w-full rounded-lg border border-zinc-200 bg-zinc-50/50 px-2.5 text-xs dark:border-zinc-800 dark:bg-zinc-950"
                  />
                </div>
                <div>
                  <label
                    htmlFor="mrr-product-handle"
                    className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400"
                  >
                    Handle / Domain
                  </label>
                  <input
                    id="mrr-product-handle"
                    name="mrr-product-handle"
                    type="text"
                    value={state.productHandle}
                    onChange={(e) => patchState({ productHandle: e.target.value })}
                    placeholder="e.g. @founder / acme.io"
                    className="studio-focus h-8 w-full rounded-lg border border-zinc-200 bg-zinc-50/50 px-2.5 text-xs dark:border-zinc-800 dark:bg-zinc-950"
                  />
                </div>
              </div>

              <div>
                <span className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                  Logo Badge
                </span>
                <div className="grid grid-cols-4 gap-1.5">
                  {(
                    [
                      { id: 'monogram', label: 'Initial' },
                      { id: 'sample', label: 'Spark' },
                      { id: 'uploaded', label: 'Upload' },
                      { id: 'none', label: 'None' },
                    ] as const
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => {
                        if (mode.id === 'uploaded' && !state.uploadedLogoDataUrl) {
                          logoInputRef.current?.click();
                        } else {
                          patchState({ logoMode: mode.id });
                        }
                      }}
                      className={`rounded-lg border py-1.5 text-[11px] font-medium transition ${
                        state.logoMode === mode.id
                          ? 'border-indigo-600 bg-indigo-600 text-white'
                          : 'border-zinc-200 bg-white text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
                <input
                  ref={logoInputRef}
                  id="brand-logo-upload"
                  name="brand-logo-upload"
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    void handleUploadLogo(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                {state.logoMode === 'uploaded' && (
                  <button
                    type="button"
                    onClick={() => logoInputRef.current?.click()}
                    className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 underline dark:text-indigo-400"
                  >
                    <Upload className="h-3 w-3" /> Replace uploaded logo
                  </button>
                )}
                {logoError && <p className="mt-1 text-[11px] text-rose-500">{logoError}</p>}
              </div>

              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-zinc-200 bg-zinc-50/70 px-3 py-2 text-xs dark:border-zinc-800 dark:bg-zinc-950/60">
                <span className="text-zinc-600 dark:text-zinc-400">
                  Show subtle &ldquo;Made with distridash.com/tools&rdquo; footer
                </span>
                <input
                  id="toggle-made-with"
                  name="toggle-made-with"
                  type="checkbox"
                  checked={state.showMadeWithDistriDash}
                  onChange={(e) => patchState({ showMadeWithDistriDash: e.target.checked })}
                />
              </label>

              <div>
                <label
                  htmlFor="mrr-export-filename"
                  className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400"
                >
                  PNG Filename Base
                </label>
                <input
                  id="mrr-export-filename"
                  name="mrr-export-filename"
                  type="text"
                  value={state.exportFilename}
                  onChange={(e) => patchState({ exportFilename: e.target.value })}
                  placeholder="milestone-card"
                  className="font-mono-num studio-focus h-8 w-full rounded-lg border border-zinc-200 bg-zinc-50/50 px-2.5 text-xs dark:border-zinc-800 dark:bg-zinc-950"
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
