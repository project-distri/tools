import type { CopyFormat, GeneratedUtmLink } from '../types/utm';

const CSV_FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

/**
 * Formats generated links into plain URL lines, Markdown checklist items, or spreadsheet TSV.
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
          .map((cell) => cell.replace(/[\t\r\n]+/g, ' '))
          .join('\t')
      );
      return [header, ...rows].join('\n');
    }
  }
}

/**
 * Escapes a single CSV cell per RFC-4180 and neutralizes spreadsheet formula injection.
 */
export function escapeCsvCell(value: string): string {
  const safeValue = CSV_FORMULA_PREFIX_RE.test(value) ? `'${value}` : value;
  if (/[",\r\n]/.test(safeValue)) {
    return `"${safeValue.replace(/"/g, '""')}"`;
  }
  return safeValue;
}

/**
 * Generates an RFC-4180 compliant CSV string for all generated UTM links.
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
  URL.revokeObjectURL(objectUrl);
}

/**
 * Copies text to the clipboard with an execCommand fallback when Clipboard API is restricted.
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
    // Fall through to legacy textarea fallback
  }

  try {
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
