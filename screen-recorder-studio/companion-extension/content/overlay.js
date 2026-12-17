/**
 * @module companion-extension/content/overlay
 *
 * Shadow DOM Companion Overlay (`#distridash-extension-recorder-overlay`):
 * 1. Click-to-Blur DOM privacy masking preserving original CSS filter & priority.
 * 2. Smooth quadratic Bézier midpoint telestrator ink drawing with 2500 ms auto-fade.
 * 3. External click & blurred DOM rectangle telemetry streaming back to Screen Studio.
 */
const OVERLAY_ROOT_ID = "distridash-extension-recorder-overlay";
const FADE_DELAY_MS = 2500;
const FADE_DURATION_MS = 900;

const DRAW_COLORS = ["#ef4444", "#facc15", "#22c55e", "#3b82f6", "#ffffff"];
const BRUSH_SIZES = [4, 9, 16];
const MAX_CURSOR_SAMPLES = 100_000;
const MAX_MASK_RECTS = 200;
const CURSOR_MOVE_MIN_INTERVAL_MS = 16;

let initialized = false;
let currentMode = "idle"; // "idle" | "blur" | "draw"
let drawColor = DRAW_COLORS[0];
let brushSize = BRUSH_SIZES[1];
let autoFade = true;

const telemetrySession = {
  startedAt: Date.now(),
  cursorSamples: [],
  maskRects: [],
};

let shadowRoot = null;
let overlayHost = null;
let drawCanvas = null;
let drawCtx = null;
let blurHighlightEl = null;
let toolbarEl = null;
let strokes = [];
let activeStroke = null;
let drawRaf = null;
let listenerAbort = null;
let lastMoveSampleAt = 0;
let lastMoveX = -999;
let lastMoveY = -999;

function setToolbarStatus(text) {
  const statusEl = shadowRoot?.querySelector("[data-status]");
  if (statusEl) statusEl.textContent = text;
}

function recordCursorSample(xPx, yPx, type = "move") {
  const now = performance.now();
  if (type === "move") {
    const dt = now - lastMoveSampleAt;
    const dist = Math.hypot(xPx - lastMoveX, yPx - lastMoveY);
    if (dt < CURSOR_MOVE_MIN_INTERVAL_MS && dist < 24) return;
    lastMoveSampleAt = now;
    lastMoveX = xPx;
    lastMoveY = yPx;
  }

  const vw = Math.max(1, window.innerWidth);
  const vh = Math.max(1, window.innerHeight);
  if (telemetrySession.cursorSamples.length >= MAX_CURSOR_SAMPLES) {
    // Keep cursor ring bounded below Zod max (100,000) cleanly by dropping oldest moves.
    const trimCount = Math.max(1, Math.floor(MAX_CURSOR_SAMPLES * 0.05));
    telemetrySession.cursorSamples.splice(0, trimCount);
    setToolbarStatus("Cursor buffer capped at 100k; oldest samples trimmed");
  }
  telemetrySession.cursorSamples.push({
    tMs: Math.max(0, Date.now() - telemetrySession.startedAt),
    x: Math.max(0, Math.min(1, xPx / vw)),
    y: Math.max(0, Math.min(1, yPx / vh)),
    type,
    ...(type === "down" ? { button: "left" } : {}),
    shape: "pointer",
  });
}

function toggleDomElementBlur(target) {
  if (!target) return;
  const rect = target.getBoundingClientRect();
  const vw = Math.max(1, window.innerWidth);
  const vh = Math.max(1, window.innerHeight);

  if (target.dataset.distriBlurred === "true") {
    const orig = target.dataset.distriOrigFilter ?? "";
    if (orig) {
      target.style.setProperty("filter", orig, target.dataset.distriOrigFilterPriority ?? "");
    } else {
      target.style.removeProperty("filter");
    }
    const origUserSelect = target.dataset.distriOrigUserSelect ?? "";
    if (origUserSelect) {
      target.style.setProperty("user-select", origUserSelect, target.dataset.distriOrigUserSelectPriority ?? "");
    } else {
      target.style.removeProperty("user-select");
    }
    delete target.dataset.distriBlurred;
    delete target.dataset.distriOrigFilter;
    delete target.dataset.distriOrigFilterPriority;
    delete target.dataset.distriOrigUserSelect;
    delete target.dataset.distriOrigUserSelectPriority;
    const removedMaskId = target.dataset.distriMaskId;
    if (removedMaskId) {
      telemetrySession.maskRects = telemetrySession.maskRects.filter((m) => m._maskId !== removedMaskId);
      delete target.dataset.distriMaskId;
    }
    setToolbarStatus("Removed DOM blur");
  } else {
    target.dataset.distriOrigFilter = target.style.filter || "";
    target.dataset.distriOrigFilterPriority = target.style.getPropertyPriority("filter");
    target.dataset.distriOrigUserSelect = target.style.getPropertyValue("user-select");
    target.dataset.distriOrigUserSelectPriority = target.style.getPropertyPriority("user-select");
    target.style.setProperty("filter", "blur(12px)", "important");
    target.style.setProperty("user-select", "none", "important");
    target.dataset.distriBlurred = "true";

    if (telemetrySession.maskRects.length >= MAX_MASK_RECTS) {
      setToolbarStatus(`Max ${MAX_MASK_RECTS} blur masks reached for this bundle`);
    } else {
      const maskId = `mask_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      target.dataset.distriMaskId = maskId;
      telemetrySession.maskRects.push({
        _maskId: maskId,
        x: Math.max(0, Math.min(1, rect.left / vw)),
        y: Math.max(0, Math.min(1, rect.top / vh)),
        w: Math.max(0.02, Math.min(1, rect.width / vw)),
        h: Math.max(0.02, Math.min(1, rect.height / vh)),
      });
      setToolbarStatus(`Blurred element (${telemetrySession.maskRects.length} masks)`);
    }
  }
}

function paintStroke(ctx, stroke, opacity) {
  const pts = stroke.points;
  if (pts.length === 0) return;
  ctx.globalAlpha = opacity;
  ctx.fillStyle = stroke.color;
  ctx.strokeStyle = stroke.color;
  ctx.lineWidth = stroke.size;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (pts.length === 1) {
    ctx.beginPath();
    ctx.arc(pts[0].x, pts[0].y, stroke.size / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length - 1; i++) {
    const midX = (pts[i].x + pts[i + 1].x) / 2;
    const midY = (pts[i].y + pts[i + 1].y) / 2;
    ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last.x, last.y);
  ctx.stroke();
}

function renderStrokes() {
  if (!drawCtx || !drawCanvas) return;
  drawCanvas.width = window.innerWidth;
  drawCanvas.height = window.innerHeight;
  drawCtx.clearRect(0, 0, drawCanvas.width, drawCanvas.height);

  const now = performance.now();
  strokes = strokes.filter((s) => {
    if (!autoFade || s.completedAt === null) return true;
    return now - s.completedAt < FADE_DELAY_MS + FADE_DURATION_MS;
  });

  for (const s of strokes) {
    let opacity = 1;
    if (autoFade && s.completedAt !== null) {
      const age = now - s.completedAt;
      if (age > FADE_DELAY_MS) {
        opacity = Math.max(0, 1 - (age - FADE_DELAY_MS) / FADE_DURATION_MS);
      }
    }
    paintStroke(drawCtx, s, opacity);
  }

  if (strokes.length > 0 && (currentMode === "draw" || autoFade)) {
    drawRaf = requestAnimationFrame(renderStrokes);
  } else {
    drawRaf = null;
  }
}

function syncMode(nextMode) {
  if (currentMode === "draw" && nextMode !== "draw" && activeStroke) {
    activeStroke.completedAt = performance.now();
    activeStroke = null;
  }
  currentMode = nextMode;
  if (blurHighlightEl) blurHighlightEl.style.display = "none";
  if (drawCanvas) {
    drawCanvas.style.pointerEvents = nextMode === "draw" ? "auto" : "none";
  }
  if (!drawRaf && strokes.length > 0) {
    drawRaf = requestAnimationFrame(renderStrokes);
  }
  shadowRoot?.querySelectorAll("[data-mode-btn]").forEach((btn) => {
    btn.classList.toggle("active", btn.getAttribute("data-mode-btn") === nextMode);
  });
  setToolbarStatus(
    nextMode === "blur"
      ? "Click any page element to blur (Esc exits)"
      : nextMode === "draw"
        ? "Draw on screen (2.5s auto-fade)"
        : "Telemetry logging ready"
  );
}

function teardownOverlay() {
  syncMode("idle");
  if (drawRaf) {
    cancelAnimationFrame(drawRaf);
    drawRaf = null;
  }
  activeStroke = null;
  listenerAbort?.abort();
  listenerAbort = null;
  overlayHost?.remove();
  overlayHost = null;
  shadowRoot = null;
  drawCanvas = null;
  drawCtx = null;
  blurHighlightEl = null;
  toolbarEl = null;
  initialized = false;
}

function buildOverlayDom() {
  let host = document.getElementById(OVERLAY_ROOT_ID);
  if (host) host.remove();
  host = document.createElement("div");
  host.id = OVERLAY_ROOT_ID;
  host.style.cssText =
    "position:fixed;inset:0;z-index:2147483647;pointer-events:none;font-family:Inter,system-ui,sans-serif;";
  document.documentElement.appendChild(host);
  overlayHost = host;
  shadowRoot = host.attachShadow({ mode: "open" });

  const style = document.createElement("style");
  style.textContent = `
    .blur-box { position:fixed; border:2px dashed #6366f1; background:rgba(99,102,241,0.12); pointer-events:none; border-radius:6px; display:none; }
    .blur-tip { position:absolute; top:-24px; left:0; background:#09090b; color:#fff; font-size:11px; padding:2px 8px; border-radius:999px; white-space:nowrap; border:1px solid #27272a; }
    .bar { position:fixed; bottom:20px; left:50%; transform:translateX(-50%); pointer-events:auto; display:flex; align-items:center; gap:6px; background:rgba(9,9,11,0.92); backdrop-filter:blur(12px); color:#fafafa; padding:6px 10px; border-radius:999px; border:1px solid #27272a; box-shadow:0 12px 32px rgba(0,0,0,0.45); font-size:12px; }
    button { border:0; border-radius:999px; padding:5px 10px; background:#18181b; color:#d4d4d8; cursor:pointer; font-size:11px; font-weight:600; }
    button:hover { background:#27272a; color:#fff; }
    button.active { background:#4f46e5; color:#fff; }
    button.send { background:#10b981; color:#052e16; }
    .dot { width:12px; height:12px; border-radius:999px; border:1.5px solid rgba(255,255,255,0.45); padding:0; }
    .status { font-size:11px; color:#a1a1aa; padding:0 6px; }
  `;

  drawCanvas = document.createElement("canvas");
  drawCanvas.style.cssText = "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;";
  drawCtx = drawCanvas.getContext("2d");

  blurHighlightEl = document.createElement("div");
  blurHighlightEl.className = "blur-box";
  const tip = document.createElement("span");
  tip.className = "blur-tip";
  tip.textContent = "Click to blur / unblur";
  blurHighlightEl.appendChild(tip);

  toolbarEl = document.createElement("div");
  toolbarEl.className = "bar";
  toolbarEl.innerHTML = `
    <span style="font-weight:700;color:#818cf8;padding:0 4px;">DistriDash</span>
    <button data-mode-btn="blur">Privacy Blur</button>
    <button data-mode-btn="draw">Draw Ink</button>
    <span class="status" data-status>Telemetry active</span>
    <button class="send" data-send>Send to Studio</button>
    <button data-close title="Hide Overlay">×</button>
  `;

  // Quick color swatch buttons for Draw mode
  for (const hex of DRAW_COLORS) {
    const sw = document.createElement("button");
    sw.className = "dot";
    sw.style.background = hex;
    sw.title = `Ink ${hex}`;
    sw.onclick = () => {
      drawColor = hex;
      syncMode("draw");
    };
    toolbarEl.insertBefore(sw, toolbarEl.querySelector("[data-status]"));
  }

  shadowRoot.append(style, drawCanvas, blurHighlightEl, toolbarEl);

  toolbarEl.querySelector("[data-mode-btn='blur']").onclick = () =>
    syncMode(currentMode === "blur" ? "idle" : "blur");
  toolbarEl.querySelector("[data-mode-btn='draw']").onclick = () =>
    syncMode(currentMode === "draw" ? "idle" : "draw");
  toolbarEl.querySelector("[data-close]").onclick = () => {
    teardownOverlay();
  };
  toolbarEl.querySelector("[data-send]").onclick = () => {
    const bundleId =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const payload = {
      bundleId,
      cursorSamples: telemetrySession.cursorSamples.slice(-MAX_CURSOR_SAMPLES),
      maskRects: telemetrySession.maskRects
        .slice(0, MAX_MASK_RECTS)
        .map(({ x, y, w, h }) => ({ x, y, w, h })),
      sentAt: Date.now(),
    };
    try {
      chrome.runtime.sendMessage(
        { target: "companion-sw", type: "relay-telemetry-to-studio", payload },
        (resp) => {
          if (chrome.runtime.lastError) {
            setToolbarStatus("Studio relay unavailable — sent via BroadcastChannel");
            return;
          }
          setToolbarStatus(`Sent to ${resp?.delivered ?? 0} Studio tab(s)`);
        }
      );
    } catch {
      // Extension context invalidated after reload/update
    }
    try {
      const bc = new BroadcastChannel("distridash-companion-telemetry");
      bc.postMessage({
        source: "distridash-companion-extension",
        version: 1,
        type: "telemetry-bundle",
        payload,
      });
      bc.close();
    } catch {
      // Non-fatal
    }
  };

  drawCanvas.addEventListener("pointerdown", (e) => {
    if (currentMode !== "draw") return;
    activeStroke = {
      points: [{ x: e.clientX, y: e.clientY }],
      color: drawColor,
      size: brushSize,
      completedAt: null,
    };
    strokes.push(activeStroke);
    if (!drawRaf) drawRaf = requestAnimationFrame(renderStrokes);
  });

  drawCanvas.addEventListener("pointermove", (e) => {
    if (currentMode !== "draw" || !activeStroke) return;
    activeStroke.points.push({ x: e.clientX, y: e.clientY });
  });

  const endStroke = () => {
    if (!activeStroke) return;
    activeStroke.completedAt = performance.now();
    activeStroke = null;
    if (!drawRaf) drawRaf = requestAnimationFrame(renderStrokes);
  };
  drawCanvas.addEventListener("pointerup", endStroke);
  drawCanvas.addEventListener("pointercancel", endStroke);
}

function attachGlobalListeners() {
  listenerAbort?.abort();
  listenerAbort = new AbortController();
  const { signal } = listenerAbort;
  let rafMove = null;
  window.addEventListener(
    "pointermove",
    (e) => {
      if (e.target && e.target.id === OVERLAY_ROOT_ID) return;
      recordCursorSample(e.clientX, e.clientY, "move");
      if (currentMode !== "blur" || !blurHighlightEl) return;
      if (rafMove) return;
      rafMove = requestAnimationFrame(() => {
        rafMove = null;
        if (!initialized || !blurHighlightEl) return;
        const el = document.elementFromPoint(e.clientX, e.clientY);
        if (!el || el.id === OVERLAY_ROOT_ID) {
          blurHighlightEl.style.display = "none";
          return;
        }
        const rect = el.getBoundingClientRect();
        blurHighlightEl.style.display = "block";
        blurHighlightEl.style.top = `${rect.top}px`;
        blurHighlightEl.style.left = `${rect.left}px`;
        blurHighlightEl.style.width = `${rect.width}px`;
        blurHighlightEl.style.height = `${rect.height}px`;
      });
    },
    { capture: true, passive: true, signal }
  );

  window.addEventListener(
    "click",
    (e) => {
      if (e.target && e.target.id === OVERLAY_ROOT_ID) return;
      recordCursorSample(e.clientX, e.clientY, "down");
      if (currentMode !== "blur") return;
      const el = document.elementFromPoint(e.clientX, e.clientY);
      if (!el || el.id === OVERLAY_ROOT_ID) return;
      e.preventDefault();
      e.stopPropagation();
      toggleDomElementBlur(el);
    },
    { capture: true, signal }
  );

  window.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape" && currentMode !== "idle") {
        syncMode("idle");
      }
    },
    { capture: true, signal }
  );
}

/** Mounts the Shadow DOM overlay & listeners idempotently, replaying any queued activation commands. */
export async function initCompanionOverlay(startupMessages = []) {
  if (!initialized) {
    initialized = true;
    buildOverlayDom();
    attachGlobalListeners();
  }
  for (const msg of startupMessages) {
    await handleOverlayMessage(msg);
  }
}

/** Applies overlay toggle commands (`toggle-blur`, `toggle-draw`, `show-toolbar`), re-initializing if closed. */
export async function handleOverlayMessage(msg) {
  if (!msg) return;
  if (!initialized) {
    await initCompanionOverlay([msg]);
    return;
  }
  if (msg.type === "toggle-blur") syncMode(currentMode === "blur" ? "idle" : "blur");
  if (msg.type === "toggle-draw") syncMode(currentMode === "draw" ? "idle" : "draw");
  if (msg.type === "show-toolbar") syncMode("idle");
}
