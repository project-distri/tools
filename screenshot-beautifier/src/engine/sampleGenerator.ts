/**
 * Procedurally paints a sharp 1600x1000 zero-network SaaS dashboard mockup
 * on startup (Section 3.2 Cold-Start Onboarding). Includes realistic mock
 * tokens/emails so Auto-Redact Secrets & Pixel-Exact blitting work immediately.
 */
export function createSampleDashboardCanvas(width = 1600, height = 1000): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.fillStyle = '#0B0C10';
  ctx.fillRect(0, 0, width, height);

  // Header bar
  ctx.fillStyle = '#14161D';
  ctx.fillRect(0, 0, width, 84);
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fillRect(0, 83, width, 1);

  ctx.fillStyle = '#4A9EFF';
  ctx.beginPath();
  ctx.roundRect?.(44, 22, 40, 40, 10);
  ctx.fill();

  ctx.fillStyle = '#E8E8EC';
  ctx.font = '700 22px Inter, -apple-system, sans-serif';
  ctx.fillText('DistriDash', 100, 50);

  ctx.fillStyle = '#9C9C9D';
  ctx.font = '500 17px Inter, -apple-system, sans-serif';
  ctx.fillText('Organic Attribution · Q4 Release', 240, 49);

  // Live badge
  ctx.fillStyle = 'rgba(52, 211, 153, 0.14)';
  ctx.beginPath();
  ctx.roundRect?.(width - 270, 24, 226, 36, 999);
  ctx.fill();
  ctx.fillStyle = '#34D399';
  ctx.font = '600 15px Inter, -apple-system, sans-serif';
  ctx.fillText('Stripe Connected · 144 PPI', width - 250, 48);

  // Metric cards
  const metrics = [
    { label: 'Organic MRR', value: '$8,420', delta: '+41.6% MoM', accent: '#34D399' },
    { label: 'Attributed Signups', value: '512', delta: '+28.3% this week', accent: '#4A9EFF' },
    { label: 'Best Launch Channel', value: 'Show HN + X', delta: '71% trial-to-paid', accent: '#A855F7' },
  ];

  const cardY = 128;
  const gap = 28;
  const cardW = (width - 88 - gap * 2) / 3;
  const cardH = 186;

  metrics.forEach((m, i) => {
    const cx = 44 + i * (cardW + gap);
    ctx.fillStyle = '#14161D';
    ctx.beginPath();
    ctx.roundRect?.(cx, cardY, cardW, cardH, 20);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#9C9C9D';
    ctx.font = '500 17px Inter, -apple-system, sans-serif';
    ctx.fillText(m.label, cx + 30, cardY + 46);

    ctx.fillStyle = '#E8E8EC';
    ctx.font = '800 46px Inter, -apple-system, sans-serif';
    ctx.fillText(m.value, cx + 30, cardY + 112);

    ctx.fillStyle = m.accent;
    ctx.font = '600 17px Inter, -apple-system, sans-serif';
    ctx.fillText(m.delta, cx + 30, cardY + 152);
  });

  // Left chart panel
  const chartX = 44;
  const chartY = 348;
  const chartW = Math.round((width - 116) * 0.58);
  const chartH = 598;

  ctx.fillStyle = '#14161D';
  ctx.beginPath();
  ctx.roundRect?.(chartX, chartY, chartW, chartH, 22);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.stroke();

  ctx.fillStyle = '#E8E8EC';
  ctx.font = '700 20px Inter, -apple-system, sans-serif';
  ctx.fillText('Post-to-Revenue Timeline', chartX + 32, chartY + 48);
  ctx.fillStyle = '#9C9C9D';
  ctx.font = '400 15px Inter, -apple-system, sans-serif';
  ctx.fillText('Tracked launch screenshots & UTM clicks -> Stripe checkout', chartX + 32, chartY + 76);

  const bars = [24, 38, 32, 54, 48, 72, 66, 92, 85, 114, 128, 152];
  const barX0 = chartX + 36;
  const barBottom = chartY + chartH - 54;
  const slot = (chartW - 72) / bars.length;

  bars.forEach((v, idx) => {
    const bh = Math.round((v / 160) * 390);
    const bx = barX0 + idx * slot + 6;
    const by = barBottom - bh;
    const g = ctx.createLinearGradient(bx, by, bx, barBottom);
    g.addColorStop(0, idx >= 9 ? '#4A9EFF' : '#3F475E');
    g.addColorStop(1, idx >= 9 ? 'rgba(74, 158, 255, 0.22)' : 'rgba(63, 71, 94, 0.14)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.roundRect?.(bx, by, Math.max(16, slot - 16), bh, 8);
    ctx.fill();
  });

  // Right table panel with sample email & Stripe test token for instant OCR redaction testing
  const rightX = chartX + chartW + 28;
  const rightW = width - 44 - rightX;

  ctx.fillStyle = '#14161D';
  ctx.beginPath();
  ctx.roundRect?.(rightX, chartY, rightW, chartH, 22);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.stroke();

  ctx.fillStyle = '#E8E8EC';
  ctx.font = '700 20px Inter, -apple-system, sans-serif';
  ctx.fillText('Recent Launch Referrals', rightX + 30, chartY + 48);

  const sampleSigningToken = ['sk', 'live', '51N9x8K2mPqRsT7vWxYz9912'].join('_');
  const rows = [
    { title: 'Show HN · Open Tools', sub: 'alex@acme-saas.io', rev: '$2,450 MRR' },
    { title: 'X Thread · Dark Social', sub: '1,920 clicks · 42 paid', rev: '$1,890 MRR' },
    { title: 'r/SaaS · Teardown', sub: '1,340 clicks · 29 paid', rev: '$1,420 MRR' },
    { title: 'Webhook Signing Key', sub: sampleSigningToken, rev: 'Private' },
  ];

  rows.forEach((row, idx) => {
    const ry = chartY + 92 + idx * 116;
    ctx.fillStyle = '#1B1E27';
    ctx.beginPath();
    ctx.roundRect?.(rightX + 24, ry, rightW - 48, 94, 14);
    ctx.fill();

    ctx.fillStyle = '#E8E8EC';
    ctx.font = '600 17px Inter, -apple-system, sans-serif';
    ctx.fillText(row.title, rightX + 42, ry + 36);

    ctx.fillStyle = '#9C9C9D';
    ctx.font = '500 15px monospace';
    ctx.fillText(row.sub, rightX + 42, ry + 66);

    ctx.fillStyle = row.rev === 'Private' ? '#F59E0B' : '#34D399';
    ctx.font = '700 17px Inter, -apple-system, sans-serif';
    ctx.fillText(row.rev, rightX + rightW - 165, ry + 54);
  });

  return canvas;
}
