export type EmbedTheme = 'light' | 'dark';

declare global {
  interface Window {
    __DISTRIDASH_EMBED_BRIDGE__?: boolean;
  }
}

export function isEmbedMode(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const active = new URLSearchParams(window.location.search).get('embed') === '1';
  if (active) {
    document.documentElement.classList.add('embed');
  }
  return active;
}

if (typeof window !== 'undefined') {
  isEmbedMode();
}

export function getInitialEmbedTheme(): EmbedTheme | null {
  if (typeof window === 'undefined') {
    return null;
  }

  const param = new URLSearchParams(window.location.search).get('theme');
  if (param === 'dark' || param === 'light') {
    return param;
  }

  const currentAttr = document.documentElement.getAttribute('data-theme');
  if (currentAttr === 'dark' || currentAttr === 'light') {
    return currentAttr;
  }

  try {
    if (window.parent && window.parent !== window) {
      const parentAttr = window.parent.document.documentElement.getAttribute('data-theme');
      if (parentAttr === 'dark' || parentAttr === 'light') {
        return parentAttr;
      }
      if (window.parent.document.documentElement.classList.contains('dark')) {
        return 'dark';
      }
    }
  } catch {
    // Ignore cross-origin parent read
  }

  return null;
}

export function getEmbedBookmarkBaseUrl(): string {
  if (typeof window === 'undefined') {
    return '';
  }

  if (isEmbedMode()) {
    try {
      if (window.parent && window.parent !== window) {
        return `${window.parent.location.origin}${window.parent.location.pathname}${window.parent.location.search}`;
      }
    } catch {
      // Fall back to current location
    }
  }

  return `${window.location.origin}${window.location.pathname}${window.location.search}`;
}

export function getInitialHashFromContext(): string {
  if (typeof window === 'undefined') {
    return '';
  }
  if (window.location.hash) {
    return window.location.hash;
  }
  if (isEmbedMode()) {
    try {
      if (window.parent && window.parent !== window && window.parent.location.hash) {
        return window.parent.location.hash;
      }
    } catch {
      // Ignore cross-origin parent access
    }
  }
  return '';
}

export function subscribeToParentTheme(onTheme: (theme: EmbedTheme) => void): () => void {
  if (typeof window === 'undefined' || !isEmbedMode()) {
    return () => {};
  }

  const handleBridgeTheme = (event: Event) => {
    const custom = event as CustomEvent<EmbedTheme>;
    if (custom.detail === 'dark' || custom.detail === 'light') {
      onTheme(custom.detail);
    }
  };
  window.addEventListener('distridash:themechange', handleBridgeTheme);

  // When running outside the injected production bridge (e.g. direct Vite HMR), also listen directly
  if (window.__DISTRIDASH_EMBED_BRIDGE__) {
    return () => {
      window.removeEventListener('distridash:themechange', handleBridgeTheme);
    };
  }

  const handleMessage = (event: MessageEvent) => {
    const data = event.data as { type?: string; theme?: string } | null;
    if (data?.type === 'distridash:theme' && (data.theme === 'dark' || data.theme === 'light')) {
      onTheme(data.theme);
    }
  };
  window.addEventListener('message', handleMessage);

  let observer: MutationObserver | null = null;
  try {
    if (window.parent && window.parent !== window) {
      const target = window.parent.document.documentElement;
      observer = new MutationObserver(() => {
        const attr = target.getAttribute('data-theme');
        if (attr === 'dark' || attr === 'light') {
          onTheme(attr);
        } else {
          onTheme(target.classList.contains('dark') ? 'dark' : 'light');
        }
      });
      observer.observe(target, { attributes: true, attributeFilter: ['data-theme', 'class'] });
    }
  } catch {
    // Ignore cross-origin parent
  }

  return () => {
    window.removeEventListener('distridash:themechange', handleBridgeTheme);
    window.removeEventListener('message', handleMessage);
    observer?.disconnect();
  };
}

export function observeEmbedHeight(container: HTMLElement | null): () => void {
  if (typeof window === 'undefined' || !isEmbedMode() || !container) {
    return () => {};
  }

  let lastHeight = 0;
  const postHeight = () => {
    const nextHeight = Math.ceil(container.getBoundingClientRect().height);
    if (nextHeight > 0 && nextHeight !== lastHeight) {
      lastHeight = nextHeight;
      window.parent.postMessage({ type: 'distridash:embed-resize', height: nextHeight }, '*');
    }
  };

  postHeight();
  const observer = new ResizeObserver(postHeight);
  observer.observe(container);
  window.addEventListener('resize', postHeight);
  document.fonts?.ready?.then(postHeight);

  return () => {
    observer.disconnect();
    window.removeEventListener('resize', postHeight);
  };
}
