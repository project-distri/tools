/**
 * @module components/PostWriterAndCalcs
 * Collapsible Companion "Milestone Post Writer" (3 Frameworks) + Bookmarkable Indie SaaS Calculators.
 *
 * Architectural Role:
 * - Implements Research Sec 3 ("Companion Milestone Post Writer, Zero AI Cost") & Sec 5 #4
 *   ("Programmatic Calculators: ARR / Customers Needed / LTV").
 * - Starts expanded or cleanly collapsible right under the Canvas card, giving founders
 *   copy-pasteable text alongside their downloaded PNG without extra AI latency.
 */
import { Calculator, Check, ChevronDown, ChevronUp, Copy, MessageSquareText } from 'lucide-react';
import { useState } from 'react';
import { buildCompanionPosts, computeMiniSaasCalcs } from '../engine/postTemplates';
import { copyTextToClipboard } from '../lib/export';
import type { MilestoneCardState } from '../types/card';

interface PostWriterAndCalcsProps {
  state: MilestoneCardState;
  selectedFrameworkIdx: number;
  onSelectFramework: (idx: number) => void;
}

export function PostWriterAndCalcs({
  state,
  selectedFrameworkIdx,
  onSelectFramework,
}: PostWriterAndCalcsProps) {
  const [open, setOpen] = useState(true);
  const [panelTab, setPanelTab] = useState<'writer' | 'calc'>('writer');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [currentMrr, setCurrentMrr] = useState(1000);
  const [targetMrr, setTargetMrr] = useState(5000);
  const [arpu, setArpu] = useState(29);
  const [churnPct, setChurnPct] = useState(3.5);

  const drafts = buildCompanionPosts(state);
  const activeDraft = drafts[selectedFrameworkIdx] ?? drafts[0]!;
  const calc = computeMiniSaasCalcs({
    currentMrr,
    targetMrr,
    arpu,
    monthlyChurnPct: churnPct,
  });

  const handleCopyPost = async () => {
    const ok = await copyTextToClipboard(activeDraft.text);
    if (ok) {
      setCopiedId(activeDraft.id);
      window.setTimeout(() => setCopiedId(null), 1800);
    }
  };

  return (
    <section className="overflow-hidden rounded-2xl border border-zinc-200/90 bg-white shadow-xs dark:border-zinc-800 dark:bg-zinc-900/60">
      <div className="flex items-center justify-between gap-2 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setPanelTab('writer');
              setOpen(true);
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
              panelTab === 'writer'
                ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
                : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
            }`}
          >
            <MessageSquareText className="h-3.5 w-3.5" />
            <span>Milestone Post Writer</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setPanelTab('calc');
              setOpen(true);
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
              panelTab === 'calc'
                ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
                : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
            }`}
          >
            <Calculator className="h-3.5 w-3.5" />
            <span>MRR &amp; Goal Calculators</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-label="Toggle companion post writer panel"
          className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
        >
          {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>
      </div>

      {open && panelTab === 'writer' && (
        <div className="space-y-3 border-t border-zinc-200 px-4 py-3.5 dark:border-zinc-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {drafts.map((d, idx) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => onSelectFramework(idx)}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                    selectedFrameworkIdx === idx
                      ? 'border-indigo-600 bg-indigo-600 text-white'
                      : 'border-zinc-200 bg-zinc-50 text-zinc-600 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300'
                  }`}
                >
                  {d.title}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleCopyPost}
              className="studio-focus inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
            >
              {copiedId === activeDraft.id ? (
                <>
                  <Check className="h-3 w-3 text-emerald-500" />
                  <span className="text-emerald-600 dark:text-emerald-400">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  <span>Copy Post</span>
                </>
              )}
            </button>
          </div>

          <pre className="whitespace-pre-wrap rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 font-sans text-xs leading-relaxed text-zinc-800 dark:border-zinc-800 dark:bg-zinc-950/70 dark:text-zinc-200">
            {activeDraft.text}
          </pre>

          <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
            <span>{activeDraft.subtitle}</span>
            <span
              className={`font-mono-num font-semibold ${
                activeDraft.text.length <= 280
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              {activeDraft.text.length} / 280 X chars
            </span>
          </div>
        </div>
      )}

      {open && panelTab === 'calc' && (
        <div className="space-y-3 border-t border-zinc-200 px-4 py-3.5 dark:border-zinc-800">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <label className="block text-[11px]">
              <span className="mb-1 block text-zinc-500 dark:text-zinc-400">Current MRR ($)</span>
              <input
                id="calc-current-mrr"
                name="calc-current-mrr"
                type="number"
                min={0}
                value={currentMrr}
                onChange={(e) => setCurrentMrr(Number(e.target.value) || 0)}
                className="font-mono-num h-8 w-full rounded-lg border border-zinc-200 bg-zinc-50 px-2 text-xs dark:border-zinc-800 dark:bg-zinc-950"
              />
            </label>
            <label className="block text-[11px]">
              <span className="mb-1 block text-zinc-500 dark:text-zinc-400">Target MRR ($)</span>
              <input
                id="calc-target-mrr"
                name="calc-target-mrr"
                type="number"
                min={0}
                value={targetMrr}
                onChange={(e) => setTargetMrr(Number(e.target.value) || 0)}
                className="font-mono-num h-8 w-full rounded-lg border border-zinc-200 bg-zinc-50 px-2 text-xs dark:border-zinc-800 dark:bg-zinc-950"
              />
            </label>
            <label className="block text-[11px]">
              <span className="mb-1 block text-zinc-500 dark:text-zinc-400">ARPU ($/mo)</span>
              <input
                id="calc-arpu"
                name="calc-arpu"
                type="number"
                min={1}
                value={arpu}
                onChange={(e) => setArpu(Math.max(1, Number(e.target.value) || 1))}
                className="font-mono-num h-8 w-full rounded-lg border border-zinc-200 bg-zinc-50 px-2 text-xs dark:border-zinc-800 dark:bg-zinc-950"
              />
            </label>
            <label className="block text-[11px]">
              <span className="mb-1 block text-zinc-500 dark:text-zinc-400">Monthly Churn (%)</span>
              <input
                id="calc-churn-pct"
                name="calc-churn-pct"
                type="number"
                min={0}
                max={100}
                step={0.5}
                value={churnPct}
                onChange={(e) => setChurnPct(Math.max(0, Number(e.target.value) || 0))}
                className="font-mono-num h-8 w-full rounded-lg border border-zinc-200 bg-zinc-50 px-2 text-xs dark:border-zinc-800 dark:bg-zinc-950"
              />
            </label>
          </div>

          <div className="grid grid-cols-3 gap-2.5 text-xs">
            <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-2.5 dark:border-zinc-800 dark:bg-zinc-950/60">
              <div className="text-[10px] text-zinc-500">ARR Run Rate</div>
              <div className="font-mono-num mt-0.5 text-sm font-bold text-zinc-900 dark:text-zinc-100">
                ${calc.arr.toLocaleString('en-US')}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-2.5 dark:border-zinc-800 dark:bg-zinc-950/60">
              <div className="text-[10px] text-zinc-500">New Users Needed</div>
              <div className="font-mono-num mt-0.5 text-sm font-bold text-indigo-600 dark:text-indigo-400">
                +{calc.customersNeeded.toLocaleString('en-US')} users
              </div>
            </div>
            <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-2.5 dark:border-zinc-800 dark:bg-zinc-950/60">
              <div className="text-[10px] text-zinc-500">Implied LTV</div>
              <div className="font-mono-num mt-0.5 text-sm font-bold text-emerald-600 dark:text-emerald-400">
                {calc.impliedLtv !== null ? `$${calc.impliedLtv.toLocaleString('en-US')}` : '∞'}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
