(function () {
  if (typeof window === 'undefined') return;
  if (window.__DISTRIDASH_EMBED_BRIDGE__) return;
  window.__DISTRIDASH_EMBED_BRIDGE__ = true;

  var search = new URLSearchParams(window.location.search);
  var isEmbed = search.get('embed') === '1';
  if (!isEmbed) return;

  var root = document.documentElement;
  root.classList.add('embed');

  // Inject baseline embed CSS so any standalone Vite tool embeds cleanly with zero inner scrollbars
  var styleEl = document.createElement('style');
  styleEl.setAttribute('data-distridash-embed-style', '1');
  styleEl.textContent =
    'html.embed, html.embed body { background-color: transparent !important; overflow-y: hidden !important; }' +
    'html.embed [data-embed-hide] { display: none !important; }' +
    'html.embed #root > .min-h-screen { min-height: 0 !important; }';
  (document.head || root).appendChild(styleEl);

  function resolveInitialTheme() {
    var param = search.get('theme');
    if (param === 'dark' || param === 'light') return param;
    try {
      if (window.parent && window.parent !== window) {
        var parentDoc = window.parent.document.documentElement;
        var attr = parentDoc.getAttribute('data-theme');
        if (attr === 'dark' || attr === 'light') return attr;
        if (parentDoc.classList.contains('dark')) return 'dark';
      }
    } catch (_err) {
      // Cross-origin parent fallback
    }
    return null;
  }

  function applyTheme(theme) {
    if (theme !== 'dark' && theme !== 'light') return;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    root.setAttribute('data-theme', theme);
    window.dispatchEvent(new CustomEvent('distridash:themechange', { detail: theme }));
  }

  var initialTheme = resolveInitialTheme();
  if (initialTheme) {
    applyTheme(initialTheme);
  }

  window.addEventListener('message', function (event) {
    var data = event.data;
    if (data && data.type === 'distridash:theme' && (data.theme === 'dark' || data.theme === 'light')) {
      applyTheme(data.theme);
    }
  });

  try {
    if (window.parent && window.parent !== window) {
      var parentRoot = window.parent.document.documentElement;
      var parentObserver = new MutationObserver(function () {
        var attr = parentRoot.getAttribute('data-theme');
        if (attr === 'dark' || attr === 'light') {
          applyTheme(attr);
        } else {
          applyTheme(parentRoot.classList.contains('dark') ? 'dark' : 'light');
        }
      });
      parentObserver.observe(parentRoot, {
        attributes: true,
        attributeFilter: ['data-theme', 'class'],
      });
    }
  } catch (_err) {
    // Ignore cross-origin parent
  }

  function attachAutoResize() {
    var target = document.getElementById('root') || document.body;
    if (!target || typeof ResizeObserver === 'undefined') return;
    var lastHeight = 0;
    function postHeight() {
      var h = Math.ceil(target.getBoundingClientRect().height);
      if (h > 0 && h !== lastHeight) {
        lastHeight = h;
        window.parent.postMessage({ type: 'distridash:embed-resize', height: h }, '*');
      }
    }
    postHeight();
    var ro = new ResizeObserver(postHeight);
    ro.observe(target);
    window.addEventListener('resize', postHeight);
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(postHeight);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', attachAutoResize, { once: true });
  } else {
    attachAutoResize();
  }
})();
