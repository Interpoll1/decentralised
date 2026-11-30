/**
 * Embeddable polls. Production only routes some paths to the app (/vote/:id is
 * one), so an embed is the vote page with `?embed=1`, rendered without app chrome.
 */
export function isEmbedMode(
  search: string = typeof location === 'undefined' ? '' : location.search,
  pathname: string = typeof location === 'undefined' ? '/vote/x' : location.pathname,
): boolean {
  // Only the vote page may be embedded: `?embed=1` on Settings must not unlock framing.
  if (!/^\/vote\/[^/]+\/?$/.test(pathname)) return false;
  try { return new URLSearchParams(search).get('embed') === '1'; } catch { return false; }
}

/**
 * Anti-clickjacking: production sends no framing headers, so any site could load
 * Echo in an invisible frame and trick clicks on Settings (export key, clear data).
 * Everything except an embedded vote page refuses to run inside a frame.
 */
export function mustRefuseFraming(win: { top: unknown; self: unknown } = window, embed = isEmbedMode()): boolean {
  let framed: boolean;
  try { framed = win.top !== win.self; } catch { framed = true; }
  return framed && !embed;
}

/** Optional host-chosen theme for an embed; never persisted to the viewer's settings. */
export function embedTheme(search: string = typeof location === 'undefined' ? '' : location.search): 'light' | 'dark' | null {
  try {
    const value = new URLSearchParams(search).get('theme');
    return value === 'light' || value === 'dark' ? value : null;
  } catch { return null; }
}

export function embedUrl(origin: string, poll: { id: string; communityId?: string | null }, theme?: 'light' | 'dark'): string {
  const params = new URLSearchParams({ embed: '1' });
  if (poll.communityId) params.set('communityId', poll.communityId);
  if (theme) params.set('theme', theme);
  return `${origin}/vote/${encodeURIComponent(poll.id)}?${params.toString()}`;
}

const escapeAttr = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** Copy-paste HTML for a host page. The title doubles as the accessible name. */
export function embedSnippet(origin: string, poll: { id: string; question?: string; communityId?: string | null }): string {
  const title = escapeAttr(`Echo poll: ${poll.question || 'vote'}`.slice(0, 140));
  return `<iframe src="${escapeAttr(embedUrl(origin, poll))}" title="${title}" width="100%" height="460" `
    + `style="border:0;border-radius:14px;max-width:560px" loading="lazy"></iframe>`;
}

/** Tell the host page how tall the embed is, so it can size the iframe. */
export function postEmbedHeight(pollId: string, height: number): void {
  try {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ type: 'echo:embed-height', pollId, height: Math.ceil(height) }, '*');
    }
  } catch { /* cross-origin parent without a listener: harmless */ }
}
