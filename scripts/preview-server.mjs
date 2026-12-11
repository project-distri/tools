import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverTools } from './tool-discovery.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');

const portArg = process.argv.find((arg) => arg.startsWith('--port='));
const PORT = Number(portArg ? portArg.split('=')[1] : process.env.PORT || 4173);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
};

if (!fs.existsSync(path.join(distDir, 'embed', 'manifest.json'))) {
  console.log('dist/ not found — building all tools first...');
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  execFileSync(npmCmd, ['run', 'build'], { cwd: rootDir, stdio: 'inherit' });
}

const tools = discoverTools();

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderLocalHubHtml() {
  const rows = tools
    .map(
      (tool) => `
      <div class="card">
        <div class="tag">${escapeHtml(tool.tag)}</div>
        <h2>${escapeHtml(tool.title)}</h2>
        <p>${escapeHtml(tool.description)}</p>
        <div class="actions">
          <a class="btn primary" href="/tools/${encodeURIComponent(tool.slug)}/">Open Tool (Standalone)</a>
          <a class="btn" href="/preview/${encodeURIComponent(tool.slug)}">Legacy Embed</a>
        </div>
      </div>`
    )
    .join('\n');

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Local Team Preview | DistriDash Tools</title>
    <style>
      :root { --bg: #ffffff; --fg: #09090b; --muted: #71717a; --card: #ffffff; --border: #e4e4e7; --primary: #2563eb; }
      [data-theme="dark"] { --bg: #09090b; --fg: #fafafa; --muted: #a1a1aa; --card: #111114; --border: #27272a; --primary: #5b8def; }
      * { box-sizing: border-box; }
      body { margin: 0; font-family: Inter, system-ui, sans-serif; background: var(--bg); color: var(--fg); line-height: 1.5; }
      .wrap { max-width: 1120px; margin: 0 auto; padding: 48px 24px; }
      .top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 32px; }
      h1 { margin: 0 0 6px; font-size: 28px; letter-spacing: -0.02em; }
      .sub { margin: 0; color: var(--muted); font-size: 14px; }
      .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 18px; }
      .card { display: flex; flex-direction: column; padding: 20px; border-radius: 14px; border: 1px solid var(--border); background: var(--card); }
      .tag { align-self: flex-start; font-size: 11px; font-weight: 600; padding: 2px 9px; border-radius: 999px; background: rgba(37,99,235,0.1); color: var(--primary); margin-bottom: 10px; }
      h2 { margin: 0 0 8px; font-size: 17px; }
      p { margin: 0 0 18px; font-size: 13px; color: var(--muted); flex: 1; }
      .actions { display: flex; gap: 8px; flex-wrap: wrap; }
      .btn { display: inline-flex; align-items: center; padding: 8px 12px; border-radius: 8px; border: 1px solid var(--border); text-decoration: none; font-size: 12px; font-weight: 600; color: var(--fg); }
      .btn.primary { background: var(--primary); border-color: var(--primary); color: #fff; }
      .manifest { margin-top: 28px; font-size: 12px; color: var(--muted); }
      .manifest a { color: var(--primary); }
    </style>
  </head>
  <body>
    <main class="wrap">
      <div class="top">
        <div>
          <h1>DistriDash Tools · Local Team Preview</h1>
          <p class="sub">Test every standalone tool directly at <code>/tools/&lt;slug&gt;/</code> matching production <code>distridash.com/tools/&lt;slug&gt;/</code>.</p>
        </div>
      </div>
      <section class="grid">${rows}</section>
      <p class="manifest">Public build manifest: <a href="/tools/manifest.json">/tools/manifest.json</a></p>
    </main>
  </body>
</html>`;
}

function renderMockEmbedHostHtml(tool) {
  return `<!doctype html>
<html lang="en" data-theme="light">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(tool.title)} · Mock Embed Host | DistriDash</title>
    <style>
      :root {
        --background: 0 0% 100%;
        --foreground: 240 10% 3.9%;
        --muted: 240 4.8% 95.9%;
        --muted-foreground: 240 3.8% 46.1%;
        --border: 240 5.9% 90%;
      }
      [data-theme="dark"] {
        --background: 240 10% 3.9%;
        --foreground: 0 0% 98%;
        --muted: 240 3.7% 15.9%;
        --muted-foreground: 240 5% 64.9%;
        --border: 240 3.7% 15.9%;
      }
      * { box-sizing: border-box; margin: 0; padding: 0; }
      body {
        font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
        background-color: hsl(var(--background));
        color: hsl(var(--foreground));
        line-height: 1.6;
        transition: background-color 0.2s, color 0.2s;
      }
      .sim-bar {
        position: sticky;
        top: 0;
        z-index: 50;
        border-bottom: 1px solid hsl(var(--border));
        background: hsla(var(--background) / 0.88);
        backdrop-filter: blur(10px);
      }
      .sim-inner {
        max-width: 1280px;
        margin: 0 auto;
        padding: 12px 2rem;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }
      .sim-left { display: flex; align-items: center; gap: 12px; font-size: 13px; }
      .sim-pill {
        padding: 2px 9px;
        border-radius: 9999px;
        background: hsl(var(--muted));
        color: hsl(var(--muted-foreground));
        font-size: 11px;
        font-weight: 600;
      }
      .sim-controls { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .ctrl-btn {
        height: 32px;
        padding: 0 10px;
        border-radius: 8px;
        border: 1px solid hsl(var(--border));
        background: hsl(var(--muted));
        color: hsl(var(--foreground));
        font-size: 12px;
        font-weight: 500;
        cursor: pointer;
        text-decoration: none;
        display: inline-flex;
        align-items: center;
      }
      .ctrl-btn.active { border-color: #2563eb; color: #2563eb; }
      .container {
        max-width: 1280px;
        margin: 0 auto;
        padding: 36px 2rem 56px;
        transition: max-width 0.2s ease;
      }
      .crumbs {
        display: flex;
        align-items: center;
        gap: 10px;
        font-size: 0.85rem;
        color: hsl(var(--muted-foreground));
        margin-bottom: 10px;
      }
      .crumbs a { color: inherit; text-decoration: none; }
      h1 { font-size: clamp(1.6rem, 3vw, 2.2rem); font-weight: 800; letter-spacing: -0.025em; line-height: 1.2; }
      .desc { margin: 8px 0 8px; font-size: 0.95rem; color: hsl(var(--muted-foreground)); max-width: 720px; }
      .sim-footer {
        border-top: 1px solid hsl(var(--border));
        padding: 24px 2rem;
        text-align: center;
        font-size: 12px;
        color: hsl(var(--muted-foreground));
      }
    </style>
  </head>
  <body>
    <header class="sim-bar">
      <div class="sim-inner">
        <div class="sim-left">
          <a href="/" class="ctrl-btn">← Team Hub</a>
          <span style="font-weight:700">DistriDash Mock Embed Host</span>
          <span class="sim-pill" id="height-badge">height: 760px</span>
        </div>
        <div class="sim-controls">
          <button type="button" class="ctrl-btn active" data-width="1280px">Desktop</button>
          <button type="button" class="ctrl-btn" data-width="768px">Tablet</button>
          <button type="button" class="ctrl-btn" data-width="414px">Mobile</button>
          <button type="button" class="ctrl-btn" id="theme-btn">Theme: Light</button>
          <a class="ctrl-btn" href="/embed/${encodeURIComponent(tool.slug)}/" target="_blank">Open Standalone ↗</a>
        </div>
      </div>
    </header>

    <main class="container" id="host-container">
      <div class="crumbs">
        <a href="/">← All Free Tools</a>
        <span>/</span>
        <span class="sim-pill">${escapeHtml(tool.tag)}</span>
      </div>
      <h1>${escapeHtml(tool.title)}</h1>
      <p class="desc">${escapeHtml(tool.description)}</p>

      <iframe
        id="tool-frame"
        title="${escapeHtml(tool.title)}"
        src="/embed/${encodeURIComponent(tool.slug)}/?embed=1&theme=light"
        scrolling="no"
        style="width: calc(100% + 8px); margin-left: -4px; height: 760px; border: 0; display: block; background: transparent;"
        allow="clipboard-write"
      ></iframe>
    </main>

    <footer class="sim-footer">
      Simulated same-origin parent host (<code>distridash.com/tools/${escapeHtml(tool.slug)}</code>) · Matches production <code>ToolEmbed</code> bridge
    </footer>

    <script>
      (function () {
        var frame = document.getElementById('tool-frame');
        var heightBadge = document.getElementById('height-badge');
        var themeBtn = document.getElementById('theme-btn');
        var container = document.getElementById('host-container');
        var theme = 'light';

        window.addEventListener('message', function (event) {
          if (event.origin !== window.location.origin) return;
          if (event.data && event.data.type === 'distridash:embed-resize' && typeof event.data.height === 'number') {
            var next = Math.max(360, Math.ceil(event.data.height));
            frame.style.height = next + 'px';
            heightBadge.textContent = 'height: ' + next + 'px';
          }
        });

        themeBtn.addEventListener('click', function () {
          theme = theme === 'light' ? 'dark' : 'light';
          document.documentElement.setAttribute('data-theme', theme);
          themeBtn.textContent = 'Theme: ' + (theme === 'dark' ? 'Dark' : 'Light');
          frame.contentWindow && frame.contentWindow.postMessage({ type: 'distridash:theme', theme: theme }, window.location.origin);
        });

        document.querySelectorAll('[data-width]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            document.querySelectorAll('[data-width]').forEach(function (b) { b.classList.remove('active'); });
            btn.classList.add('active');
            container.style.maxWidth = btn.getAttribute('data-width');
          });
        });
      })();
    </script>
  </body>
</html>`;
}

function serveStaticFile(filePath, res) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': contentType });
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
  const pathname = decodeURIComponent(url.pathname);

  if (pathname === '/favicon.ico') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (pathname === '/' || pathname === '/tools' || pathname === '/tools/' || pathname === '/preview' || pathname === '/preview/') {
    res.writeHead(200, { 'Content-Type': MIME_TYPES['.html'] });
    res.end(renderLocalHubHtml());
    return;
  }

  if (pathname.startsWith('/preview/')) {
    const slug = pathname.replace(/^\/preview\//, '').replace(/\/+$/, '');
    const tool = tools.find((t) => t.slug === slug);
    if (!tool) {
      res.writeHead(404, { 'Content-Type': MIME_TYPES['.html'] });
      res.end('<h1>Tool not found</h1><p><a href="/">Back to hub</a></p>');
      return;
    }
    res.writeHead(200, { 'Content-Type': MIME_TYPES['.html'] });
    res.end(renderMockEmbedHostHtml(tool));
    return;
  }

  const relPath = pathname.replace(/^\/+/, '');
  const candidate = path.resolve(distDir, relPath);
  if (!candidate.startsWith(distDir)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
    const indexCandidate = path.join(candidate, 'index.html');
    if (fs.existsSync(indexCandidate)) {
      serveStaticFile(indexCandidate, res);
      return;
    }
  }

  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    serveStaticFile(candidate, res);
    return;
  }

  const notFoundPath = path.join(distDir, '404.html');
  if (fs.existsSync(notFoundPath)) {
    res.writeHead(404, { 'Content-Type': MIME_TYPES['.html'] });
    res.end(fs.readFileSync(notFoundPath));
    return;
  }

  res.writeHead(404);
  res.end('Not found');
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`\nDistriDash Tools Local Preview running at http://127.0.0.1:${PORT}`);
  console.log('Open any standalone tool directly (matching distridash.com/tools/<slug>/):');
  for (const tool of tools) {
    console.log(`  • http://127.0.0.1:${PORT}/tools/${tool.slug}/`);
  }
  console.log('');
});
