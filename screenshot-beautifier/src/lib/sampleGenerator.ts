export function createProceduralSampleScreenshot(width = 1280, height = 800): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return canvas;
  }

  // Background
  ctx.fillStyle = '#0B0C10';
  ctx.fillRect(0, 0, width, height);

  // Subtle top bar inside sample dashboard
  ctx.fillStyle = '#13151B';
  ctx.fillRect(0, 0, width, 68);
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fillRect(0, 67, width, 1);

  // Brand mark
  ctx.fillStyle = '#5B8DEF';
  ctx.beginPath();
  ctx.roundRect?.(36, 18, 32, 32, 8);
  ctx.fill();

  ctx.fillStyle = '#ECEEF2';
  ctx.font = '700 18px Inter, -apple-system, sans-serif';
  ctx.fillText('DistriDash', 80, 40);

  ctx.fillStyle = '#8E939E';
  ctx.font = '500 14px Inter, -apple-system, sans-serif';
  ctx.fillText('Attribution Overview · Last 30 Days', 200, 39);

  // Top right pill
  ctx.fillStyle = 'rgba(62, 207, 142, 0.14)';
  ctx.beginPath();
  ctx.roundRect?.(width - 210, 19, 174, 30, 999);
  ctx.fill();
  ctx.fillStyle = '#3ECF8E';
  ctx.font = '600 13px Inter, -apple-system, sans-serif';
  ctx.fillText('Live Stripe Sync · Active', width - 194, 39);

  // Three KPI metric cards
  const metrics = [
    { label: 'Organic MRR', value: '$4,820', delta: '+34.2%', accent: '#3ECF8E' },
    { label: 'Trial Signups', value: '318', delta: '+19.8%', accent: '#5B8DEF' },
    { label: 'Top Channel', value: 'Show HN + X', delta: '64% conv', accent: '#A855F7' },
  ];

  const cardTop = 104;
  const cardGap = 24;
  const cardW = (width - 72 - cardGap * 2) / 3;
  const cardH = 148;

  metrics.forEach((m, i) => {
    const cx = 36 + i * (cardW + cardGap);
    ctx.fillStyle = '#14161D';
    ctx.beginPath();
    ctx.roundRect?.(cx, cardTop, cardW, cardH, 16);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#8E939E';
    ctx.font = '500 14px Inter, -apple-system, sans-serif';
    ctx.fillText(m.label, cx + 24, cardTop + 38);

    ctx.fillStyle = '#ECEEF2';
    ctx.font = '800 38px Inter, -apple-system, sans-serif';
    ctx.fillText(m.value, cx + 24, cardTop + 90);

    ctx.fillStyle = m.accent;
    ctx.font = '600 14px Inter, -apple-system, sans-serif';
    ctx.fillText(m.delta, cx + 24, cardTop + 122);
  });

  // Main bottom-left Revenue Chart panel
  const chartX = 36;
  const chartY = 282;
  const chartW = Math.round((width - 96) * 0.6);
  const chartH = 472;

  ctx.fillStyle = '#14161D';
  ctx.beginPath();
  ctx.roundRect?.(chartX, chartY, chartW, chartH, 18);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.stroke();

  ctx.fillStyle = '#ECEEF2';
  ctx.font = '600 16px Inter, -apple-system, sans-serif';
  ctx.fillText('Post-to-Revenue Attribution', chartX + 26, chartY + 38);
  ctx.fillStyle = '#8E939E';
  ctx.font = '400 13px Inter, -apple-system, sans-serif';
  ctx.fillText('Daily attributed signups & Stripe MRR by social thread', chartX + 26, chartY + 62);

  // Subtle bar series
  const bars = [26, 42, 35, 58, 49, 76, 68, 94, 86, 118, 108, 136];
  const barAreaX = chartX + 30;
  const barAreaBottom = chartY + chartH - 46;
  const barSlot = (chartW - 60) / bars.length;

  bars.forEach((val, idx) => {
    const bh = Math.round((val / 145) * 290);
    const bx = barAreaX + idx * barSlot + 6;
    const by = barAreaBottom - bh;
    const grad = ctx.createLinearGradient(bx, by, bx, barAreaBottom);
    grad.addColorStop(0, idx >= 9 ? '#5B8DEF' : '#3F475E');
    grad.addColorStop(1, idx >= 9 ? 'rgba(91, 141, 239, 0.2)' : 'rgba(63, 71, 94, 0.15)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.roundRect?.(bx, by, Math.max(12, barSlot - 14), bh, 6);
    ctx.fill();
  });

  // Bottom-right Channel Leaderboard (includes sample customer/MRR row for blur redaction testing)
  const rightX = chartX + chartW + 24;
  const rightW = width - 36 - rightX;

  ctx.fillStyle = '#14161D';
  ctx.beginPath();
  ctx.roundRect?.(rightX, chartY, rightW, chartH, 18);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.stroke();

  ctx.fillStyle = '#ECEEF2';
  ctx.font = '600 16px Inter, -apple-system, sans-serif';
  ctx.fillText('Top Converting Posts', rightX + 24, chartY + 38);

  const rows = [
    { post: 'r/SaaS · Launch Story', clicks: '1,420 clicks', mrr: '$1,840 MRR' },
    { post: 'Show HN · Open Tools', clicks: '980 clicks', mrr: '$1,490 MRR' },
    { post: 'X Thread · Dark Social', clicks: '765 clicks', mrr: '$920 MRR' },
    { post: 'Founder · Internal Sync', clicks: 'stripe_live_98k2...', mrr: '$570 MRR' },
  ];

  rows.forEach((row, idx) => {
    const ry = chartY + 76 + idx * 92;
    ctx.fillStyle = '#1B1E27';
    ctx.beginPath();
    ctx.roundRect?.(rightX + 20, ry, rightW - 40, 74, 12);
    ctx.fill();

    ctx.fillStyle = '#ECEEF2';
    ctx.font = '600 14px Inter, -apple-system, sans-serif';
    ctx.fillText(row.post, rightX + 36, ry + 30);

    ctx.fillStyle = '#8E939E';
    ctx.font = '400 13px monospace';
    ctx.fillText(row.clicks, rightX + 36, ry + 54);

    ctx.fillStyle = '#3ECF8E';
    ctx.font = '700 14px Inter, -apple-system, sans-serif';
    ctx.fillText(row.mrr, rightX + rightW - 140, ry + 42);
  });

  return canvas;
}
