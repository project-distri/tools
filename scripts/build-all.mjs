import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverTools } from './tool-discovery.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'dist');
const bridgeSourcePath = path.join(__dirname, 'embed-bridge.js');

function runNpm(cwd, args) {
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  execFileSync(npmCmd, args, { cwd, stdio: 'inherit' });
}

function injectEmbedBridge(htmlPath) {
  if (!fs.existsSync(htmlPath)) return;
  let html = fs.readFileSync(htmlPath, 'utf8');
  if (html.includes('embed-bridge.js')) return;

  const tag = '<script src="../_shared/embed-bridge.js"></script>';
  if (html.includes('</title>')) {
    html = html.replace('</title>', `</title>\n    ${tag}`);
  } else if (html.includes('</head>')) {
    html = html.replace('</head>', `    ${tag}\n  </head>`);
  } else {
    html = `${tag}\n${html}`;
  }
  fs.writeFileSync(htmlPath, html);
}

const tools = discoverTools();

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(path.join(outDir, 'tools'), { recursive: true });
fs.mkdirSync(path.join(outDir, 'embed', '_shared'), { recursive: true });
fs.copyFileSync(bridgeSourcePath, path.join(outDir, 'embed', '_shared', 'embed-bridge.js'));

for (const tool of tools) {
  const nodeModulesDir = path.join(tool.dir, 'node_modules');
  const toolDistDir = path.join(tool.dir, 'dist');

  console.log(`\n==> Building ${tool.slug}...`);
  if (!fs.existsSync(nodeModulesDir)) {
    const hasLock = fs.existsSync(path.join(tool.dir, 'package-lock.json'));
    runNpm(tool.dir, [hasLock ? 'ci' : 'install']);
  }

  runNpm(tool.dir, ['run', 'build']);

  // Primary standalone tool path: distridash.com/tools/<slug>/
  const standaloneTargetDir = path.join(outDir, 'tools', tool.slug);
  fs.cpSync(toolDistDir, standaloneTargetDir, { recursive: true });

  // Legacy /embed/<slug>/ path preserved with embed bridge for optional iframe usage
  const embedTargetDir = path.join(outDir, 'embed', tool.slug);
  fs.cpSync(toolDistDir, embedTargetDir, { recursive: true });
  injectEmbedBridge(path.join(embedTargetDir, 'index.html'));

  // Lightweight direct-slug redirect (/qr-code-generator/ -> /tools/qr-code-generator/)
  const slugRedirectDir = path.join(outDir, tool.slug);
  fs.mkdirSync(slugRedirectDir, { recursive: true });
  fs.writeFileSync(
    path.join(slugRedirectDir, 'index.html'),
    `<!doctype html><html><head><meta charset="UTF-8"><meta http-equiv="refresh" content="0;url=/tools/${tool.slug}/"><script>window.location.replace('/tools/${tool.slug}/');</script></head><body><a href="/tools/${tool.slug}/">Open ${tool.title}</a></body></html>`
  );
}

const manifestPayload = {
  generatedAt: new Date().toISOString(),
  tools: tools.map(({ slug, title, tag, description, ctaLabel }) => ({
    slug,
    title,
    tag,
    description,
    ctaLabel,
    path: `/tools/${slug}/`,
    embedPath: `/embed/${slug}/`,
  })),
};
fs.writeFileSync(
  path.join(outDir, 'tools', 'manifest.json'),
  `${JSON.stringify(manifestPayload, null, 2)}\n`
);
fs.writeFileSync(
  path.join(outDir, 'embed', 'manifest.json'),
  `${JSON.stringify(manifestPayload, null, 2)}\n`
);

const cardsHtml = tools
  .map(
    (tool) => `
      <a href="/tools/${tool.slug}/" class="card">
        <div class="badge">${tool.tag}</div>
        <h2>${tool.title}</h2>
        <p>${tool.description}</p>
        <span class="cta">${tool.ctaLabel} →</span>
      </a>`
  )
  .join('\n');

const indexHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Free Founder Distribution Tools | DistriDash</title>
    <meta name="description" content="Free tools for indie founders by DistriDash." />
    <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%234f46e5'/%3E%3Cpath d='M9 11h14M9 16h10M9 21h6' stroke='%23ffffff' stroke-width='2.5' stroke-linecap='round'/%3E%3Ccircle cx='22' cy='21' r='2.5' fill='%2310b981'/%3E%3C/svg%3E" />
    <style>
      :root { color-scheme: light dark; }
      * { box-sizing: border-box; }
      body {
        margin: 0;
        font-family: Inter, ui-sans-serif, system-ui, -apple-system, sans-serif;
        background: #fafafa;
        color: #09090b;
        line-height: 1.5;
      }
      @media (prefers-color-scheme: dark) {
        body { background: #09090b; color: #fafafa; }
        .card { background: #111114; border-color: #27272a; }
        .card:hover { border-color: #6366f1; }
        .card p, .subtitle, footer { color: #a1a1aa; }
        .badge { background: rgba(99, 102, 241, 0.16); color: #a5b4fc; }
      }
      .wrap { max-width: 980px; margin: 0 auto; padding: 56px 24px; }
      .eyebrow {
        display: inline-block;
        font-size: 12px;
        font-weight: 600;
        color: #4f46e5;
        text-decoration: none;
        margin-bottom: 10px;
      }
      h1 { margin: 0 0 10px; font-size: clamp(26px, 4vw, 34px); letter-spacing: -0.02em; }
      .subtitle { margin: 0 0 36px; font-size: 15px; color: #52525b; max-width: 620px; }
      .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 18px; }
      .card {
        display: flex;
        flex-direction: column;
        padding: 22px;
        border-radius: 16px;
        border: 1px solid #e4e4e7;
        background: #ffffff;
        text-decoration: none;
        color: inherit;
        transition: border-color 0.15s, transform 0.15s;
      }
      .card:hover { border-color: #4f46e5; transform: translateY(-2px); }
      .badge {
        align-self: flex-start;
        font-size: 11px;
        font-weight: 600;
        padding: 3px 9px;
        border-radius: 999px;
        background: #eef2ff;
        color: #4338ca;
        margin-bottom: 12px;
      }
      .card h2 { margin: 0 0 8px; font-size: 17px; }
      .card p { margin: 0 0 18px; font-size: 13px; color: #52525b; flex: 1; }
      .cta { font-size: 13px; font-weight: 600; color: #4f46e5; }
      footer { margin-top: 44px; font-size: 12px; color: #71717a; }
      footer a { color: inherit; }
    </style>
  </head>
  <body>
    <main class="wrap">
      <a class="eyebrow" href="https://distridash.com/?utm_source=tools&utm_medium=free_tool&utm_campaign=tools_index">DistriDash Tools ↗</a>
      <h1>Free Founder Distribution Tools</h1>
      <p class="subtitle">Simple, fast utilities to launch across Reddit, X, Hacker News, email, and print—built by DistriDash.</p>
      <section class="grid">${cardsHtml}
      </section>
      <footer>Built by <a href="https://distridash.com/?utm_source=tools&utm_medium=free_tool&utm_campaign=tools_index">DistriDash</a></footer>
    </main>
  </body>
</html>
`;

const notFoundHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Tool Not Found | DistriDash Tools</title>
    <style>
      body { font-family: Inter, ui-sans-serif, system-ui, sans-serif; display: grid; place-items: center; min-height: 100vh; margin: 0; background: #fafafa; color: #09090b; }
      .box { text-align: center; padding: 24px; }
      a { display: inline-block; margin-top: 12px; padding: 10px 16px; border-radius: 10px; background: #4f46e5; color: #fff; text-decoration: none; font-size: 14px; font-weight: 600; }
    </style>
  </head>
  <body>
    <div class="box">
      <h1>Page not found</h1>
      <p>The tool URL you requested doesn&apos;t exist.</p>
      <a href="/tools">View all tools</a>
    </div>
  </body>
</html>
`;

fs.writeFileSync(path.join(outDir, 'index.html'), indexHtml);
fs.writeFileSync(path.join(outDir, 'tools', 'index.html'), indexHtml);
fs.writeFileSync(path.join(outDir, '404.html'), notFoundHtml);
fs.writeFileSync(
  path.join(outDir, 'embed', 'index.html'),
  `<!doctype html><html><head><meta charset="UTF-8"><meta http-equiv="refresh" content="0;url=/tools"><script>window.location.replace('/tools');</script></head><body><a href="/tools">Continue to DistriDash Tools</a></body></html>`
);

// Verify wrangler.jsonc routes cover every discovered tool slug
const wranglerPath = path.join(rootDir, 'wrangler.jsonc');
if (fs.existsSync(wranglerPath)) {
  const wranglerRaw = fs.readFileSync(wranglerPath, 'utf8');
  const missing = tools.filter((t) => !wranglerRaw.includes(`/tools/${t.slug}*`));
  if (missing.length > 0) {
    console.warn(
      `\n[warn] Missing standalone Worker routes in wrangler.jsonc for: ${missing
        .map((m) => `distridash.com/tools/${m.slug}*`)
        .join(', ')}`
    );
  }
}

console.log(`\nDone! Unified output (${tools.length} tools) ready in ${outDir}`);
