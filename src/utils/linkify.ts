import { escapeHtml } from './chatFormat';

/**
 * Turn plain user text into HTML with clickable http(s) links.
 *
 * SAFETY: the text is HTML-escaped first and links are only wrapped around
 * already-escaped runs, so no user-controlled markup can survive. Post content
 * arrives from the network (anyone can write to Gun directly, skipping client
 * checks), so it must never reach v-html unescaped.
 */
export function linkifyText(text: string | null | undefined): string {
  if (!text) return '';
  return escapeHtml(String(text)).replace(
    /(https?:\/\/[\w\-./?#&=;%+~:@,]+[\w/])/g,
    '<a href="$1" target="_blank" rel="noopener noreferrer nofollow ugc">$1</a>',
  );
}
