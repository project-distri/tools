/**
 * @module lib/export
 * @description Clipboard formatting (`urls`, `markdown`, `tsv`), RFC-4180 CSV serialization
 * with spreadsheet formula-injection neutralization, Blob downloads, and clipboard fallbacks.
 */

import type { CopyFormat, GeneratedUtmLink } from '../types/utm';

// Leading `=`, `+`, `-`, `@`, `\t`, or `\r` triggers formula evaluation in Excel / Google Sheets when unescaped.
const CSV_FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

/**
 * Formats generated links into plain URL lines, Markdown checklist items, or spreadsheet TSV.
 *
 * @param links - Visible generated links to serialize.
 * @param format - Target clipboard layout (`'urls'`, `'markdown'`, or `'tsv'`).
 * @returns Formatted text block, or `""` when `links` is empty.
 */
export function formatCopyAll(links: GeneratedUtmLink[], format: CopyFormat): string {
  if (links.length === 0) {
    return '';
  }

  switch (format) {
    case 'urls':
      return links.map((link) => link.rawUrl).join('\n');
    case 'markdown':
      return links
        .map((link) => `- **${link.groupLabel} · ${link.label}**: ${link.rawUrl}`)
        .join('\n');
    case 'tsv': {
      const header = ['Channel', 'Placement', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'URL'].join('\t');
      const rows = links.map((link) =>
        [
          link.groupLabel,
          link.label,
          link.utmSource,
          link.utmMedium,
          link.utmCampaign,
          link.utmContent,
          link.utmTerm,
          link.rawUrl,
        ]
          // Flatten embedded tabs/newlines so a custom label cannot split a spreadsheet row across columns.
          .map((cell) => cell.replace(/[\t\r\n]+/g, ' '))
          .join('\t')
      );
      return [header, ...rows].join('\n');
    }
  }
}

/**
 * Escapes a single CSV cell per RFC-4180 and neutralizes spreadsheet formula injection.
 *
 * @param value - Unescaped cell string.
 * @returns Formula-neutralized and RFC-4180-quoted CSV cell string.
 */
export function escapeCsvCell(value: string): string {
  // Prefix with `'` before RFC-4180 quoting so spreadsheet importers treat formula-like strings as literal text.
  const safeValue = CSV_FORMULA_PREFIX_RE.test(value) ? `'${value}` : value;
  if (/[",\r\n]/.test(safeValue)) {
    return `"${safeValue.replace(/"/g, '""')}"`;
  }
  return safeValue;
}

/**
 * Generates an RFC-4180 compliant CSV string for all generated UTM links.
 *
 * @param links - Generated link rows to export.
 * @returns CSV document containing lowercase snake_case headers and escaped rows.
 */
export function buildCsvContent(links: GeneratedUtmLink[]): string {
  const headers = [
    'channel',
    'placement',
    'utm_source',
    'utm_medium',
    'utm_campaign',
    'utm_content',
    'utm_term',
    'url',
  ];

  const rows = links.map((link) =>
    [
      link.groupLabel,
      link.label,
      link.utmSource,
      link.utmMedium,
      link.utmCampaign,
      link.utmContent,
      link.utmTerm,
      link.rawUrl,
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  return [headers.join(','), ...rows].join('\n');
}

/**
 * Triggers a pure client-side CSV download using an object Blob URL.
 *
 * @param links - Visible generated links to include in the export.
 * @param campaignSlug - Sanitized campaign slug used to name `<slug>-utm-links.csv` (falls back to `'organic'`).
 */
export function downloadCsv(links: GeneratedUtmLink[], campaignSlug: string): void {
  const csv = buildCsvContent(links);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const objectUrl = URL.createObjectURL(blob);

  const fileSlug = campaignSlug || 'organic';
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = `${fileSlug}-utm-links.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  // Release the temporary Blob URL immediately after triggering the download.
  URL.revokeObjectURL(objectUrl);
}

/**
 * Copies text to the clipboard with an execCommand fallback when Clipboard API is restricted.
 *
 * @param text - Plaintext payload to copy.
 * @returns `true` if either the async Clipboard API or legacy textarea fallback succeeded.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) {
    return false;
  }

  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to legacy textarea fallback (e.g., restricted iframe permissions)
  }

  try {
    // Offscreen readonly textarea allows `execCommand('copy')` when async Clipboard API is blocked or non-HTTPS.
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}
