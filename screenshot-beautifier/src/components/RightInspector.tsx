import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronUp,
  Copy,
  Download,
  Pipette,
  RotateCcw,
  Shuffle,
  Sparkles,
} from 'lucide-react';
import { CANVAS_PRESETS, DEFAULT_SLIDERS, STYLE_PRESETS } from '../data/presets';
import { estimateExportSizeLabel } from '../lib/exportEngine';
import { getSnapOffset } from '../lib/geometry';
import type {
  BackgroundMode,
  CanvasPresetId,
  ExportFormat,
  ExportScale,
  FrameTheme,
  FrameVariant,
  ImageAnalysis,
  StudioState,
  TrafficLightStyle,
} from '../types/studio';

export type InspectorTab = 'style' | 'frame' | 'canvas';

interface NumericSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  defaultValue: number;
  extraRight?: React.ReactNode;
  onChange: (value: number, commitHistory: boolean) => void;
}

function NumericSlider({
  label,
  value,
  min,
  max,
  step = 1,
  unit = 'px',
  defaultValue,
  extraRight,
  onChange,
}: NumericSliderProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(value));
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!editing) {
      setDraft(String(value));
    }
  }, [value, editing]);

  const commitTyped = () => {
    const parsed = Number(draft);
    if (!Number.isNaN(parsed)) {
      const clamped = Math.max(min, Math.min(max, Math.round(parsed / step) * step));
      onChange(clamped, true);
    }
    setEditing(false);
  };

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onDoubleClick={() => onChange(defaultValue, true)}
            title="Double-click to reset to default"
            className="text-left text-xs font-medium"
            style={{ color: 'var(--text-primary)' }}
          >
            {label}
          </button>
          {extraRight}
        </div>

        {editing ? (
          <input
            ref={inputRef}
            type="number"
            value={draft}
            min={min}
            max={max}
            step={step}
            autoFocus
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitTyped}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitTyped();
              if (e.key === 'Escape') {
                setDraft(String(value));
                setEditing(false);
              }
            }}
            className="font-mono studio-focus h-6 w-14 rounded px-1.5 text-right text-[11px]"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--accent-primary)',
              color: 'var(--text-primary)',
            }}
          />
        ) : (
          <button
            type="button"
            onClick={() => setEditing(true)}
            title="Click to type exact value"
            className="font-mono studio-focus rounded px-1.5 py-0.5 text-[11px] transition hover:opacity-90"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            {value}
            {unit}
          </button>
        )}
      </div>

      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        onChange={(e) => onChange(Number(e.target.value), false)}
        onPointerUp={(e) => onChange(Number((e.target as HTMLInputElement).value), true)}
        onKeyUp={(e) => {
          if (e.key.startsWith('Arrow')) {
            onChange(Number((e.target as HTMLInputElement).value), true);
          }
        }}
        onDoubleClick={() => onChange(defaultValue, true)}
        className="studio-slider"
      />
    </div>
  );
}

interface RightInspectorProps {
  activeTab: InspectorTab;
  state: StudioState;
  analysis: ImageAnalysis;
  exportScale: ExportScale;
  exportFormat: ExportFormat;
  webpSupported: boolean;
  exportPixelWidth: number;
  exportPixelHeight: number;
  copyState: 'idle' | 'copied' | 'fallback';
  onTabChange: (tab: InspectorTab) => void;
  onPatchState: (patch: Partial<StudioState>, commitHistory?: boolean) => void;
  onMatchShot: () => void;
  onShufflePreset: () => void;
  onChangeScale: (scale: ExportScale) => void;
  onChangeFormat: (format: ExportFormat) => void;
  onCopy: () => void;
  onDownload: () => void;
}

export function RightInspector({
  activeTab,
  state,
  analysis,
  exportScale,
  exportFormat,
  webpSupported,
  exportPixelWidth,
  exportPixelHeight,
  copyState,
  onTabChange,
  onPatchState,
  onMatchShot,
  onShufflePreset,
  onChangeScale,
  onChangeFormat,
  onCopy,
  onDownload,
}: RightInspectorProps) {
  const [exportMenuOpen, setExportMenuOpen] = useState(false);

  const bgModes: Array<{ id: BackgroundMode; label: string }> = [
    { id: 'mesh', label: 'Mesh' },
    { id: 'gradient', label: 'Linear' },
    { id: 'solid', label: 'Solid' },
    { id: 'transparent', label: 'Clear' },
  ];

  const frameVariants: Array<{ id: FrameVariant; label: string }> = [
    { id: 'none', label: 'None' },
    { id: 'macos', label: 'macOS' },
    { id: 'browser', label: 'Browser' },
    { id: 'glass', label: 'Glass Rim' },
  ];

  const frameThemes: Array<{ id: FrameTheme; label: string }> = [
    { id: 'auto', label: `Auto (${analysis.detectedTheme === 'dark' ? 'Dark' : 'Light'})` },
    { id: 'light', label: 'Light' },
    { id: 'dark', label: 'Dark' },
  ];

  const trafficModes: Array<{ id: TrafficLightStyle; label: string }> = [
    { id: 'color', label: 'Color' },
    { id: 'monochrome', label: 'Mono' },
    { id: 'hidden', label: 'Off' },
  ];

  const estSize = estimateExportSizeLabel(
    exportPixelWidth,
    exportPixelHeight,
    exportFormat,
    state.noise > 0
  );

  return (
    <aside
      className="flex w-full shrink-0 flex-col lg:h-full lg:w-[292px]"
      style={{
        backgroundColor: 'var(--bg-panel)',
        borderLeft: '1px solid var(--border-hairline)',
        borderTop: '1px solid var(--border-hairline)',
      }}
      aria-label="Design inspector"
    >
      {/* Flat Segmented Inspector Tabs */}
      <div
        className="grid grid-cols-3 gap-1 p-2"
        style={{ borderBottom: '1px solid var(--border-hairline)' }}
        role="tablist"
      >
        {(
          [
            { id: 'style', label: 'Style' },
            { id: 'frame', label: 'Frame' },
            { id: 'canvas', label: 'Canvas' },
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
              className="studio-focus min-h-[36px] rounded-md px-2 py-1.5 text-xs font-medium transition lg:min-h-[32px]"
              style={{
                backgroundColor: active ? 'var(--bg-control)' : 'transparent',
                border: active ? '1px solid var(--border-strong)' : '1px solid transparent',
                color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Scrollable Body */}
      <div className="studio-scroll flex-1 space-y-4 overflow-y-auto p-3.5">
        {activeTab === 'style' && (
          <>
            {/* Background Modes */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span
                  className="text-[11px] font-medium tracking-wider uppercase"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Background
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={onMatchShot}
                    title="Extract 4 colors from screenshot to generate a matched background"
                    className="studio-focus inline-flex h-7 items-center gap-1 rounded px-2 text-[11px] font-medium transition hover:opacity-90"
                    style={{
                      backgroundColor: 'var(--bg-control)',
                      border: '1px solid var(--border-hairline)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <Pipette className="h-3 w-3" style={{ color: 'var(--accent-primary)' }} />
                    <span>Match Shot</span>
                  </button>
                  <button
                    type="button"
                    onClick={onShufflePreset}
                    title="Shuffle gradient preset (S)"
                    className="studio-focus inline-flex h-7 items-center gap-1 rounded px-2 text-[11px] font-medium transition hover:opacity-90"
                    style={{
                      backgroundColor: 'var(--bg-control)',
                      border: '1px solid var(--border-hairline)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <Shuffle className="h-3 w-3" />
                  </button>
                </div>
              </div>

              <div
                className="grid grid-cols-4 gap-1 rounded-lg p-1"
                style={{
                  backgroundColor: 'var(--bg-stage)',
                  border: '1px solid var(--border-hairline)',
                }}
              >
                {bgModes.map((mode) => {
                  const active = state.backgroundMode === mode.id;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => onPatchState({ backgroundMode: mode.id })}
                      className="studio-focus min-h-[30px] rounded px-1.5 text-[11px] font-medium transition"
                      style={{
                        backgroundColor: active ? 'var(--bg-control)' : 'transparent',
                        color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                      }}
                    >
                      {mode.label}
                    </button>
                  );
                })}
              </div>

              {/* 16 Curated Swatches in 4-col grid */}
              {state.backgroundMode !== 'transparent' && (
                <div className="grid grid-cols-4 gap-2 pt-1">
                  {STYLE_PRESETS.map((preset) => {
                    const selected =
                      state.presetId === preset.id &&
                      (!state.customPreset || state.customPreset.id !== state.presetId);
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() =>
                          onPatchState({
                            presetId: preset.id,
                            customPreset: null,
                            backgroundMode:
                              state.backgroundMode === 'transparent' ? 'mesh' : state.backgroundMode,
                          })
                        }
                        aria-label={preset.name}
                        title={preset.name}
                        className="studio-focus relative h-8 w-full rounded-lg transition-transform hover:scale-[1.03]"
                        style={{
                          background: preset.swatchCss,
                          border: selected
                            ? '2px solid var(--accent-primary)'
                            : '1px solid var(--border-strong)',
                          boxShadow: selected ? '0 0 0 2px var(--bg-panel)' : undefined,
                        }}
                      />
                    );
                  })}
                </div>
              )}

              {state.customPreset && state.presetId === state.customPreset.id && (
                <div
                  className="flex items-center justify-between rounded-lg px-2.5 py-1.5 text-[11px]"
                  style={{
                    backgroundColor: 'var(--bg-control)',
                    border: '1px solid var(--border-strong)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <span className="flex items-center gap-1.5">
                    <span
                      className="inline-block h-3.5 w-3.5 rounded-full"
                      style={{ background: state.customPreset.swatchCss }}
                    />
                    Matched to Screenshot Palette
                  </span>
                  <Sparkles className="h-3 w-3" style={{ color: 'var(--accent-primary)' }} />
                </div>
              )}
            </div>

            {/* Numeric Precision Sliders */}
            <div
              className="space-y-3 pt-3"
              style={{ borderTop: '1px solid var(--border-hairline)' }}
            >
              <NumericSlider
                label="Padding"
                value={state.padding}
                min={0}
                max={160}
                step={2}
                defaultValue={DEFAULT_SLIDERS.padding}
                onChange={(v, commit) => onPatchState({ padding: v }, commit)}
              />

              <NumericSlider
                label="Inset"
                value={state.inset}
                min={0}
                max={48}
                step={2}
                defaultValue={DEFAULT_SLIDERS.inset}
                extraRight={
                  <button
                    type="button"
                    onClick={() =>
                      onPatchState({
                        autoInset: !state.autoInset,
                        inset: !state.autoInset && state.inset === 0 ? 16 : state.inset,
                      })
                    }
                    aria-pressed={state.autoInset}
                    title="Auto edge-sample color padding to rescue tight captures"
                    className="studio-focus rounded px-1.5 py-0.5 text-[10px] font-semibold transition"
                    style={{
                      backgroundColor: state.autoInset ? 'var(--accent-primary)' : 'var(--bg-control)',
                      border: `1px solid ${state.autoInset ? 'var(--accent-primary)' : 'var(--border-hairline)'}`,
                      color: state.autoInset ? 'var(--accent-foreground)' : 'var(--text-secondary)',
                    }}
                  >
                    Auto
                  </button>
                }
                onChange={(v, commit) => onPatchState({ inset: v }, commit)}
              />

              <NumericSlider
                label="Roundness"
                value={state.roundness}
                min={0}
                max={40}
                step={1}
                defaultValue={DEFAULT_SLIDERS.roundness}
                onChange={(v, commit) => onPatchState({ roundness: v }, commit)}
              />

              <NumericSlider
                label="Shadow"
                value={state.shadow}
                min={0}
                max={100}
                step={1}
                unit="%"
                defaultValue={DEFAULT_SLIDERS.shadow}
                onChange={(v, commit) => onPatchState({ shadow: v }, commit)}
              />

              <NumericSlider
                label="Mesh Grain"
                value={state.noise}
                min={0}
                max={20}
                step={1}
                unit="%"
                defaultValue={DEFAULT_SLIDERS.noise}
                onChange={(v, commit) => onPatchState({ noise: v }, commit)}
              />
            </div>
          </>
        )}

        {activeTab === 'frame' && (
          <div className="space-y-4">
            <div className="space-y-2">
              <span
                className="text-[11px] font-medium tracking-wider uppercase"
                style={{ color: 'var(--text-secondary)' }}
              >
                Window Chrome
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {frameVariants.map((variant) => {
                  const active = state.frameVariant === variant.id;
                  return (
                    <button
                      key={variant.id}
                      type="button"
                      onClick={() => onPatchState({ frameVariant: variant.id })}
                      className="studio-focus min-h-[36px] rounded-lg px-2.5 text-xs font-medium transition"
                      style={{
                        backgroundColor: active ? 'var(--bg-control)' : 'var(--bg-stage)',
                        border: active
                          ? '1.5px solid var(--accent-primary)'
                          : '1px solid var(--border-hairline)',
                        color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                      }}
                    >
                      {variant.label}
                    </button>
                  );
                })}
              </div>
              {state.frameVariant === 'glass' && (
                <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  Glass Rim skips adding a second title bar—ideal if your capture already has one.
                </p>
              )}
            </div>

            {state.frameVariant !== 'none' && (
              <div className="space-y-2">
                <span
                  className="text-[11px] font-medium tracking-wider uppercase"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Frame Theme
                </span>
                <div
                  className="grid grid-cols-3 gap-1 rounded-lg p-1"
                  style={{
                    backgroundColor: 'var(--bg-stage)',
                    border: '1px solid var(--border-hairline)',
                  }}
                >
                  {frameThemes.map((opt) => {
                    const active = state.frameTheme === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onPatchState({ frameTheme: opt.id })}
                        className="studio-focus min-h-[30px] rounded px-1.5 text-[11px] font-medium transition"
                        style={{
                          backgroundColor: active ? 'var(--bg-control)' : 'transparent',
                          color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {(state.frameVariant === 'macos' || state.frameVariant === 'browser') && (
              <div className="space-y-2">
                <span
                  className="text-[11px] font-medium tracking-wider uppercase"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Traffic Lights
                </span>
                <div
                  className="grid grid-cols-3 gap-1 rounded-lg p-1"
                  style={{
                    backgroundColor: 'var(--bg-stage)',
                    border: '1px solid var(--border-hairline)',
                  }}
                >
                  {trafficModes.map((opt) => {
                    const active = state.trafficLights === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onPatchState({ trafficLights: opt.id })}
                        className="studio-focus min-h-[30px] rounded px-1.5 text-[11px] font-medium transition"
                        style={{
                          backgroundColor: active ? 'var(--bg-control)' : 'transparent',
                          color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {state.frameVariant === 'browser' && (
              <div className="space-y-1.5">
                <label
                  htmlFor="browser-url-input"
                  className="block text-[11px] font-medium tracking-wider uppercase"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Address Bar Domain
                </label>
                <input
                  id="browser-url-input"
                  type="text"
                  value={state.browserUrl}
                  placeholder="yourdomain.com"
                  onChange={(e) => onPatchState({ browserUrl: e.target.value }, false)}
                  onBlur={() => onPatchState({ browserUrl: state.browserUrl }, true)}
                  className="font-mono studio-focus h-9 w-full rounded-lg px-2.5 text-xs"
                  style={{
                    backgroundColor: 'var(--bg-control)',
                    border: '1px solid var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
            )}
          </div>
        )}

        {activeTab === 'canvas' && (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <span
                className="text-[11px] font-medium tracking-wider uppercase"
                style={{ color: 'var(--text-secondary)' }}
              >
                Launch Canvas Presets
              </span>
              <div className="space-y-1">
                {CANVAS_PRESETS.map((preset) => {
                  const active = state.canvasPresetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() =>
                        onPatchState({ canvasPresetId: preset.id as CanvasPresetId })
                      }
                      className="studio-focus flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left transition"
                      style={{
                        backgroundColor: active ? 'var(--bg-control)' : 'transparent',
                        border: active
                          ? '1px solid var(--accent-primary)'
                          : '1px solid var(--border-hairline)',
                      }}
                    >
                      <div>
                        <div className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                          {preset.label}
                        </div>
                        <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                          {preset.hint}
                        </div>
                      </div>
                      <span
                        className="font-mono rounded px-1.5 py-0.5 text-[10px]"
                        style={{
                          backgroundColor: 'var(--bg-panel)',
                          border: '1px solid var(--border-hairline)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {preset.width > 0 ? `${preset.width}×${preset.height}` : preset.ratioLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3x3 Snap Alignment Grid */}
            <div
              className="space-y-2 pt-3"
              style={{ borderTop: '1px solid var(--border-hairline)' }}
            >
              <div className="flex items-center justify-between">
                <span
                  className="text-[11px] font-medium tracking-wider uppercase"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Snap Alignment
                </span>
                <button
                  type="button"
                  onClick={() => onPatchState({ offsetX: 0, offsetY: 0, zoom: 1, tiltDeg: 0 })}
                  className="studio-focus inline-flex items-center gap-1 text-[11px] font-medium hover:underline"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Center</span>
                </button>
              </div>

              <div className="grid grid-cols-3 gap-1.5 rounded-lg p-1.5" style={{ backgroundColor: 'var(--bg-stage)' }}>
                {([-1, 0, 1] as const).flatMap((row) =>
                  ([-1, 0, 1] as const).map((col) => {
                    const active =
                      Math.abs(state.offsetX - col) < 0.08 &&
                      Math.abs(state.offsetY - row) < 0.08;
                    return (
                      <button
                        key={`${row},${col}`}
                        type="button"
                        onClick={() => onPatchState(getSnapOffset(col, row))}
                        aria-label={`Snap alignment ${row},${col}`}
                        className="studio-focus flex h-8 items-center justify-center rounded transition"
                        style={{
                          backgroundColor: active ? 'var(--accent-primary)' : 'var(--bg-control)',
                          border: '1px solid var(--border-hairline)',
                        }}
                      >
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{
                            backgroundColor: active ? '#FFFFFF' : 'var(--text-secondary)',
                          }}
                        />
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            <div className="space-y-3 pt-1">
              <NumericSlider
                label="Frame Scale"
                value={Math.round(state.zoom * 100)}
                min={65}
                max={120}
                step={1}
                unit="%"
                defaultValue={100}
                onChange={(v, commit) => onPatchState({ zoom: v / 100 }, commit)}
              />

              <NumericSlider
                label="Subtle Tilt"
                value={state.tiltDeg}
                min={-4}
                max={4}
                step={0.5}
                unit="°"
                defaultValue={DEFAULT_SLIDERS.tiltDeg}
                onChange={(v, commit) => onPatchState({ tiltDeg: v }, commit)}
              />
            </div>
          </div>
        )}
      </div>

      {/* Pinned Export Dock */}
      <div
        className="relative shrink-0 p-3"
        style={{
          backgroundColor: 'var(--bg-panel)',
          borderTop: '1px solid var(--border-hairline)',
        }}
      >
        {exportMenuOpen && (
          <div
            className="absolute right-3 bottom-full left-3 z-30 mb-2 space-y-3 rounded-xl p-3 shadow-2xl"
            style={{
              backgroundColor: 'var(--bg-popover)',
              border: '1px solid var(--border-strong)',
            }}
          >
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                Resolution Scale
              </span>
              <span className="font-mono text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                {exportPixelWidth}×{exportPixelHeight} · {estSize}
              </span>
            </div>

            <div
              className="grid grid-cols-3 gap-1 rounded-lg p-1"
              style={{ backgroundColor: 'var(--bg-stage)' }}
            >
              {([1, 2, 3] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => onChangeScale(s)}
                  className="studio-focus h-8 rounded text-xs font-semibold transition"
                  style={{
                    backgroundColor: exportScale === s ? 'var(--bg-control)' : 'transparent',
                    border:
                      exportScale === s ? '1px solid var(--accent-primary)' : '1px solid transparent',
                    color: exportScale === s ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  {s}×
                </button>
              ))}
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                Export Format
              </div>

              <button
                type="button"
                onClick={() => onChangeFormat('png')}
                className="studio-focus flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs"
                style={{
                  backgroundColor: exportFormat === 'png' ? 'var(--bg-control)' : 'transparent',
                  border:
                    exportFormat === 'png'
                      ? '1px solid var(--accent-primary)'
                      : '1px solid var(--border-hairline)',
                }}
              >
                <div>
                  <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                    PNG — Universal, lossless
                  </div>
                  <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    Crispest UI text for X, Reddit, Product Hunt &amp; HN
                  </div>
                </div>
                {exportFormat === 'png' && (
                  <Check className="h-4 w-4" style={{ color: 'var(--accent-primary)' }} />
                )}
              </button>

              <button
                type="button"
                disabled={!webpSupported}
                onClick={() => onChangeFormat('webp')}
                className="studio-focus flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs disabled:cursor-not-allowed disabled:opacity-50"
                style={{
                  backgroundColor: exportFormat === 'webp' ? 'var(--bg-control)' : 'transparent',
                  border:
                    exportFormat === 'webp'
                      ? '1px solid var(--accent-primary)'
                      : '1px solid var(--border-hairline)',
                }}
              >
                <div>
                  <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                    WebP — ~25–30% smaller for web/docs
                  </div>
                  <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {webpSupported
                      ? 'Smaller weight without visible loss'
                      : 'PNG only in Safari · use Chrome/Firefox for WebP'}
                  </div>
                </div>
                {exportFormat === 'webp' && (
                  <Check className="h-4 w-4" style={{ color: 'var(--accent-primary)' }} />
                )}
              </button>
            </div>
          </div>
        )}

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onCopy}
            title="Copy beautified PNG to clipboard (Cmd/Ctrl+C)"
            className="studio-focus inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-strong)',
              color:
                copyState === 'copied' ? 'var(--semantic-success)' : 'var(--text-primary)',
            }}
          >
            {copyState === 'copied' ? (
              <>
                <Check className="h-4 w-4" />
                <span>Copied!</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                <span>Copy</span>
              </>
            )}
          </button>

          <div className="flex flex-[1.4] items-stretch">
            <button
              type="button"
              onClick={onDownload}
              title="Download beautified image (Cmd/Ctrl+S)"
              className="studio-focus inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-l-lg px-3 text-xs font-semibold transition hover:opacity-95"
              style={{
                backgroundColor: 'var(--accent-primary)',
                color: 'var(--accent-foreground)',
              }}
            >
              <Download className="h-3.5 w-3.5" />
              <span>
                Download {exportFormat.toUpperCase()} · {exportScale}×
              </span>
            </button>
            <button
              type="button"
              onClick={() => setExportMenuOpen((prev) => !prev)}
              aria-expanded={exportMenuOpen}
              aria-label="Export scale and format options"
              className="studio-focus inline-flex h-10 w-8 items-center justify-center rounded-r-lg transition hover:opacity-95"
              style={{
                backgroundColor: 'var(--accent-primary-hover)',
                borderLeft: '1px solid rgba(255, 255, 255, 0.22)',
                color: 'var(--accent-foreground)',
              }}
            >
              <ChevronUp
                className={`h-3.5 w-3.5 transition-transform ${exportMenuOpen ? 'rotate-180' : ''}`}
              />
            </button>
          </div>
        </div>

        {/* Native Inline Footer Context (Zero banner hype) */}
        <div
          className="mt-2.5 pt-2 text-[11px] leading-relaxed"
          style={{
            borderTop: '1px solid var(--border-hairline)',
            color: 'var(--text-secondary)',
          }}
        >
          Posting this screenshot to X or Reddit?{' '}
          <a
            href="https://distridash.com/?utm_source=tools&utm_medium=free_tool&utm_campaign=screenshot_beautifier"
            target="_blank"
            rel="noopener noreferrer"
            className="studio-focus font-medium underline decoration-dotted underline-offset-2 transition hover:opacity-80"
            style={{ color: 'var(--text-primary)' }}
          >
            Track whether it actually brings signups and MRR →
          </a>
        </div>
      </div>
    </aside>
  );
}
