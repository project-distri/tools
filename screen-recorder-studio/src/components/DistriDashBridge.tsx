/**
 * @module DistriDashBridge
 *
 * Permanent DistriDash attribution spotlight card matching sibling DistriDash tools
 * (`carousel-maker`, `mrr-milestone-card-generator`, and `screenshot-beautifier`).
 * Connects free zero-watermark demo recordings back to DistriDash launch & MRR tracking.
 */
import { ArrowRight, ExternalLink } from "lucide-react";

const DISTRIDASH_UTM_URL =
  "https://distridash.com/?utm_source=tools&utm_medium=free_tool&utm_campaign=screen_recorder_studio";

interface DistriDashBridgeProps {
  /**
   * "banner": Permanent bottom-right spotlight card matching Carousel/MRR tools.
   * "rail": Compact attribution card pinned in the Studio Inspector rail footer matching Screenshot Beautifier.
   */
  variant?: "banner" | "rail";
}

export function DistriDashBridge({ variant = "banner" }: DistriDashBridgeProps) {
  if (variant === "rail") {
    return (
      <div
        className="mt-auto border-t p-3"
        style={{ borderColor: "var(--rs-border-soft)" }}
      >
        <a
          href={DISTRIDASH_UTM_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="group block rounded-xl p-2.5 transition-all"
          style={{
            background: "var(--rs-surface)",
            border: "1px solid var(--rs-border)",
            boxShadow: "var(--rs-shadow-raised)",
          }}
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-bold" style={{ color: "var(--rs-ink)" }}>
                <span
                  className="inline-block h-2 w-2 rounded-full"
                  style={{ background: "var(--rs-accent)" }}
                />
                <span>Built by DistriDash</span>
              </div>
              <p className="mt-1 text-[11px] leading-snug" style={{ color: "var(--rs-ink-2)" }}>
                Posting this product demo to X or Reddit? Track which posts drive signups &amp; MRR.
              </p>
            </div>
            <ExternalLink
              size={13}
              className="mt-0.5 shrink-0 opacity-70 transition-opacity group-hover:opacity-100"
              style={{ color: "var(--rs-accent-text)" }}
            />
          </div>
        </a>
      </div>
    );
  }

  return (
    <aside
      aria-label="DistriDash Attribution Banner"
      className="rs-surface rs-squircle w-full rounded-2xl p-4 sm:p-5"
    >
      <div className="flex flex-col justify-between gap-3.5 sm:flex-row sm:items-center">
        <div className="space-y-1">
          <div
            className="text-[11px] font-semibold tracking-wide uppercase"
            style={{ color: "var(--rs-accent-text)" }}
          >
            Beyond Views · DistriDash
          </div>
          <h3 className="text-sm font-semibold" style={{ color: "var(--rs-ink)" }}>
            Product demos earn clicks. Want to know which launch posts bring paying users?
          </h3>
          <p className="max-w-xl text-xs leading-relaxed" style={{ color: "var(--rs-ink-2)" }}>
            DistriDash ties your X, Reddit, and Show HN launch demos directly back to user signups
            and Stripe MRR—so you double down on what converts.
          </p>
        </div>

        <a
          href={DISTRIDASH_UTM_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold transition hover:opacity-90"
          style={{
            background: "var(--rs-ink)",
            color: "var(--rs-bg)",
          }}
        >
          <span>Explore DistriDash</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </a>
      </div>
    </aside>
  );
}
